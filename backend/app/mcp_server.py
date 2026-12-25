"""Kira-compatible Read + Write MCP (Model Context Protocol) Server hosted natively on Kira (`/mcp`).

Implements MCP JSON-RPC 2.0 (`2025-03-26`) over Streamable HTTP so Claude, ChatGPT, Cursor, Antigravity,
or custom bookkeeping agents can inspect and safely operate Kira's Autonomous General Ledger.

Safety invariants (matching Kira Write MCP):
  - Every tool requires an explicit Service Account scope (`ledger_read`, `source_sync`, or `ledger_write`)
    or a signed-in non-readonly user session.
  - Service accounts never hold admin rights and can NEVER override locked accounting periods. Any write
    touching a locked month (or on/before `books_locked_through`) is refused cleanly by SQLAlchemy's
    `PeriodLockedError` flush guard.
  - `list_businesses` / `select_business` let an agent switch or verify its active legal entity within
    an MCP session (`Mcp-Session-Id`).
"""
from __future__ import annotations

import json
import uuid
from datetime import date, datetime, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import aging, auth, connect_api, developer, periods, platform, reports, review_checks
from . import db as books
from .ai import assistant, categorizer
from .ledger import LedgerError, post_transaction
from .models import Account, Company, Transaction, User

router = APIRouter(tags=["mcp"])

PROTOCOL_VERSION = "2025-03-26"
SERVER_INFO = {"name": "kira-agl-mcp", "version": "1.0.0"}

# Lightweight in-memory session -> selected business slug map for Streamable HTTP MCP clients.
_SESSIONS: dict[str, str] = {}


def _json_text(obj: Any) -> str:
    return json.dumps(obj, indent=2, default=str)


def _rpc_ok(req_id: Any, result: Any, session_id: str | None = None) -> JSONResponse:
    headers = {"Mcp-Session-Id": session_id} if session_id else {}
    return JSONResponse({"jsonrpc": "2.0", "id": req_id, "result": result}, headers=headers)


def _rpc_err(req_id: Any, code: int, message: str, data: Any = None, status_code: int = 200) -> JSONResponse:
    err: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return JSONResponse({"jsonrpc": "2.0", "id": req_id, "error": err}, status_code=status_code)


# ---------------------------------------------------------------- Tool catalog (20 Kira-compatible Read + Write tools)
TOOLS: list[dict[str, Any]] = [
    # --- Context & Team (Read)
    {
        "name": "list_businesses",
        "scope": "ledger_read",
        "description": "List the businesses (legal entities) accessible to this credential, along with their currency and locked-period date.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "select_business",
        "scope": "ledger_read",
        "description": "Select the active business (by slug) for subsequent MCP tool calls in this session.",
        "inputSchema": {
            "type": "object",
            "properties": {"business": {"type": "string", "description": "Legal entity slug (e.g. 'acme-robotics')."}},
            "required": ["business"],
        },
    },
    {
        "name": "list_business_users",
        "scope": "ledger_read",
        "description": "List team members and their roles on the selected business.",
        "inputSchema": {
            "type": "object",
            "properties": {"business": {"type": "string", "description": "Optional business slug override."}},
        },
    },
    # --- Ledger & Reports (Read)
    {
        "name": "query_transactions",
        "scope": "ledger_read",
        "description": "Search and filter ledger transactions by date range, keyword, status, category, party, or amount.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "start_date": {"type": "string", "description": "ISO start date (YYYY-MM-DD)."},
                "end_date": {"type": "string", "description": "ISO end date (YYYY-MM-DD)."},
                "query": {"type": "string", "description": "Keyword matching description, raw bank text, or memo."},
                "status": {"type": "string", "enum": ["needs_review", "categorized", "confirmed"]},
                "category_id": {"type": "integer"},
                "party_id": {"type": "integer"},
                "min_amount": {"type": "number", "description": "Minimum absolute dollar amount."},
                "max_amount": {"type": "number", "description": "Maximum absolute dollar amount."},
                "limit": {"type": "integer", "default": 50, "minimum": 1, "maximum": 200},
            },
        },
    },
    {
        "name": "get_transaction",
        "scope": "ledger_read",
        "description": "Get full details for a single transaction including journal entry lines, splits, AI reasoning, history, and locked status.",
        "inputSchema": {
            "type": "object",
            "properties": {"business": {"type": "string"}, "transaction_id": {"type": "integer"}},
            "required": ["transaction_id"],
        },
    },
    {
        "name": "list_categories",
        "scope": "ledger_read",
        "description": "List Chart of Accounts categories with codes, types, subtypes, active flags, and live balances.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "active_only": {"type": "boolean", "default": True},
                "type": {"type": "string", "enum": ["asset", "liability", "equity", "revenue", "expense"]},
            },
        },
    },
    {
        "name": "list_parties",
        "scope": "ledger_read",
        "description": "List vendors and customers with transaction counts and total spend/revenue volume.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "kind": {"type": "string", "enum": ["vendor", "customer", "investor", "other"]},
            },
        },
    },
    {
        "name": "get_financial_report",
        "scope": "ledger_read",
        "description": "Generate live financial statements directly from posted journal lines: dashboard, pnl, balance_sheet, cash_flow, ar_aging, or ap_aging.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "report": {"type": "string", "enum": ["dashboard", "pnl", "balance_sheet", "cash_flow", "ar_aging", "ap_aging"]},
                "months": {"type": "integer", "default": 6, "minimum": 1, "maximum": 36},
                "as_of": {"type": "string", "description": "Optional ISO date (YYYY-MM-DD)."},
                "basis": {"type": "string", "enum": ["accrual", "cash"], "default": "accrual"},
            },
            "required": ["report"],
        },
    },
    {
        "name": "list_review_items",
        "scope": "ledger_read",
        "description": "Run Kira's 22 Book & Review quality checks and return flagged exception inbox items (uncategorized, low confidence, missing vendor/customer, unusual spend, duplicates, etc.).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "group": {"type": "string", "enum": ["Book", "Review"]},
                "include_dismissed": {"type": "boolean", "default": False},
            },
        },
    },
    {
        "name": "list_bills",
        "scope": "ledger_read",
        "description": "List accounts payable (AP) vendor bills.",
        "inputSchema": {
            "type": "object",
            "properties": {"business": {"type": "string"}, "status": {"type": "string"}},
        },
    },
    {
        "name": "list_invoices",
        "scope": "ledger_read",
        "description": "List accounts receivable (AR) customer invoices.",
        "inputSchema": {
            "type": "object",
            "properties": {"business": {"type": "string"}, "status": {"type": "string"}},
        },
    },
    {
        "name": "list_locked_periods",
        "scope": "ledger_read",
        "description": "Inspect closed accounting months and the global books lock date (writes in locked periods are refused).",
        "inputSchema": {"type": "object", "properties": {"business": {"type": "string"}}},
    },
    {
        "name": "ask_kira",
        "scope": "ledger_read",
        "description": "Ask a natural-language financial question answered directly against the business's live ledger.",
        "inputSchema": {
            "type": "object",
            "properties": {"business": {"type": "string"}, "question": {"type": "string"}},
            "required": ["question"],
        },
    },
    # --- Source Sync (Write)
    {
        "name": "ingest_source_transaction",
        "scope": "source_sync",
        "description": "Idempotently ingest a raw transaction by externalId into Kira's 5-layer AI categorization, vendor enrichment, and double-entry pipeline. Refused on locked periods.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "externalId": {"type": "string", "description": "Unique idempotency key from the source system."},
                "sourceId": {"type": "string", "description": "Optional source account id (e.g. 'src_1' or account code/name)."},
                "date": {"type": "string", "description": "Transaction ISO date (YYYY-MM-DD)."},
                "amountCents": {"type": "integer", "description": "Signed integer cents (+ inflow, - outflow). Or pass Kira-style entries[]."},
                "description": {"type": "string", "description": "Raw bank/merchant descriptor."},
                "memo": {"type": "string"},
                "reference": {"type": "string"},
                "category": {"type": "string", "description": "Optional explicit category name/code; leave omitted for AI auto-categorization."},
                "counterparty": {"type": "object", "properties": {"name": {"type": "string"}, "kind": {"type": "string"}, "email": {"type": "string"}}},
                "entries": {"type": "array", "description": "Optional Kira Connect minor-unit entries[] array."},
            },
            "required": ["externalId", "date"],
        },
    },
    # --- Ledger Writes (Write MCP — strictly locked-period guarded!)
    {
        "name": "update_transaction",
        "scope": "ledger_write",
        "description": "Recategorize, confirm, or edit a transaction's party, memo, reference, or date. Learns a categorization rule and propagates to pending matches. Refused on locked periods.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "transaction_id": {"type": "integer"},
                "category_id": {"type": "integer"},
                "category_name": {"type": "string"},
                "party_name": {"type": "string"},
                "memo": {"type": "string"},
                "reference": {"type": "string"},
                "date": {"type": "string"},
                "confirm": {"type": "boolean", "default": True},
            },
            "required": ["transaction_id"],
        },
    },
    {
        "name": "create_journal_entry",
        "scope": "ledger_write",
        "description": "Post a balanced double-entry manual journal entry (debits must equal credits). Refused on locked periods.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "date": {"type": "string", "description": "ISO date (YYYY-MM-DD)."},
                "memo": {"type": "string"},
                "reference": {"type": "string"},
                "lines": {
                    "type": "array",
                    "minItems": 2,
                    "items": {
                        "type": "object",
                        "properties": {
                            "account_id": {"type": "integer"},
                            "debit": {"type": "number", "default": 0},
                            "credit": {"type": "number", "default": 0},
                            "description": {"type": "string"},
                            "party_name": {"type": "string"},
                        },
                        "required": ["account_id"],
                    },
                },
            },
            "required": ["date", "lines"],
        },
    },
    {
        "name": "create_category",
        "scope": "ledger_write",
        "description": "Add a new category to the Chart of Accounts.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "name": {"type": "string"},
                "type": {"type": "string", "enum": ["asset", "liability", "equity", "revenue", "expense"]},
                "subtype": {"type": "string"},
                "code": {"type": "string"},
                "description": {"type": "string"},
                "parent_id": {"type": "integer"},
            },
            "required": ["name", "type"],
        },
    },
    {
        "name": "update_category",
        "scope": "ledger_write",
        "description": "Rename, update description/code/icon, or activate/deactivate a category.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "category_id": {"type": "integer"},
                "name": {"type": "string"},
                "code": {"type": "string"},
                "description": {"type": "string"},
                "active": {"type": "boolean"},
            },
            "required": ["category_id"],
        },
    },
    {
        "name": "create_bill",
        "scope": "ledger_write",
        "description": "Create an accounts payable vendor bill (posts Dr Expense / Cr AP). Refused on locked periods.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "vendor_name": {"type": "string"},
                "number": {"type": "string"},
                "amount": {"type": "number"},
                "expense_account_code": {"type": "string"},
                "bill_date": {"type": "string"},
                "due_days": {"type": "integer", "default": 30},
                "memo": {"type": "string"},
            },
            "required": ["vendor_name", "number", "amount"],
        },
    },
    {
        "name": "create_invoice",
        "scope": "ledger_write",
        "description": "Create a customer invoice (draft or sent; sent invoices post Dr AR / Cr Revenue and are refused on locked periods).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "business": {"type": "string"},
                "customer_name": {"type": "string"},
                "amount": {"type": "number"},
                "number": {"type": "string"},
                "status": {"type": "string", "enum": ["draft", "sent"], "default": "draft"},
                "issue_date": {"type": "string"},
                "due_days": {"type": "integer", "default": 30},
                "revenue_account_code": {"type": "string"},
                "memo": {"type": "string"},
            },
            "required": ["customer_name", "amount"],
        },
    },
]
TOOLS_BY_NAME = {t["name"]: t for t in TOOLS}


def _public_tool_def(t: dict[str, Any]) -> dict[str, Any]:
    kira_scope = developer.SCOPE_TO_KIRA.get(t["scope"], t["scope"])
    return {
        "name": t["name"],
        "description": f"[{kira_scope}] {t['description']}",
        "inputSchema": t["inputSchema"],
    }


def _list_accessible_businesses(principal: Any, active_slug: str) -> list[dict[str, Any]]:
    out = []
    with platform.PlatformSessionLocal() as pdb:
        entities = pdb.scalars(
            select(platform.LegalEntity).where(platform.LegalEntity.archived_at.is_(None)).order_by(platform.LegalEntity.id)
        ).all()
        if getattr(principal, "role", "") == "service":
            entities = [e for e in entities if e.slug == active_slug]
        for le in entities:
            with books.session_for(le.slug) as db:
                comp = db.scalar(select(Company).limit(1))
                lock_d = periods.books_locked_through(db)
                out.append({
                    "slug": le.slug,
                    "name": comp.name if comp else le.name,
                    "currency": comp.currency if comp else "USD",
                    "locked_through": lock_d.isoformat() if lock_d else None,
                    "selected": le.slug == active_slug,
                })
    return out


class _FakeState:
    def __init__(self, user: Any, slug: str):
        self.user = user
        self.legal_entity = slug


class _FakeRequest:
    def __init__(self, user: Any, slug: str):
        self.state = _FakeState(user, slug)


def _execute_tool(name: str, args: dict[str, Any], principal: Any, default_slug: str, session_id: str | None) -> Any:
    spec = TOOLS_BY_NAME.get(name)
    if not spec:
        raise ValueError(f"Unknown MCP tool '{name}'.")
    needed = spec["scope"]
    if not developer.has_scope(principal, needed):
        raise PermissionError(
            f"Tool '{name}' requires scope '{developer.SCOPE_TO_KIRA.get(needed, needed)}' ({needed})."
        )

    slug = (args.get("business") or "").strip() or (session_id and _SESSIONS.get(session_id)) or default_slug
    if getattr(principal, "role", "") == "service" and slug != default_slug:
        raise PermissionError(f"Service account credential is scoped to business '{default_slug}', not '{slug}'.")

    from . import main as rest

    if name == "list_businesses":
        return {"businesses": _list_accessible_businesses(principal, slug)}

    if name == "select_business":
        target = str(args.get("business") or "").strip()
        if not target:
            raise ValueError("Provide a business slug.")
        if getattr(principal, "role", "") == "service" and target != default_slug:
            raise PermissionError(f"Service account credential is scoped to business '{default_slug}'.")
        with books.session_for(target) as db:
            comp = db.scalar(select(Company).limit(1))
            if session_id:
                _SESSIONS[session_id] = target
            return {"selected": target, "name": comp.name if comp else target}

    with books.session_for(slug) as db:
        today = periods.today()
        if name == "list_business_users":
            users = db.scalars(select(User).order_by(User.id)).all()
            return {
                "business": slug,
                "users": [{"id": u.id, "name": u.name, "email": u.email, "role": u.role} for u in users],
            }

        if name == "query_transactions":
            stmt = select(Transaction).order_by(Transaction.date.desc(), Transaction.id.desc())
            if args.get("start_date"):
                stmt = stmt.where(Transaction.date >= date.fromisoformat(str(args["start_date"])[:10]))
            if args.get("end_date"):
                stmt = stmt.where(Transaction.date <= date.fromisoformat(str(args["end_date"])[:10]))
            if args.get("status"):
                stmt = stmt.where(Transaction.status == str(args["status"]))
            if args.get("category_id") is not None:
                stmt = stmt.where(Transaction.category_account_id == int(args["category_id"]))
            if args.get("party_id") is not None:
                stmt = stmt.where(Transaction.party_id == int(args["party_id"]))
            if args.get("query"):
                needle = f"%{str(args['query']).strip().lower()}%"
                stmt = stmt.where(
                    func.lower(Transaction.raw_description).like(needle)
                    | func.lower(Transaction.description).like(needle)
                    | func.lower(Transaction.memo).like(needle)
                )
            limit = min(max(int(args.get("limit") or 50), 1), 200)
            rows = db.scalars(stmt.limit(limit * 2 if (args.get("min_amount") is not None or args.get("max_amount") is not None) else limit)).all()
            min_a = args.get("min_amount")
            max_a = args.get("max_amount")
            filtered = []
            for t in rows:
                abs_d = abs(t.amount_cents) / 100.0
                if min_a is not None and abs_d < float(min_a):
                    continue
                if max_a is not None and abs_d > float(max_a):
                    continue
                filtered.append(connect_api._connect_txn_json(t))
                if len(filtered) >= limit:
                    break
            return {"business": slug, "count": len(filtered), "transactions": filtered}

        if name == "get_transaction":
            return rest.get_transaction_detail(int(args["transaction_id"]), db=db)

        if name == "list_categories":
            cats = rest.list_accounts(db=db)
            if args.get("active_only", True):
                cats = [c for c in cats if c.get("active", True)]
            if args.get("type"):
                cats = [c for c in cats if c.get("type") == args["type"]]
            return {"business": slug, "count": len(cats), "categories": cats}

        if name == "list_parties":
            parties = rest.list_parties(kind=args.get("kind"), db=db)
            return {"business": slug, "count": len(parties), "parties": parties}

        if name == "get_financial_report":
            rpt = str(args["report"]).strip().lower()
            months = min(max(int(args.get("months") or 6), 1), 36)
            as_of = date.fromisoformat(str(args["as_of"])[:10]) if args.get("as_of") else today
            basis = str(args.get("basis") or "accrual")
            if rpt == "dashboard":
                return reports.dashboard(db, as_of)
            if rpt == "pnl":
                start = reports.add_months(as_of.replace(day=1), -(months - 1))
                return reports.pnl(db, start, as_of, basis=basis)
            if rpt == "balance_sheet":
                return reports.balance_sheet(db, months=min(months, 18), as_of=as_of, basis=basis)
            if rpt == "cash_flow":
                start = reports.add_months(as_of.replace(day=1), -(months - 1))
                return reports.cash_flow(db, start, as_of)
            if rpt in ("ar_aging", "ap_aging"):
                return aging.aging(db, rpt[:2], as_of)
            raise ValueError(f"Unsupported report '{rpt}'.")

        if name == "list_review_items":
            return {
                "business": slug,
                "counts": review_checks.counts(db, today),
                "items": review_checks.items(
                    db,
                    today,
                    group=args.get("group"),
                    include_dismissed=bool(args.get("include_dismissed", False)),
                ),
            }

        if name == "list_bills":
            bills = rest.list_bills(db=db)
            if args.get("status"):
                bills = [b for b in bills if b.get("status") == args["status"]]
            return {"business": slug, "count": len(bills), "bills": bills}

        if name == "list_invoices":
            invs = rest.list_invoices(db=db)
            if args.get("status"):
                invs = [i for i in invs if i.get("status") == args["status"]]
            return {"business": slug, "count": len(invs), "invoices": invs}

        if name == "list_locked_periods":
            lock_info = periods.books_lock(db)
            return {
                "business": slug,
                "books_locked_through": lock_info.get("date"),
                "locked_by": lock_info.get("by", ""),
                "locked_months": sorted(periods.locked_months(db)),
            }

        if name == "ask_kira":
            return assistant.answer(db, str(args["question"]), today)

        if name == "ingest_source_transaction":
            out = connect_api.ingest_connect_transaction(db, args, actor=getattr(principal, "name", "MCP Agent"))
            db.commit()
            return out

        if name == "update_transaction":
            txn = db.get(Transaction, int(args["transaction_id"]))
            if not txn:
                raise ValueError(f"Transaction {args['transaction_id']} not found.")
            prev_cat = txn.category_account_id
            if args.get("memo") is not None:
                txn.memo = str(args["memo"])[:300]
            if args.get("reference") is not None:
                txn.reference = str(args["reference"])[:120]
            if args.get("date") is not None:
                txn.date = date.fromisoformat(str(args["date"])[:10])
            if args.get("party_name"):
                p = categorizer.get_or_create_party(
                    db, str(args["party_name"]).strip()[:160], "customer" if txn.amount_cents > 0 else "vendor"
                )
                txn.party_id = p.id
                txn.description = p.name
            new_cat = None
            if args.get("category_id") is not None:
                new_cat = db.get(Account, int(args["category_id"]))
                if not new_cat or new_cat.active is False:
                    raise ValueError("Invalid or inactive category_id.")
            elif args.get("category_name"):
                new_cat = connect_api._resolve_category(db, args["category_name"])
                if not new_cat:
                    raise ValueError(f"Category '{args['category_name']}' not found.")
            propagated = 0
            if new_cat is not None:
                propagated = categorizer.learn_from_correction(db, txn, new_cat.id, prev_cat)
            elif args.get("confirm", True) and txn.category_account_id:
                propagated = categorizer.learn_from_correction(db, txn, txn.category_account_id, txn.category_account_id)
            else:
                post_transaction(db, txn)
            events = json.loads(txn.activity or "[]")
            events.append({
                "kind": "edited",
                "by": getattr(principal, "name", "MCP Agent"),
                "at": datetime.now(timezone.utc).replace(tzinfo=None).isoformat(),
                "text": "Updated via Kira MCP.",
            })
            txn.activity = json.dumps(events)
            db.commit()
            db.refresh(txn)
            return {**connect_api._connect_txn_json(txn), "propagated_count": propagated}

        if name == "create_journal_entry":
            lines_in = [
                rest.JournalLineIn(
                    account_id=int(l["account_id"]),
                    debit=float(l.get("debit") or 0),
                    credit=float(l.get("credit") or 0),
                    description=str(l.get("description") or ""),
                    party_name=l.get("party_name"),
                )
                for l in (args.get("lines") or [])
            ]
            body = rest.JournalEntryCreate(
                date=date.fromisoformat(str(args["date"])[:10]),
                memo=str(args.get("memo") or ""),
                reference=str(args.get("reference") or ""),
                kind="journal",
                lines=lines_in,
            )
            return rest.create_journal_entry(body, _FakeRequest(principal, slug), db=db)

        if name == "create_category":
            body = rest.AccountCreate(
                name=str(args["name"]),
                type=str(args["type"]),
                subtype=str(args.get("subtype") or ""),
                code=str(args.get("code") or ""),
                description=str(args.get("description") or ""),
                parent_id=int(args["parent_id"]) if args.get("parent_id") is not None else None,
            )
            return rest.create_account(body, db=db)

        if name == "update_category":
            body = rest.AccountUpdate(
                name=args.get("name"),
                code=args.get("code"),
                description=args.get("description"),
                active=args.get("active"),
            )
            return rest.update_account(int(args["category_id"]), body, db=db)

        if name == "create_bill":
            body = rest.BillCreate(
                vendor_name=str(args["vendor_name"]),
                number=str(args["number"]),
                amount=float(args["amount"]),
                expense_account_code=args.get("expense_account_code"),
                due_days=int(args.get("due_days") or 30),
                bill_date=date.fromisoformat(str(args["bill_date"])[:10]) if args.get("bill_date") else None,
                memo=str(args.get("memo") or ""),
            )
            return rest.create_bill(body, db=db)

        if name == "create_invoice":
            body = rest.InvoiceCreate(
                customer_name=str(args["customer_name"]),
                amount=float(args["amount"]),
                number=args.get("number"),
                status=str(args.get("status") or "draft"),
                issue_date=date.fromisoformat(str(args["issue_date"])[:10]) if args.get("issue_date") else None,
                due_days=int(args.get("due_days") or 30),
                revenue_account_code=args.get("revenue_account_code"),
                memo=str(args.get("memo") or ""),
            )
            return rest.create_invoice(body, db=db, by=getattr(principal, "name", "MCP Agent"))

    raise ValueError(f"Unhandled tool '{name}'.")


# ---------------------------------------------------------------- MCP Resources
RESOURCES = [
    {"uri": "kira://llms.txt", "name": "Kira API & MCP Documentation", "mimeType": "text/markdown"},
    {"uri": "kira://business/summary", "name": "Active Business Financial Summary", "mimeType": "application/json"},
    {"uri": "kira://business/categories", "name": "Chart of Accounts", "mimeType": "application/json"},
    {"uri": "kira://business/locked-periods", "name": "Locked Accounting Periods", "mimeType": "application/json"},
]


def _read_resource(uri: str, base_url: str, slug: str, principal: Any) -> dict[str, Any]:
    if not developer.has_scope(principal, "ledger_read"):
        raise PermissionError("Reading MCP resources requires ledger:read scope.")
    if uri == "kira://llms.txt":
        return {"uri": uri, "mimeType": "text/markdown", "text": connect_api.llms_txt_content(base_url)}
    from . import main as rest

    with books.session_for(slug) as db:
        if uri == "kira://business/summary":
            return {"uri": uri, "mimeType": "application/json", "text": _json_text(reports.dashboard(db, periods.today()))}
        if uri == "kira://business/categories":
            return {"uri": uri, "mimeType": "application/json", "text": _json_text(rest.list_accounts(db=db))}
        if uri == "kira://business/locked-periods":
            return {
                "uri": uri,
                "mimeType": "application/json",
                "text": _json_text({"books_lock": periods.books_lock(db), "locked_months": sorted(periods.locked_months(db))}),
            }
    raise ValueError(f"Unknown resource URI '{uri}'.")


# ---------------------------------------------------------------- Streamable HTTP MCP endpoints
@router.get("/mcp")
def mcp_discovery(request: Request):
    """Metadata discovery for MCP clients inspecting the endpoint."""
    base = str(request.base_url).rstrip("/")
    return {
        "server": SERVER_INFO,
        "protocolVersion": PROTOCOL_VERSION,
        "transport": "streamable-http",
        "endpoint": f"{base}/mcp",
        "authentication": "Authorization: Bearer kira_sa_... or OAuth 2.0 Bearer kira_at_... from POST /v1/oauth/token",
        "docs": f"{base}/llms.txt",
        "tools": [t["name"] for t in TOOLS],
    }


@router.post("/mcp")
async def mcp_rpc(request: Request):
    """MCP Streamable HTTP JSON-RPC 2.0 endpoint."""
    try:
        slug, principal = connect_api.authenticate_request(request)
    except HTTPException as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={"jsonrpc": "2.0", "id": None, "error": {"code": -32001, "message": str(exc.detail)}},
        )

    try:
        msg = await request.json()
    except Exception:
        return _rpc_err(None, -32700, "Parse error: invalid JSON body.", status_code=400)

    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or "method" not in msg:
        return _rpc_err(msg.get("id") if isinstance(msg, dict) else None, -32600, "Invalid JSON-RPC 2.0 request.", status_code=400)

    req_id = msg.get("id")
    method = str(msg["method"])
    params = msg.get("params") if isinstance(msg.get("params"), dict) else {}
    session_id = request.headers.get("mcp-session-id")

    # Notifications (no id) -> 202 Accepted with empty body per MCP Streamable HTTP spec.
    if req_id is None and method.startswith("notifications/"):
        return Response(status_code=202)

    if method == "initialize":
        new_sid = session_id or uuid.uuid4().hex
        _SESSIONS[new_sid] = slug
        return _rpc_ok(
            req_id,
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {"tools": {"listChanged": False}, "resources": {"subscribe": False, "listChanged": False}},
                "serverInfo": SERVER_INFO,
                "instructions": (
                    "Kira Autonomous General Ledger MCP server (Kira-compatible). "
                    "Use list_businesses/select_business to pick a ledger, query_transactions and get_financial_report "
                    "to read live figures, ingest_source_transaction to run raw transactions through Kira's AI pipeline, "
                    "and write tools (update_transaction, create_journal_entry, create_bill, create_invoice, create_category) "
                    "which strictly enforce locked accounting periods."
                ),
            },
            session_id=new_sid,
        )

    if method == "ping":
        return _rpc_ok(req_id, {}, session_id=session_id)

    if method == "tools/list":
        allowed = [_public_tool_def(t) for t in TOOLS if developer.has_scope(principal, t["scope"])]
        return _rpc_ok(req_id, {"tools": allowed}, session_id=session_id)

    if method == "tools/call":
        tool_name = str(params.get("name") or "")
        tool_args = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        try:
            data = _execute_tool(tool_name, tool_args, principal, slug, session_id)
            return _rpc_ok(
                req_id,
                {"content": [{"type": "text", "text": _json_text(data)}], "isError": False},
                session_id=session_id,
            )
        except periods.PeriodLockedError as exc:
            err_payload = {
                "error": "period_locked",
                "message": str(exc),
                "date": exc.when.isoformat() if exc.when else None,
                "guidance": "This period is locked. Ask a human approver to reopen the period or approve a closed-period proposal.",
            }
            return _rpc_ok(
                req_id,
                {"content": [{"type": "text", "text": _json_text(err_payload)}], "isError": True},
                session_id=session_id,
            )
        except HTTPException as exc:
            err_payload = {"error": "period_locked" if exc.status_code == 409 else "refused", "status": exc.status_code, "message": str(exc.detail)}
            return _rpc_ok(
                req_id,
                {"content": [{"type": "text", "text": _json_text(err_payload)}], "isError": True},
                session_id=session_id,
            )
        except (PermissionError, ValueError, LedgerError) as exc:
            return _rpc_ok(
                req_id,
                {"content": [{"type": "text", "text": _json_text({"error": type(exc).__name__, "message": str(exc)})}], "isError": True},
                session_id=session_id,
            )

    if method == "resources/list":
        return _rpc_ok(req_id, {"resources": RESOURCES if developer.has_scope(principal, "ledger_read") else []}, session_id=session_id)

    if method == "resources/read":
        uri = str(params.get("uri") or "")
        try:
            active_slug = (session_id and _SESSIONS.get(session_id)) or slug
            item = _read_resource(uri, str(request.base_url), active_slug, principal)
            return _rpc_ok(req_id, {"contents": [item]}, session_id=session_id)
        except (PermissionError, ValueError) as exc:
            return _rpc_err(req_id, -32602, str(exc))

    return _rpc_err(req_id, -32601, f"Method '{method}' not found.")
