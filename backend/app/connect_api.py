"""Kira-compatible Connect API (`/v1/*`, `/v1/openapi.json`, `/llms.txt`) wired directly onto Kira's AI pipeline.

Mirrors the Kira Connect API (`https://connect.kira.local/v1` / `https://developer.kira.local`):
  - OAuth 2.0 `POST /v1/oauth/token` (`grant_type=client_credentials`) exchanging a Kira Service Account key
    for a short-lived Bearer access token (`kira_at_...`), plus direct `Authorization: Bearer kira_sa_...` support.
  - Idempotent transaction ingestion (`POST /v1/source/transactions`) keyed by `(sourceId, externalId)` in Kira'
    minor-unit `entries[]` format, flowing straight through Kira's 5-layer AI categorizer, vendor enrichment,
    duplicate/auto-match engine, dimension learner, and double-entry posting engine.
  - Source discovery & sync (`GET /v1/connections/sources`, `POST /v1/connections/sources/sync`).
  - Ledger reads & scoped writes (`/v1/businesses`, `/v1/ledger/transactions`, `/v1/ledger/categories`,
    `/v1/ledger/parties`, `/v1/ledger/reports/{report_type}`, `/v1/ledger/review-checks`).
  - OpenAPI 3.1 spec (`GET /v1/openapi.json`) and AI-readable index (`GET /llms.txt`).
"""
from __future__ import annotations

import base64
import json
from datetime import date as DateType, datetime, timezone
from typing import Any
from urllib.parse import parse_qsl

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import aging, auth, developer, periods, platform, reports, review_checks
from . import db as books
from .ai import categorizer
from .ledger import LedgerError, balances, dollars, post_transaction
from .models import Account, Company, Party, Transaction

router = APIRouter(prefix="/v1", tags=["connect-v1"])
docs_router = APIRouter(tags=["connect-docs"])

UNCATEGORIZED_LABELS = {"", "uncategorized", "uncategorized expense", "uncategorized expenses", "uncategorized income"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds") + "Z"


def _requested_slug(request: Request, explicit: str | None = None) -> str:
    slug = (
        (explicit or "").strip()
        or request.headers.get(auth.LEGAL_ENTITY_HEADER, "").strip()
        or request.query_params.get("business", "").strip()
        or request.query_params.get("legal_entity", "").strip()
    )
    return slug or books.DEFAULT_LEGAL_ENTITY


def authenticate_request(request: Request, required_scope: str | None = None, business: str | None = None) -> tuple[str, Any]:
    """Authenticate a /v1/* or /mcp request via Bearer token (OAuth or Service Account) or browser session."""
    slug = _requested_slug(request, business)
    principal = None
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        try:
            with books.use_legal_entity(slug):
                principal = developer.authenticate_bearer(request)
        except books.UnknownLegalEntity:
            raise HTTPException(404, f"Unknown business '{slug}'.") from None
        if principal is None:
            raise HTTPException(401, "Invalid, expired, or revoked Bearer credential.")
    else:
        identity, resolved_slug, user = auth.resolve(request)
        if identity is None or user is None:
            raise HTTPException(401, "Missing or invalid Authorization: Bearer token.")
        slug = business or request.headers.get(auth.LEGAL_ENTITY_HEADER) or resolved_slug or books.DEFAULT_LEGAL_ENTITY
        principal = user

    if required_scope and not developer.has_scope(principal, required_scope):
        raise HTTPException(
            403,
            f"Missing required scope '{developer.SCOPE_TO_KIRA.get(required_scope, required_scope)}' ({required_scope}).",
        )
    return slug, principal


# ---------------------------------------------------------------- OAuth 2.0 token endpoint
@router.post("/oauth/token")
async def oauth_token(request: Request):
    """Kira Connect API OAuth 2.0 token endpoint (`grant_type=client_credentials`).

    Accepts JSON, `application/x-www-form-urlencoded`, or HTTP Basic Auth (`client_id:client_secret`).
    `client_secret` is the Service Account key (`kira_sa_...`).
    """
    ctype = (request.headers.get("content-type") or "").lower()
    data: dict[str, Any] = {}
    raw_body = (await request.body()).decode("utf-8", "replace").strip()
    if "application/json" in ctype or raw_body.startswith("{"):
        try:
            raw = json.loads(raw_body) if raw_body else {}
            if isinstance(raw, dict):
                data = raw
        except ValueError:
            data = {}
    elif "application/x-www-form-urlencoded" in ctype or ("=" in raw_body and not raw_body.startswith("{")):
        data = dict(parse_qsl(raw_body, keep_blank_values=True))
    else:
        try:
            form = await request.form()
            data = {k: str(v) for k, v in form.items()}
        except Exception:
            data = {}

    client_id = str(data.get("client_id") or "")
    client_secret = str(data.get("client_secret") or "")
    auth_hdr = request.headers.get("authorization", "")
    if auth_hdr.lower().startswith("basic ") and not client_secret:
        try:
            decoded = base64.b64decode(auth_hdr[6:].strip()).decode("utf-8")
            if ":" in decoded:
                b_id, b_sec = decoded.split(":", 1)
                client_id = client_id or b_id
                client_secret = b_sec
        except Exception:
            pass

    grant_type = str(data.get("grant_type") or "client_credentials").strip()
    if grant_type != "client_credentials":
        return JSONResponse(
            status_code=400,
            content={"error": "unsupported_grant_type", "error_description": "Use grant_type=client_credentials."},
        )

    slug = _requested_slug(request, str(data.get("business") or data.get("legal_entity") or ""))
    requested_scope = str(data.get("scope") or "")
    try:
        with books.session_for(slug) as db:
            tok = developer.issue_oauth_token(
                db,
                client_secret=client_secret,
                client_id=client_id,
                requested_scope=requested_scope,
            )
            tok["business"] = slug
            return tok
    except books.UnknownLegalEntity:
        return JSONResponse(status_code=404, content={"error": "invalid_request", "error_description": f"Unknown business '{slug}'."})
    except developer.DeveloperRefused as exc:
        return JSONResponse(status_code=401, content={"error": "invalid_client", "error_description": str(exc)})


# ---------------------------------------------------------------- Shared Connect ingestion helpers
def _resolve_source_account(db: Session, source_id: str | None) -> Account | None:
    raw = (source_id or "").strip()
    if raw:
        if raw.lower().startswith("src_") and raw[4:].isdigit():
            a = db.get(Account, int(raw[4:]))
            if a and a.active is not False:
                return a
        if raw.isdigit():
            a = db.get(Account, int(raw))
            if a and a.active is not False:
                return a
        by_code = db.scalar(select(Account).where(Account.code == raw, Account.active.is_(True)))
        if by_code:
            return by_code
        by_name = db.scalar(select(Account).where(func.lower(Account.name) == raw.lower(), Account.active.is_(True)))
        if by_name:
            return by_name
    return db.scalar(
        select(Account).where(Account.subtype.in_(("bank", "credit_card")), Account.active.is_(True)).order_by(Account.code)
    )


def _resolve_category(db: Session, ref: Any) -> Account | None:
    if ref is None:
        return None
    if isinstance(ref, dict):
        ref = ref.get("id") or ref.get("code") or ref.get("name") or ref.get("label")
    text = str(ref or "").strip()
    if not text or text.lower() in UNCATEGORIZED_LABELS:
        return None
    if text.isdigit():
        a = db.get(Account, int(text))
        if a and a.active is not False:
            return a
    by_code = db.scalar(select(Account).where(Account.code == text, Account.active.is_(True)))
    if by_code:
        return by_code
    by_name = db.scalar(select(Account).where(func.lower(Account.name) == text.lower(), Account.active.is_(True)))
    if by_name:
        return by_name
    # Partial case-insensitive match when unambiguous (e.g., "Software" -> "Software & SaaS")
    hits = db.scalars(select(Account).where(func.lower(Account.name).contains(text.lower()), Account.active.is_(True))).all()
    if len(hits) == 1:
        return hits[0]
    return None


def _parse_connect_item(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    """Normalize a Kira Connect transaction payload (`entries[]` or flat shorthand) for Kira's AI pipeline."""
    ext_id = str(payload.get("externalId") or payload.get("external_id") or "").strip()[:160]
    if not ext_id:
        raise HTTPException(422, "externalId is required for idempotent Connect API writes.")
    raw_date = str(payload.get("date") or "").strip()
    try:
        when = DateType.fromisoformat(raw_date[:10])
    except ValueError:
        raise HTTPException(422, f"Invalid ISO date '{raw_date}'. Expected YYYY-MM-DD.") from None

    source_id_in = str(payload.get("sourceId") or payload.get("source_id") or "").strip()[:80]
    source_acct = _resolve_source_account(db, source_id_in)
    if not source_acct:
        raise HTTPException(422, "No active bank or credit card source account found for this business.")
    norm_source_id = source_id_in or f"src_{source_acct.id}"

    memo = str(payload.get("memo") or "").strip()[:300]
    reference = str(payload.get("reference") or "").strip()[:120]
    pending = bool(payload.get("pending", False))

    entries = payload.get("entries")
    signed_cents: int | None = None
    raw_desc = str(payload.get("description") or "").strip()
    explicit_cat: Account | None = _resolve_category(db, payload.get("category"))
    counterparty_in = payload.get("counterparty")

    if isinstance(entries, list) and entries:
        bank_lines: list[tuple[int, str, dict]] = []
        other_lines: list[tuple[int, str, dict, Account | None]] = []
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            amt = entry.get("amount")
            if not isinstance(amt, (int, float)) or isinstance(amt, bool) or int(round(amt)) <= 0:
                raise HTTPException(422, "Each entry requires a positive integer minor-unit `amount` (cents).")
            cents = int(round(amt))
            etype = str(entry.get("type") or "").strip().lower()
            if etype not in ("debit", "credit"):
                raise HTTPException(422, f"Invalid entry type '{entry.get('type')}'. Expected 'Debit' or 'Credit'.")
            cat_ref = _resolve_category(db, entry.get("category"))
            is_source_entry = bool(
                (cat_ref and (cat_ref.id == source_acct.id or cat_ref.subtype in ("bank", "credit_card")))
                or str(entry.get("category") or "").strip().lower() in ("checking account", "bank account", "credit card", source_acct.name.lower())
            )
            if is_source_entry:
                if cat_ref and cat_ref.subtype in ("bank", "credit_card") and not source_id_in:
                    source_acct = cat_ref
                    norm_source_id = f"src_{source_acct.id}"
                bank_lines.append((cents, etype, entry))
            else:
                other_lines.append((cents, etype, entry, cat_ref))
            if not counterparty_in and entry.get("counterparty"):
                counterparty_in = entry.get("counterparty")

        if bank_lines:
            # From the source account's perspective: Debit = inflow (+), Credit = outflow (-).
            signed_cents = sum(c if t == "debit" else -c for c, t, _ in bank_lines)
        elif other_lines:
            # From the category side: Debit = expense/outflow (-), Credit = revenue/inflow (+).
            signed_cents = sum(-c if t == "debit" else c for c, t, _, _ in other_lines)
        if not raw_desc:
            for _, _, e, _ in other_lines:
                if e.get("description"):
                    raw_desc = str(e["description"]).strip()
                    break
        if not raw_desc:
            for _, _, e in bank_lines:
                if e.get("description"):
                    raw_desc = str(e["description"]).strip()
                    break
        if explicit_cat is None:
            for _, _, _, cat_ref in other_lines:
                if cat_ref and cat_ref.id != source_acct.id:
                    explicit_cat = cat_ref
                    break
    else:
        if "amountCents" in payload or "amount_cents" in payload:
            signed_cents = int(round(float(payload.get("amountCents", payload.get("amount_cents")))))
        elif "amount" in payload:
            signed_cents = int(round(float(payload["amount"])))
        elif "amountDollars" in payload:
            signed_cents = int(round(float(payload["amountDollars"]) * 100))

    if not signed_cents:
        raise HTTPException(422, "Transaction must have a non-zero amount.")
    raw_desc = (raw_desc or memo or ext_id)[:300]

    party_obj: Party | None = None
    if isinstance(counterparty_in, dict) and counterparty_in.get("name"):
        cp_name = str(counterparty_in["name"]).strip()[:160]
        cp_kind = str(counterparty_in.get("kind") or ("customer" if signed_cents > 0 else "vendor")).strip().lower()
        if cp_kind not in ("vendor", "customer", "investor", "other"):
            cp_kind = "customer" if signed_cents > 0 else "vendor"
        party_obj = categorizer.get_or_create_party(db, cp_name, cp_kind)
        if counterparty_in.get("email") and not party_obj.email:
            party_obj.email = str(counterparty_in["email"]).strip()[:160]
    elif isinstance(counterparty_in, str) and counterparty_in.strip():
        party_obj = categorizer.get_or_create_party(
            db, counterparty_in.strip()[:160], "customer" if signed_cents > 0 else "vendor"
        )

    return {
        "external_id": ext_id,
        "source_id": norm_source_id,
        "source_account": source_acct,
        "date": when,
        "amount_cents": signed_cents,
        "raw_description": raw_desc,
        "memo": memo,
        "reference": reference,
        "pending": pending,
        "explicit_category": explicit_cat,
        "party": party_obj,
    }


def _connect_txn_json(txn: Transaction) -> dict[str, Any]:
    return {
        "id": txn.id,
        "externalId": txn.external_id or None,
        "sourceId": txn.source_id or f"src_{txn.source_account_id}",
        "date": txn.date.isoformat(),
        "amountCents": txn.amount_cents,
        "amount": dollars(txn.amount_cents),
        "description": txn.description or txn.raw_description,
        "rawDescription": txn.raw_description,
        "memo": txn.memo or "",
        "reference": txn.reference or "",
        "status": txn.status,
        "confidence": txn.confidence,
        "aiSource": txn.ai_source,
        "aiReason": txn.ai_reason,
        "flags": [f for f in (txn.flags or "").split(",") if f],
        "sourceAccount": {
            "id": txn.source_account.id,
            "code": txn.source_account.code,
            "name": txn.source_account.name,
        } if txn.source_account else None,
        "category": {
            "id": txn.category.id,
            "code": txn.category.code,
            "name": txn.category.name,
            "type": txn.category.type,
        } if txn.category else None,
        "party": {
            "id": txn.party.id,
            "name": txn.party.name,
            "kind": txn.party.kind,
        } if txn.party else None,
        "journalEntryId": txn.journal_entry_id,
    }


def ingest_connect_transaction(db: Session, payload: dict[str, Any], actor: str = "Connect API") -> dict[str, Any]:
    """Idempotently ingest or update one Kira Connect transaction through Kira's AI categorization pipeline."""
    parsed = _parse_connect_item(db, payload)
    existing = db.scalar(
        select(Transaction).where(
            Transaction.external_id == parsed["external_id"],
            Transaction.source_id == parsed["source_id"],
        )
    )
    now_str = datetime.now(timezone.utc).replace(tzinfo=None).isoformat()

    if existing is not None:
        existing.date = parsed["date"]
        existing.amount_cents = parsed["amount_cents"]
        existing.raw_description = parsed["raw_description"]
        existing.source_account_id = parsed["source_account"].id
        if parsed["memo"]:
            existing.memo = parsed["memo"]
        if parsed["reference"]:
            existing.reference = parsed["reference"]
        if parsed["party"] is not None:
            existing.party_id = parsed["party"].id
            existing.description = parsed["party"].name
        if parsed["explicit_category"] is not None:
            existing.category_account_id = parsed["explicit_category"].id
            existing.ai_source = "connect"
            existing.ai_reason = f"Category supplied via Connect API ({parsed['explicit_category'].name})"
            if existing.status != "confirmed":
                existing.status = "categorized"
                existing.confidence = 1.0
        elif existing.status != "confirmed":
            suggestion = categorizer.categorize(
                db, existing.raw_description, existing.amount_cents, existing.source_account_id, use_llm=True, feed=True
            )
            if parsed["party"] is not None:
                suggestion.party = parsed["party"]
            categorizer.apply(db, existing, suggestion)
        events = json.loads(existing.activity or "[]")
        events.append({"kind": "edited", "by": actor, "at": now_str, "text": f"Idempotent Connect sync ({parsed['external_id']})."})
        existing.activity = json.dumps(events)
        post_transaction(db, existing)
        db.flush()
        return {**_connect_txn_json(existing), "created": False, "updated": True}

    activity = [{"kind": "imported", "by": actor, "at": now_str, "text": f"Synced via Connect API ({parsed['external_id']})."}]
    txn = Transaction(
        date=parsed["date"],
        raw_description=parsed["raw_description"],
        amount_cents=parsed["amount_cents"],
        source_account_id=parsed["source_account"].id,
        memo=parsed["memo"],
        reference=parsed["reference"],
        external_id=parsed["external_id"],
        source_id=parsed["source_id"],
        activity=json.dumps(activity),
    )
    db.add(txn)
    db.flush()

    suggestion = categorizer.categorize(db, txn.raw_description, txn.amount_cents, txn.source_account_id, use_llm=True, feed=True)
    if parsed["party"] is not None:
        suggestion.party = parsed["party"]
    if parsed["explicit_category"] is not None:
        suggestion.account_id = parsed["explicit_category"].id
        suggestion.confidence = 1.0
        suggestion.source = "connect"
        suggestion.reason = f"Category supplied via Connect API ({parsed['explicit_category'].name})"
    categorizer.apply(db, txn, suggestion)
    if parsed["pending"]:
        flags = set(f for f in txn.flags.split(",") if f)
        flags.add("pending")
        txn.flags = ",".join(sorted(flags))
    db.flush()
    return {**_connect_txn_json(txn), "created": True, "updated": False}


# ---------------------------------------------------------------- Connect API endpoints
@router.get("/businesses")
def list_businesses(request: Request):
    slug, principal = authenticate_request(request, "ledger_read")
    items = []
    with platform.PlatformSessionLocal() as pdb:
        entities = pdb.scalars(
            select(platform.LegalEntity).where(platform.LegalEntity.archived_at.is_(None)).order_by(platform.LegalEntity.id)
        ).all()
        if getattr(principal, "role", "") == "service":
            entities = [e for e in entities if e.slug == slug]
        for le in entities:
            with books.session_for(le.slug) as db:
                comp = db.scalar(select(Company).limit(1))
                lock_date = periods.books_locked_through(db)
                items.append({
                    "slug": le.slug,
                    "name": comp.name if comp else le.name,
                    "currency": comp.currency if comp else "USD",
                    "lockedThrough": lock_date.isoformat() if lock_date else None,
                    "active": le.slug == slug,
                })
    return {"businesses": items}


@router.get("/connections/sources")
def list_connection_sources(request: Request):
    slug, _ = authenticate_request(request, "ledger_read")
    with books.session_for(slug) as db:
        accts = db.scalars(
            select(Account).where(Account.subtype.in_(("bank", "credit_card")), Account.active.is_(True)).order_by(Account.code)
        ).all()
        bals = balances(db)
        out = []
        for a in accts:
            cnt, last_d = db.execute(
                select(func.count(Transaction.id), func.max(Transaction.date)).where(Transaction.source_account_id == a.id)
            ).one()
            review_cnt = db.scalar(
                select(func.count(Transaction.id)).where(
                    Transaction.source_account_id == a.id, Transaction.status == "needs_review"
                )
            )
            out.append({
                "sourceId": f"src_{a.id}",
                "accountId": a.id,
                "code": a.code,
                "name": a.name,
                "type": a.type,
                "subtype": a.subtype,
                "balance": dollars(bals.get(a.id, 0) * (1 if a.type == "asset" else -1)),
                "transactionCount": int(cnt or 0),
                "needsReviewCount": int(review_cnt or 0),
                "lastTransactionDate": last_d.isoformat() if last_d else None,
                "status": "connected",
            })
        return {"business": slug, "sources": out}


class SourceSyncBody(BaseModel):
    sourceId: str | None = None


@router.post("/connections/sources/sync")
def sync_connection_source(request: Request, body: SourceSyncBody | None = None):
    slug, _ = authenticate_request(request, "source_sync")
    with books.session_for(slug) as db:
        src = _resolve_source_account(db, body.sourceId if body else None)
        if not src:
            raise HTTPException(404, "Source account not found.")
        cnt = db.scalar(select(func.count(Transaction.id)).where(Transaction.source_account_id == src.id)) or 0
        needs_review = db.scalar(
            select(func.count(Transaction.id)).where(
                Transaction.source_account_id == src.id, Transaction.status == "needs_review"
            )
        ) or 0
        checks = review_checks.counts(db, periods.today())
        return {
            "sourceId": f"src_{src.id}",
            "accountName": src.name,
            "status": "succeeded",
            "syncedAt": _now_iso(),
            "transactionCount": int(cnt),
            "needsReviewCount": int(needs_review),
            "reviewFlags": checks,
        }


@router.post("/source/transactions")
async def post_source_transactions(request: Request):
    """Kira Connect API: idempotently ingest one transaction or a batch (`{"transactions": [...]}`) into the AGL."""
    slug, principal = authenticate_request(request, "source_sync")
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "Request body must be valid JSON.") from None

    is_batch = isinstance(body, dict) and isinstance(body.get("transactions"), list)
    items = body["transactions"] if is_batch else ([body] if isinstance(body, dict) else None)
    if not items:
        raise HTTPException(422, "Provide a transaction object or {\"transactions\": [...]}.")
    if len(items) > 200:
        raise HTTPException(422, "At most 200 transactions per request.")

    actor = getattr(principal, "name", "Connect API")
    results = []
    try:
        with books.session_for(slug) as db:
            for item in items:
                if not isinstance(item, dict):
                    raise HTTPException(422, "Each transaction must be a JSON object.")
                results.append(ingest_connect_transaction(db, item, actor=actor))
            db.commit()
    except periods.PeriodLockedError as exc:
        return JSONResponse(
            status_code=409,
            content={
                "error": "period_locked",
                "detail": str(exc),
                "date": exc.when.isoformat() if exc.when else None,
            },
        )
    except LedgerError as exc:
        raise HTTPException(400, str(exc)) from None

    if is_batch:
        return {
            "business": slug,
            "count": len(results),
            "created": sum(1 for r in results if r["created"]),
            "updated": sum(1 for r in results if r["updated"]),
            "transactions": results,
        }
    return results[0]


@router.get("/ledger/transactions")
def query_connect_transactions(
    request: Request,
    start: DateType | None = None,
    end: DateType | None = None,
    q: str | None = None,
    status: str | None = None,
    categoryId: int | None = None,
    partyId: int | None = None,
    sourceId: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    slug, _ = authenticate_request(request, "ledger_read")
    with books.session_for(slug) as db:
        stmt = select(Transaction).order_by(Transaction.date.desc(), Transaction.id.desc())
        if start:
            stmt = stmt.where(Transaction.date >= start)
        if end:
            stmt = stmt.where(Transaction.date <= end)
        if status:
            stmt = stmt.where(Transaction.status == status)
        if categoryId is not None:
            stmt = stmt.where(Transaction.category_account_id == categoryId)
        if partyId is not None:
            stmt = stmt.where(Transaction.party_id == partyId)
        if sourceId:
            src = _resolve_source_account(db, sourceId)
            if src:
                stmt = stmt.where(Transaction.source_account_id == src.id)
        if q and q.strip():
            needle = f"%{q.strip().lower()}%"
            stmt = stmt.where(
                func.lower(Transaction.raw_description).like(needle)
                | func.lower(Transaction.description).like(needle)
                | func.lower(Transaction.memo).like(needle)
            )
        rows = db.scalars(stmt.offset(offset).limit(limit)).all()
        return {"business": slug, "count": len(rows), "transactions": [_connect_txn_json(t) for t in rows]}


class ConnectTransactionPatch(BaseModel):
    categoryId: int | None = None
    category: str | None = None
    partyName: str | None = None
    memo: str | None = None
    reference: str | None = None
    date: DateType | None = None
    confirm: bool = True


@router.patch("/ledger/transactions/{txn_id}")
def patch_connect_transaction(txn_id: int, body: ConnectTransactionPatch, request: Request):
    slug, principal = authenticate_request(request, "ledger_write")
    try:
        with books.session_for(slug) as db:
            txn = db.get(Transaction, txn_id)
            if not txn:
                raise HTTPException(404, "Transaction not found.")
            prev_cat = txn.category_account_id
            if body.memo is not None:
                txn.memo = body.memo[:300]
            if body.reference is not None:
                txn.reference = body.reference[:120]
            if body.date is not None:
                txn.date = body.date
            if body.partyName is not None and body.partyName.strip():
                p = categorizer.get_or_create_party(
                    db, body.partyName.strip()[:160], "customer" if txn.amount_cents > 0 else "vendor"
                )
                txn.party_id = p.id
                txn.description = p.name
            new_cat = None
            if body.categoryId is not None:
                new_cat = db.get(Account, body.categoryId)
                if not new_cat or new_cat.active is False:
                    raise HTTPException(400, "Invalid or inactive categoryId.")
            elif body.category is not None:
                new_cat = _resolve_category(db, body.category)
                if not new_cat:
                    raise HTTPException(400, f"Unknown category '{body.category}'.")
            propagated = 0
            if new_cat is not None:
                propagated = categorizer.learn_from_correction(db, txn, new_cat.id, prev_cat)
            elif body.confirm and txn.category_account_id:
                propagated = categorizer.learn_from_correction(db, txn, txn.category_account_id, txn.category_account_id)
            else:
                post_transaction(db, txn)
            events = json.loads(txn.activity or "[]")
            events.append({"kind": "edited", "by": getattr(principal, "name", "Connect API"), "at": _now_iso(), "text": "Updated via Connect API."})
            txn.activity = json.dumps(events)
            db.commit()
            db.refresh(txn)
            return {**_connect_txn_json(txn), "propagatedCount": propagated}
    except periods.PeriodLockedError as exc:
        return JSONResponse(
            status_code=409,
            content={"error": "period_locked", "detail": str(exc), "date": exc.when.isoformat() if exc.when else None},
        )


@router.get("/ledger/categories")
def list_connect_categories(request: Request):
    slug, _ = authenticate_request(request, "ledger_read")
    from . import main as rest

    with books.session_for(slug) as db:
        return {"business": slug, "categories": rest.list_accounts(db=db)}


class ConnectCategoryCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    type: str = Field(..., pattern="^(asset|liability|equity|revenue|expense)$")
    subtype: str = ""
    code: str = ""
    description: str = ""
    parentId: int | None = None


@router.post("/ledger/categories")
def create_connect_category(body: ConnectCategoryCreate, request: Request):
    slug, _ = authenticate_request(request, "ledger_write")
    from . import main as rest

    with books.session_for(slug) as db:
        return rest.create_account(
            rest.AccountCreate(
                name=body.name,
                type=body.type,
                subtype=body.subtype,
                code=body.code,
                description=body.description,
                parent_id=body.parentId,
            ),
            db=db,
        )


@router.get("/ledger/parties")
def list_connect_parties(request: Request, kind: str | None = None):
    slug, _ = authenticate_request(request, "ledger_read")
    from . import main as rest

    with books.session_for(slug) as db:
        return {"business": slug, "parties": rest.list_parties(kind=kind, db=db)}


@router.get("/ledger/reports/{report_type}")
def get_connect_report(
    report_type: str,
    request: Request,
    months: int = Query(6, ge=1, le=36),
    asOf: DateType | None = None,
    basis: str = Query("accrual", pattern="^(accrual|cash)$"),
):
    slug, _ = authenticate_request(request, "ledger_read")
    with books.session_for(slug) as db:
        today = asOf or periods.today()
        kind = report_type.strip().lower().replace("_", "-")
        if kind == "dashboard":
            return {"business": slug, "report": "dashboard", "data": reports.dashboard(db, today)}
        if kind == "pnl":
            start = reports.add_months(today.replace(day=1), -(months - 1))
            return {"business": slug, "report": "pnl", "data": reports.pnl(db, start, today, basis=basis)}
        if kind == "balance-sheet":
            return {"business": slug, "report": "balance-sheet", "data": reports.balance_sheet(db, months=min(months, 18), as_of=today, basis=basis)}
        if kind == "cash-flow":
            start = reports.add_months(today.replace(day=1), -(months - 1))
            return {"business": slug, "report": "cash-flow", "data": reports.cash_flow(db, start, today)}
        if kind in ("ar-aging", "ap-aging"):
            return {"business": slug, "report": kind, "data": aging.aging(db, kind[:2], today)}
        raise HTTPException(404, f"Unknown report_type '{report_type}'. Use dashboard, pnl, balance-sheet, cash-flow, ar-aging, or ap-aging.")


@router.get("/ledger/review-checks")
def list_connect_review_checks(request: Request, group: str | None = None):
    slug, _ = authenticate_request(request, "ledger_read")
    with books.session_for(slug) as db:
        today = periods.today()
        return {
            "business": slug,
            "counts": review_checks.counts(db, today),
            "items": review_checks.items(db, today, group=group),
        }


@router.get("/ai/status")
def get_connect_ai_status(request: Request):
    slug, _ = authenticate_request(request, "ledger_read")
    with books.session_for(slug) as db:
        return {"business": slug, **categorizer.pipeline_status(db)}


# ---------------------------------------------------------------- OpenAPI 3.1 + /llms.txt
@router.get("/openapi.json")
def connect_openapi(request: Request):
    base = str(request.base_url).rstrip("/")
    return {
        "openapi": "3.1.0",
        "info": {
            "title": "Kira Connect API (Kira-Compatible AGL)",
            "version": "1.0.0",
            "description": "AI-native Autonomous General Ledger REST API & MCP server for Kira.",
        },
        "servers": [{"url": f"{base}/v1"}],
        "components": {
            "securitySchemes": {
                "bearerAuth": {"type": "http", "scheme": "bearer", "bearerFormat": "kira_at_... or kira_sa_..."},
                "oauth2": {
                    "type": "oauth2",
                    "flows": {
                        "clientCredentials": {
                            "tokenUrl": f"{base}/v1/oauth/token",
                            "scopes": {developer.SCOPE_TO_KIRA[k]: desc for k, (_, desc) in developer.SCOPES.items()},
                        }
                    },
                },
            }
        },
        "security": [{"bearerAuth": []}],
        "paths": {
            "/oauth/token": {"post": {"summary": "Exchange Service Account credentials for an OAuth 2.0 Bearer access token"}},
            "/businesses": {"get": {"summary": "List accessible businesses / legal entities (ledger:read)"}},
            "/connections/sources": {"get": {"summary": "List connected bank & credit card sources (ledger:read)"}},
            "/connections/sources/sync": {"post": {"summary": "Trigger a source sync check and return SyncResult (source:sync)"}},
            "/source/transactions": {
                "post": {
                    "summary": "Idempotently ingest raw transactions into Kira's AI categorization pipeline (source:sync)",
                    "description": "Upserts by (sourceId, externalId). Accepts Kira minor-unit entries[] schema or flat shorthand.",
                }
            },
            "/ledger/transactions": {"get": {"summary": "Search and filter ledger transactions (ledger:read)"}},
            "/ledger/transactions/{txn_id}": {"patch": {"summary": "Recategorize or update a transaction, learning rules (ledger:write, locked-period guarded)"}},
            "/ledger/categories": {
                "get": {"summary": "List Chart of Accounts categories (ledger:read)"},
                "post": {"summary": "Create a new category (ledger:write)"},
            },
            "/ledger/parties": {"get": {"summary": "List vendors and customers (ledger:read)"}},
            "/ledger/reports/{report_type}": {"get": {"summary": "Live financial statements: dashboard, pnl, balance-sheet, cash-flow, ar-aging, ap-aging (ledger:read)"}},
            "/ledger/review-checks": {"get": {"summary": "List active Book & Review quality check flags (ledger:read)"}},
        },
    }


def llms_txt_content(base_url: str) -> str:
    base = base_url.rstrip("/")
    return f"""# Kira — Autonomous General Ledger (Kira-Compatible Connect API & MCP Server)

> AI-native accounting platform with a Kira-compatible REST Connect API (`/v1`), OpenAPI spec (`/v1/openapi.json`), and Read + Write Model Context Protocol (MCP) server (`/mcp`).

## Authentication
Create a Service Account on Kira's **Developer** page to obtain a secret key (`kira_sa_...`) with scoped permissions:
- `source:sync` (`source_sync`): Ingest raw transactions into Kira's AI categorization & matching pipeline
- `ledger:read` (`ledger_read`): Read businesses, transactions, categories, parties, financial reports, and review checks
- `ledger:write` (`ledger_write`): Recategorize transactions, post balanced journal entries, create bills/invoices/categories (strictly guarded by locked accounting periods)
- `vault:write` (`vault_write`): Upload documents to the Vault

Pass credentials either:
1. Directly via `Authorization: Bearer kira_sa_...`
2. Or exchange via OAuth 2.0 `POST {base}/v1/oauth/token` (`grant_type=client_credentials`, `client_secret=kira_sa_...`) for a 1-hour Bearer token (`kira_at_...`).

Select a legal entity with header `X-Kira-Legal-Entity: <business-slug>` (or call MCP tool `select_business`).

## Connect API Endpoints (`{base}/v1`)
- `POST {base}/v1/oauth/token` — OAuth 2.0 `client_credentials` token exchange
- `GET {base}/v1/openapi.json` — OpenAPI 3.1 specification
- `GET {base}/v1/businesses` — List businesses
- `GET {base}/v1/connections/sources` — List connected bank & card sources
- `POST {base}/v1/connections/sources/sync` — Trigger sync check (`SyncResult`)
- `POST {base}/v1/source/transactions` — Idempotent transaction ingestion (`externalId`, `sourceId`, `date`, `entries[]` in minor units / cents) into Kira's 5-layer AI pipeline
- `GET {base}/v1/ledger/transactions` — Query ledger transactions
- `PATCH {base}/v1/ledger/transactions/{{id}}` — Recategorize/update transaction (learns rules & propagates; HTTP 409 on locked periods)
- `GET / POST {base}/v1/ledger/categories` — Read or create Chart of Accounts categories
- `GET {base}/v1/ledger/parties` — List vendors & customers
- `GET {base}/v1/ledger/reports/{{dashboard|pnl|balance-sheet|cash-flow|ar-aging|ap-aging}}` — Live financial statements
- `GET {base}/v1/ledger/review-checks` — Book & Review exception inbox flags

## MCP Server (`{base}/mcp` or stdio `python backend/kira_mcp.py`)
Protocol: Model Context Protocol JSON-RPC 2.0 (`2025-03-26`, Streamable HTTP).

### Read Tools (`ledger:read`)
- `list_businesses`, `select_business`, `list_business_users`
- `query_transactions`, `get_transaction`, `list_categories`, `list_parties`
- `get_financial_report`, `list_review_items`, `list_bills`, `list_invoices`, `list_locked_periods`, `ask_kira`

### Source Sync Tool (`source:sync`)
- `ingest_source_transaction` — Idempotent AI-categorized ingestion into the ledger

### Write Tools (`ledger:write`, Locked-Period Guarded)
- `update_transaction`, `create_journal_entry`, `create_category`, `update_category`, `create_bill`, `create_invoice`
"""


@docs_router.get("/llms.txt", response_class=PlainTextResponse)
def get_llms_txt(request: Request):
    return PlainTextResponse(llms_txt_content(str(request.base_url)), media_type="text/markdown; charset=utf-8")
