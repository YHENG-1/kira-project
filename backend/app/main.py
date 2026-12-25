"""FastAPI application for Kira — an AI-Native Accounting Platform."""
import base64
import csv
import io
import json
import random
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import date, date as DateType, datetime, timedelta
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, inspect, or_, select, text, update
from sqlalchemy.orm import Session, selectinload

from . import auth, graphql_schema, matching, reconcile, settings, vault
from .ai import assistant, categorizer, insights, llm
from .ai.normalize import fingerprint, party_name
from .ai.vector import INDEX
from .db import Base, SessionLocal, engine, get_db, utcnow
from .ledger import (
    feed_accounts,
    same_account_ok,
    set_same_account,
    LedgerError,
    account_by_code,
    balances,
    delete_entry,
    dollars,
    natural_sign,
    post_entry,
    post_transaction,
)
from .chart import SUGGESTED
from . import subtypes
from .models import (
    CatalogItem,
    Account,
    Bill,
    CategoryComment,
    CategoryGroup,
    Dimension,
    Company,
    Document,
    Invoice,
    JournalEntry,
    JournalLine,
    Party,
    Rule,
    Transaction,
    User,
)
from .periods import (
    PeriodLockedError,
    PeriodLockRefused,
    is_locked,
    list_periods,
    lock_finished_months,
    lock_months,
    locked_months,
    month_key,
    reopen_months,
)
from .reports import (
    pnl_by_dimension,
    account_activity,
    add_months,
    balance_sheet,
    cash_flow,
    dashboard,
    month_end,
    party_activity,
    pnl,
    vendor_spend,
)
from .seed import seed


NEW_COLUMNS = {
    "schedules": {"existing_cents": "INTEGER NOT NULL DEFAULT 0", "cutover_date": "DATE"},
    "period_locks": {"locked_by": "VARCHAR(120) NOT NULL DEFAULT ''", "locked_by_email": "VARCHAR(200) NOT NULL DEFAULT ''"},
    "report_packages": {"layout": "TEXT NOT NULL DEFAULT '{}'"},
    "dimensions": {"active": "BOOLEAN NOT NULL DEFAULT 1", "description": "TEXT NOT NULL DEFAULT ''"},
    "parties": {
        "party_type": "VARCHAR(20) NOT NULL DEFAULT 'business'",
        "legal_name": "VARCHAR(160) NOT NULL DEFAULT ''",
        "description": "TEXT NOT NULL DEFAULT ''",
        "website": "VARCHAR(300) NOT NULL DEFAULT ''",
        "account_number": "VARCHAR(80) NOT NULL DEFAULT ''",
    },
    "reconciliations": {"covers_history": "BOOLEAN NOT NULL DEFAULT 0"},
    "documents": {
        "transaction_id": "INTEGER REFERENCES transactions(id)",
        "bill_id": "INTEGER REFERENCES bills(id)",
        "catalog_item_id": "INTEGER REFERENCES catalog_items(id)",
        "catalog_discount_id": "INTEGER REFERENCES catalog_discounts(id)",
    },
    "transactions": {
        "reference": "VARCHAR(120) NOT NULL DEFAULT ''",
        "activity": "TEXT NOT NULL DEFAULT '[]'",
        "department_id": "INTEGER REFERENCES dimensions(id)",
        "location_id": "INTEGER REFERENCES dimensions(id)",
        "matched": "TEXT NOT NULL DEFAULT '[]'",
        "splits": "TEXT NOT NULL DEFAULT '[]'",
        "external_id": "VARCHAR(160) NOT NULL DEFAULT ''",
        "source_id": "VARCHAR(80) NOT NULL DEFAULT ''",
    },
    "journal_entries": {
        "reference": "VARCHAR(120) NOT NULL DEFAULT ''",
        "kind": "VARCHAR(20) NOT NULL DEFAULT ''",
        "created_by": "VARCHAR(120) NOT NULL DEFAULT ''",
    },
    "journal_lines": {
        "description": "VARCHAR(300) NOT NULL DEFAULT ''",
        "department_id": "INTEGER REFERENCES dimensions(id)",
        "location_id": "INTEGER REFERENCES dimensions(id)",
    },
    "bills": {
        "source": "VARCHAR(20) NOT NULL DEFAULT 'manual'",
        "document_id": "INTEGER REFERENCES documents(id)",
        "reference": "VARCHAR(120) NOT NULL DEFAULT ''",
        "lines": "TEXT NOT NULL DEFAULT '[]'",
        "read_fields": "TEXT NOT NULL DEFAULT '[]'",
        "vendor_email": "VARCHAR(160) NOT NULL DEFAULT ''",
        "vendor_new": "BOOLEAN NOT NULL DEFAULT 0",
        "activity": "TEXT NOT NULL DEFAULT '[]'",
        "void_date": "DATE",
        "void_reason": "TEXT NOT NULL DEFAULT ''",
        "approver_id": "INTEGER REFERENCES users(id)",
        "approver_set": "BOOLEAN NOT NULL DEFAULT 0",
    },
    "accounts": {
        "parent_id": "INTEGER REFERENCES accounts(id)",
        "active": "BOOLEAN NOT NULL DEFAULT 1",
        "icon": "VARCHAR(40) NOT NULL DEFAULT ''",
        "detail": "VARCHAR(60) NOT NULL DEFAULT ''",
    },
    "invoices": {
        "reference": "VARCHAR(120) NOT NULL DEFAULT ''",
        "lines": "TEXT NOT NULL DEFAULT '[]'",
        "discount_cents": "INTEGER NOT NULL DEFAULT 0",
        "discount_label": "VARCHAR(120) NOT NULL DEFAULT ''",
        "activity": "TEXT NOT NULL DEFAULT '[]'",
        "void_date": "DATE",
        "void_reason": "TEXT NOT NULL DEFAULT ''",
        "delivery": "VARCHAR(20) NOT NULL DEFAULT ''",
    },
}


def _add_missing_columns(tables, eng=None) -> None:
    with (eng or engine).begin() as connection:
        for table, columns in NEW_COLUMNS.items():
            if not tables.has_table(table):
                continue
            existing = {c["name"] for c in tables.get_columns(table)}
            for name, definition in columns.items():
                if name not in existing:
                    connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {definition}"))


def _ensure_seeded():
    tables = inspect(engine)
    upgrading_to_locks = not tables.has_table("period_locks")
    upgrading_to_reconciliations = not tables.has_table("reconciliations")
    columns = set() if upgrading_to_reconciliations else {c["name"] for c in tables.get_columns("reconciliations")}
    upgrading_to_edit_tracking = not upgrading_to_reconciliations and "manual_edits" not in columns
    with engine.begin() as connection:
        if upgrading_to_edit_tracking:
            connection.execute(text("ALTER TABLE reconciliations ADD COLUMN manual_edits BOOLEAN NOT NULL DEFAULT 0"))
            connection.execute(text("ALTER TABLE reconciliations ADD COLUMN ledger_fingerprint VARCHAR(64) NOT NULL DEFAULT ''"))
        if not upgrading_to_reconciliations and "activity" not in columns:
            connection.execute(text("ALTER TABLE reconciliations ADD COLUMN activity TEXT NOT NULL DEFAULT '[]'"))
        if not upgrading_to_reconciliations and "statement_pdf" not in columns:
            connection.execute(text("ALTER TABLE reconciliations ADD COLUMN statement_pdf BLOB"))
            connection.execute(text("ALTER TABLE reconciliations ADD COLUMN statement_marks TEXT NOT NULL DEFAULT '{}'"))
    _add_missing_columns(tables)
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        if not db.scalar(select(Account.id).limit(1)):
            seed(db)
            return
        # Upgrades for books from before these tables existed. Each runs once,
        # so a month reopened later stays open across restarts.
        if upgrading_to_locks:
            lock_finished_months(db)
            db.flush()
        if upgrading_to_reconciliations:
            reconcile.backfill_locked_months(db)
        if upgrading_to_edit_tracking:
            reconcile.track_edits_on_existing(db)
        db.commit()


def prepare_legal_entity(eng, slug: str) -> None:
    """A business's database, the first time it's opened: every table, every column. A new business starts with
    no categories; the setup card on its dashboard asks whether to start fresh or import them."""
    Base.metadata.create_all(bind=eng)
    _add_missing_columns(inspect(eng), eng)


@asynccontextmanager
async def lifespan(_: FastAPI):
    from . import platform

    platform.bootstrap(prepare_legal_entity)
    _ensure_seeded()
    # Scheduled reports (Kira' Firm Settings → Accounting) run in the background while the server is up.
    import asyncio
    import os
    import sys

    from . import report_scheduler

    task = None
    if os.getenv("KIRA_REPORT_SCHEDULER", "1") != "0" and "pytest" not in sys.modules:
        task = asyncio.create_task(report_scheduler.loop())
    yield
    if task is not None:
        task.cancel()


app = FastAPI(
    title="Kira — Autonomous General Ledger API",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

# The browser app and this API share an origin, so no cross-origin access is
# allowed. In development, Vite proxies /api to keep that true.
from fastapi.middleware.gzip import GZipMiddleware  # noqa: E402
from . import closed_period as _closed_period  # noqa: E402

# Compress JS/CSS/JSON responses (~3-4x smaller on Render free tier).
app.add_middleware(GZipMiddleware, minimum_size=1000)
# Runs after require_login (added first = inner): an approver's confirmed change in a locked period.
app.middleware("http")(_closed_period.approver_override)
app.middleware("http")(auth.require_login)
app.include_router(auth.router)
from . import onboarding  # noqa: E402

app.include_router(onboarding.router)
from . import google_auth, organization  # noqa: E402

app.include_router(organization.router)
app.include_router(google_auth.router)
from . import report_settings  # noqa: E402

app.include_router(report_settings.router)
from . import custom_reports  # noqa: E402

app.include_router(custom_reports.router)
from . import report_builder as _report_builder  # noqa: E402
app.include_router(_report_builder.table_router())
from . import threads as _threads  # noqa: E402
app.include_router(_threads.router)
from . import schedules as _schedules  # noqa: E402
app.include_router(_schedules.router)
app.include_router(_closed_period.router)
app.include_router(_threads.notifications_router)
from . import autocount  # noqa: E402

app.include_router(autocount.router)
from . import payroll_leave  # noqa: E402

payroll_leave.ensure_tables()
app.include_router(payroll_leave.router)


@app.exception_handler(LedgerError)
async def _ledger_error(_: Request, exc: LedgerError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(PeriodLockedError)
@app.exception_handler(PeriodLockRefused)
@app.exception_handler(reconcile.ReconciliationRefused)
async def _period_lock_conflict(request: Request, exc: Exception):
    if isinstance(exc, PeriodLockedError):
        from .closed_period import is_approver
        when = getattr(exc, "when", None)
        return JSONResponse(status_code=409, content={"detail": str(exc), "code": "period_locked",
                                                      "date": when.isoformat() if when else None, "can_approve": is_approver(request)})
    return JSONResponse(status_code=409, content={"detail": str(exc)})


def _today(db: Session) -> date:
    latest = db.scalar(select(func.max(Transaction.date)))
    return latest or date.today()


def _serialize_splits(t: Transaction, accts: dict[int, Account], parties: dict[int, Party]) -> list[dict[str, Any]]:
    raw = json.loads(t.splits or "[]")
    out: list[dict[str, Any]] = []
    for idx, sp in enumerate(raw):
        cid = sp.get("category_account_id")
        sc = accts.get(cid) if cid else None
        pid = sp.get("party_id")
        sp_party = parties.get(pid) if pid else None
        amt_c = int(sp.get("amount_cents") or 0)
        out.append({
            "index": idx,
            "category_account_id": cid,
            "category": {"id": sc.id, "code": sc.code, "name": sc.name, "type": sc.type} if sc else None,
            "amount_cents": amt_c,
            "amount": dollars(amt_c),
            "description": sp.get("description") or "",
            "party_id": pid,
            "party": {"id": sp_party.id, "name": sp_party.name, "kind": sp_party.kind, "color": sp_party.color} if sp_party else None,
            "department_id": sp.get("department_id"),
            "location_id": sp.get("location_id"),
        })
    return out


def _serialize_txn(t: Transaction, accts: dict[int, Account], parties: dict[int, Party]) -> dict[str, Any]:
    cat = accts.get(t.category_account_id) if t.category_account_id else None
    src = accts.get(t.source_account_id)
    party = parties.get(t.party_id) if t.party_id else None
    return {
        "id": t.id,
        "date": t.date.isoformat(),
        "raw_description": t.raw_description,
        "description": t.description or t.raw_description,
        "memo": t.memo,
        "amount": dollars(t.amount_cents),
        "amount_cents": t.amount_cents,
        "source_account": {"id": src.id, "code": src.code, "name": src.name} if src else None,
        "party": {"id": party.id, "name": party.name, "kind": party.kind, "color": party.color} if party else None,
        "category": {"id": cat.id, "code": cat.code, "name": cat.name, "type": cat.type} if cat else None,
        "status": t.status,
        "confidence": round(t.confidence, 3),
        "ai_source": t.ai_source,
        "ai_reason": t.ai_reason,
        "flags": [f for f in t.flags.split(",") if f],
        "journal_entry_id": t.journal_entry_id,
        "reference": t.reference,
        "department_id": t.department_id,
        "location_id": t.location_id,
        "matched_count": len(json.loads(t.matched or "[]")),
        "splits": _serialize_splits(t, accts, parties),
        # Who entered it by hand; empty for one that arrived from a bank feed.
        "created_by": next((e.get("by", "") for e in json.loads(t.activity or "[]") if e.get("kind") == "created"), ""),
    }


# ---------------------------------------------------------------- Meta & Dashboard
# GraphQL: see gql/books.py
def get_meta(db: Session = Depends(get_db)):
    comp = db.scalar(select(Company))
    today = _today(db)
    categorizer.ensure_index(db)
    total_txns = db.scalar(select(func.count(Transaction.id))) or 0
    review_txns = db.scalar(select(func.count(Transaction.id)).where(Transaction.status == "needs_review")) or 0
    auto_txns = db.scalar(select(func.count(Transaction.id)).where(Transaction.status == "categorized")) or 0
    rules_n = db.scalar(select(func.count(Rule.id))) or 0
    return {
        "company": {"name": comp.name if comp else "Acme Robotics, Inc.", "currency": comp.currency if comp else "USD", "industry": comp.industry if comp else "B2B SaaS"},
        "today": today.isoformat(),
        "ai_provider": llm.provider() or "kira-local",
        "vector_index_size": INDEX.n,
        "rules_count": rules_n,
        "counts": {
            "total": total_txns,
            "needs_review": review_txns,
            "categorized": auto_txns,
            "confirmed": total_txns - review_txns - auto_txns,
        },
    }


# GraphQL: see gql/books.py
def get_dashboard(db: Session = Depends(get_db)):
    today = _today(db)
    d = dashboard(db, today)
    d["narrative"] = insights.narrative(db, today)
    d["insights"] = insights.insights(db, today)
    return d


# ---------------------------------------------------------------- Chart of Accounts & Activity
# Subtypes a category can have, by type. The reports read these, so the
# category manager only offers ones they know where to put.
ACCOUNT_SUBTYPES = {
    "asset": ("bank", "ar", "current", "fixed", "other"),
    "liability": ("credit_card", "ap", "current", "long_term"),
    "equity": ("stock", "retained", "other"),
    "revenue": ("operating", "other"),
    "expense": ("cogs", "opex", "other"),
}
# Categories the books rely on, by subtype. Switching one off would break them.
ESSENTIAL_SUBTYPES = {"bank", "credit_card", "ar", "ap", "suspense", "retained"}


class AccountCreate(BaseModel):
    code: str = ""
    name: str
    type: str | None = None
    subtype: str | None = None
    # A detailed subtype from /api/category-subtypes; it sets the type and subtype when given.
    detail: str | None = None
    description: str = ""
    icon: str = ""
    parent_id: int | None = None


class AccountUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    description: str | None = None
    icon: str | None = None
    parent_id: int | None = None
    active: bool | None = None


def _detail_of(a: Account) -> str:
    return a.detail or subtypes.default_detail(a.type, a.subtype, a.name)


# GraphQL: see gql/categories.py
def list_category_subtypes():
    """The detailed subtypes offered in each group, for the New Category form and filters."""
    return subtypes.catalog()


def _account_json(a: Account, balance_cents: int = 0, line_count: int = 0, feed_count: int = 0) -> dict:
    return {
        "id": a.id,
        "code": a.code,
        "name": a.name,
        "type": a.type,
        "subtype": a.subtype,
        "description": a.description,
        "is_system": a.is_system,
        "parent_id": a.parent_id,
        "active": a.active is not False,
        "icon": a.icon or "",
        "detail": _detail_of(a),
        "balance": dollars(balance_cents),
        "line_count": line_count,
        "feed_count": feed_count,
    }


# Where numbering starts for a kind of category that has none yet.
CODE_BASES = {"asset": "1000", "liability": "2000", "equity": "3000", "revenue": "4000", "expense": "6000"}
SUBTYPE_CODE_BASES = {("revenue", "other"): "4900", ("expense", "cogs"): "5000", ("expense", "other"): "7000"}


def _next_code(db: Session, type_: str, subtype: str, after: str = "") -> str:
    """The first free number after `after`, or after the last category of the same kind."""
    codes = set(db.scalars(select(Account.code)))
    if not after.isdigit():
        same = [
            int(c)
            for c in db.scalars(select(Account.code).where(Account.type == type_, Account.subtype == subtype))
            if c.isdigit()
        ]
        after = str(max(same)) if same else SUBTYPE_CODE_BASES.get((type_, subtype), CODE_BASES[type_])
    n = int(after) + 1
    while str(n) in codes:
        n += 1
    return str(n)


def _check_parent(db: Session, a_type: str, parent_id: int | None, child_id: int | None = None) -> Account | None:
    if parent_id is None:
        return None
    parent = db.get(Account, parent_id)
    if not parent:
        raise HTTPException(404, "Parent category not found")
    if parent.type != a_type:
        raise HTTPException(400, "A sub-category must be the same type as its parent.")
    if parent.active is False:
        raise HTTPException(400, f"{parent.name} is deactivated. Activate it before adding to it.")
    # Walk up from the new parent: reaching the category itself would make a loop.
    seen, node = set(), parent
    while node is not None and node.id not in seen:
        if node.id == child_id:
            raise HTTPException(400, "A category can't sit under itself or one of its own sub-categories.")
        seen.add(node.id)
        node = db.get(Account, node.parent_id) if node.parent_id else None
    return parent


def _check_code(db: Session, code: str, own_id: int | None = None, own_group: str | None = None) -> str:
    code = code.strip()
    if not code:
        raise HTTPException(400, "Enter a category number.")
    if len(code) > 10:
        raise HTTPException(400, "Category numbers can be at most 10 characters.")
    clash = db.scalar(select(Account).where(Account.code == code))
    if clash and clash.id != own_id:
        raise HTTPException(400, f"Category number {code} is already used by {clash.name}.")
    for g in _groups(db):
        if g["code"] == code and g["key"] != own_group:
            raise HTTPException(400, f"Category number {code} is already used by {g['name']}.")
    return code


# ---------------------------------------------------------------- Departments and locations
DIMENSION_KINDS = {"department": "department", "location": "location"}


def _dimension(db: Session, dim_id: int | None, kind: str) -> Dimension:
    d = db.get(Dimension, dim_id) if dim_id else None
    if not d or d.kind != kind:
        raise HTTPException(404, f"That {kind} doesn't exist.")
    return d


dimension_available = categorizer.dimension_available


def _taggable(db: Session, dim_id: int, kind: str, keep=()) -> Dimension:
    """A department or location to tag with now. A deactivated one (or one under a deactivated one) is refused,
    except where the line already carries it (`keep`), as Kira keeps existing tags."""
    d = _dimension(db, dim_id, kind)
    if d.id not in set(keep) and not dimension_available(db, d):
        raise HTTPException(400, f"{d.name} is deactivated. Reactivate it to book transactions to it.")
    return d


class DimensionIn(BaseModel):
    kind: str
    name: str = Field(max_length=120)
    parent_id: int | None = None
    description: str | None = Field(default="", max_length=2000)


class DimensionUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    parent_id: int | None = None
    active: bool | None = None
    description: str | None = Field(default=None, max_length=2000)


def _dimension_checks(db: Session, kind: str, name: str, parent_id: int | None, own_id: int | None = None) -> str:
    name = name.strip()
    if not name:
        raise HTTPException(400, f"Enter a {kind} name.")
    clash = db.scalar(select(Dimension).where(Dimension.kind == kind, func.lower(Dimension.name) == name.lower()))
    if clash and clash.id != own_id:
        raise HTTPException(400, f"There's already a {kind} called {clash.name}.")
    node = _dimension(db, parent_id, kind) if parent_id else None
    seen = set()
    while node is not None and node.id not in seen:
        if node.id == own_id:
            raise HTTPException(400, f"A {kind} can't sit under itself or one of its own children.")
        seen.add(node.id)
        node = db.get(Dimension, node.parent_id) if node.parent_id else None
    return name


def _dimension_rows(db: Session, kind: str) -> list[dict]:
    column = JournalLine.department_id if kind == "department" else JournalLine.location_id
    counts = dict(db.execute(select(column, func.count(JournalLine.id)).where(column.is_not(None)).group_by(column)).all())
    rows = db.scalars(select(Dimension).where(Dimension.kind == kind).order_by(func.lower(Dimension.name))).all()
    by_id = {d.id: d for d in rows}

    def available(d: Dimension) -> bool:
        seen = set()
        while d is not None and d.id not in seen:
            if d.active is False:
                return False
            seen.add(d.id)
            d = by_id.get(d.parent_id) if d.parent_id else None
        return True

    return [{"id": d.id, "kind": d.kind, "name": d.name, "parent_id": d.parent_id, "line_count": int(counts.get(d.id, 0)),
             "active": d.active is not False, "available": available(d), "description": d.description or ""} for d in rows]


# GraphQL: see gql/books.py
def list_dimensions(kind: str = Query(...), db: Session = Depends(get_db)):
    if kind not in DIMENSION_KINDS:
        raise HTTPException(400, "Choose department or location.")
    return _dimension_rows(db, kind)


# GraphQL: see gql/books.py
def create_dimension(body: DimensionIn, db: Session = Depends(get_db)):
    if body.kind not in DIMENSION_KINDS:
        raise HTTPException(400, "Choose department or location.")
    name = _dimension_checks(db, body.kind, body.name, body.parent_id)
    d = Dimension(kind=body.kind, name=name, parent_id=body.parent_id, description=(body.description or "").strip())
    db.add(d)
    db.commit()
    return next(r for r in _dimension_rows(db, body.kind) if r["id"] == d.id)


# GraphQL: see gql/books.py
def update_dimension(dim_id: int, body: DimensionUpdate, db: Session = Depends(get_db)):
    d = db.get(Dimension, dim_id)
    if not d:
        raise HTTPException(404, "Not found")
    parent_id = body.parent_id if "parent_id" in body.model_fields_set else d.parent_id
    d.name = _dimension_checks(db, d.kind, body.name if body.name is not None else d.name, parent_id, d.id)
    d.parent_id = parent_id
    if body.active is not None:
        d.active = body.active
    if body.description is not None:
        d.description = body.description.strip()
    db.commit()
    return next(r for r in _dimension_rows(db, d.kind) if r["id"] == d.id)


def _dimension_scope(db: Session, department_id: int | None, location_id: int | None, dimension: str | None):
    """Kira' department / location pages: the journal-line column to filter on and the ids it may hold (the one asked
    for and everything nested under it), or None for a kind's automatic root (every line tagged with that kind)."""
    if department_id is not None or location_id is not None:
        kind = "department" if department_id is not None else "location"
        root = _dimension(db, department_id if department_id is not None else location_id, kind)
        kids: dict[int, list[int]] = {}
        for d in db.scalars(select(Dimension).where(Dimension.kind == kind)):
            if d.parent_id:
                kids.setdefault(d.parent_id, []).append(d.id)
        ids, todo = set(), [root.id]
        while todo:
            n = todo.pop()
            if n not in ids:
                ids.add(n)
                todo.extend(kids.get(n, []))
        return kind, ids
    if dimension not in DIMENSION_KINDS:
        raise HTTPException(400, "Choose department or location.")
    return dimension, None


def _dimension_filter(q, kind: str, ids):
    column = JournalLine.department_id if kind == "department" else JournalLine.location_id
    return q.where(column.in_(ids)) if ids is not None else q.where(column.is_not(None))


# GraphQL: see gql/books.py
def delete_dimension(dim_id: int, db: Session = Depends(get_db)):
    """Removes a department or location. What sat under it moves up a level, and anything
    tagged with it becomes untagged; amounts and categories don't change."""
    d = db.get(Dimension, dim_id)
    if not d:
        raise HTTPException(404, "Not found")
    db.execute(update(Dimension).where(Dimension.parent_id == d.id).values(parent_id=d.parent_id))
    field = "department_id" if d.kind == "department" else "location_id"
    db.execute(update(JournalLine).where(getattr(JournalLine, field) == d.id).values({field: None}))
    db.execute(update(Transaction).where(getattr(Transaction, field) == d.id).values({field: None}))
    db.delete(d)
    db.commit()
    return {"deleted": dim_id}


def _dimension_named(db: Session, kind: str, name: str) -> Dimension:
    """The department or location with this name, made if it doesn't exist yet."""
    name = name.strip()[:120]
    d = db.scalar(select(Dimension).where(Dimension.kind == kind, func.lower(Dimension.name) == name.lower()))
    if not d:
        d = Dimension(kind=kind, name=name)
        db.add(d)
        db.flush()
    return d


# ---------------------------------------------------------------- The eight top-level groups
# Every category sits in one of these by its type and subtype. They aren't
# accounts, so nothing is booked to them; they only carry a number, an icon
# and a description that can be edited.
CATEGORY_GROUPS = {
    "asset": ("Assets", "10000", "What the company owns: cash, money owed to it, and equipment."),
    "liability": ("Liabilities", "20000", "What the company owes: card balances, unpaid bills, and loans."),
    "equity": ("Equity", "30000", "Money put in by owners and investors, plus the profit kept."),
    "revenue": ("Revenue", "40000", "Income from what the company sells."),
    "cogs": ("Cost of Revenue", "50000", "Costs that grow with each sale, like hosting and payment fees."),
    "opex": ("Operating Expenses", "60000", "The everyday costs of running the company."),
    "other_income": ("Other Income", "80000", "Income from outside the main business, such as interest."),
    "other_expense": ("Other Expenses", "90000", "Costs outside the main business, such as one-off losses."),
}


def group_of(a: Account) -> str:
    if a.type in ("asset", "liability", "equity"):
        return a.type
    if a.type == "revenue":
        return "other_income" if a.subtype == "other" else "revenue"
    if a.subtype == "cogs":
        return "cogs"
    return "other_expense" if a.subtype == "other" else "opex"


def _groups(db: Session) -> list[dict]:
    saved = {g.key: g for g in db.scalars(select(CategoryGroup))}
    out = []
    for key, (name, code, blurb) in CATEGORY_GROUPS.items():
        g = saved.get(key)
        out.append({
            "key": key,
            "name": name,
            "code": g.code if g and g.code else code,
            "icon": g.icon if g else "",
            "description": g.description if g else blurb,
        })
    return out


class GroupUpdate(BaseModel):
    code: str | None = None
    icon: str | None = None
    description: str | None = None


# GraphQL: see gql/categories.py
def list_category_groups(db: Session = Depends(get_db)):
    return _groups(db)


# GraphQL: see gql/categories.py
def update_category_group(key: str, body: GroupUpdate, db: Session = Depends(get_db)):
    if key not in CATEGORY_GROUPS:
        raise HTTPException(404, "Category not found")
    current = next(g for g in _groups(db) if g["key"] == key)
    row = db.get(CategoryGroup, key) or CategoryGroup(
        key=key, code=current["code"], icon=current["icon"], description=current["description"]
    )
    if body.code is not None:
        row.code = _check_code(db, body.code, own_group=key)
    if body.icon is not None:
        row.icon = body.icon.strip()[:40]
    if body.description is not None:
        row.description = body.description.strip()
    db.add(row)
    db.commit()
    return next(g for g in _groups(db) if g["key"] == key)


def _suggestions(db: Session) -> list[dict]:
    taken = {n.lower() for n in db.scalars(select(Account.name))}
    return [
        {"key": k, "code": code, "name": name, "type": t, "subtype": st, "description": desc, "detail": subtypes.default_detail(t, st, name)}
        for k, code, name, t, st, desc in SUGGESTED
        if name.lower() not in taken
    ]


# GraphQL: see gql/categories.py
def list_category_suggestions(db: Session = Depends(get_db)):
    """Ready-made categories not switched on yet, shown as Inactive in the manager."""
    return _suggestions(db)


# GraphQL: see gql/categories.py
def activate_category_suggestion(key: str, db: Session = Depends(get_db)):
    s = next((x for x in _suggestions(db) if x["key"] == key), None)
    if not s:
        raise HTTPException(404, "That category is already active or doesn't exist.")
    try:
        code = _check_code(db, s["code"])
    except HTTPException:
        code = _next_code(db, s["type"], s["subtype"])
    a = Account(
        code=code, name=s["name"], type=s["type"], subtype=s["subtype"],
        description=s["description"], icon="", parent_id=None, is_system=False, active=True, detail=s["detail"],
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    return _account_json(a)


def _category_key(db: Session, key: str) -> str:
    if key in CATEGORY_GROUPS or (key.isdigit() and db.get(Account, int(key))):
        return key
    # A department's or location's page keeps its comments here too: "department:<id>", "location:root".
    kind, _, ref = key.partition(":")
    if kind in DIMENSION_KINDS and (ref == "root" or (ref.isdigit() and (d := db.get(Dimension, int(ref))) and d.kind == kind)):
        return key
    raise HTTPException(404, "Category not found")


class CategoryCommentIn(BaseModel):
    text: str = Field(max_length=2000)


# GraphQL: see gql/categories.py
def list_category_comments(key: str, db: Session = Depends(get_db)):
    key = _category_key(db, key)
    rows = db.scalars(
        select(CategoryComment).where(CategoryComment.category == key).order_by(CategoryComment.id)
    )
    return [{"id": c.id, "by": c.author, "at": c.created_at.isoformat(), "text": c.text} for c in rows]


# GraphQL: see gql/categories.py
def add_category_comment(key: str, body: CategoryCommentIn, request: Request, db: Session = Depends(get_db)):
    key = _category_key(db, key)
    if not body.text.strip():
        raise HTTPException(400, "Write a comment first.")
    c = CategoryComment(category=key, author=request.state.user.name, text=body.text.strip())
    db.add(c)
    db.commit()
    return {"id": c.id, "by": c.author, "at": c.created_at.isoformat(), "text": c.text}


# GraphQL: see gql/categories.py
def category_activity(
    group: str | None = None,
    account_id: int | None = None,
    start: date | None = None,
    end: date | None = None,
    department_id: int | None = None,
    location_id: int | None = None,
    dimension: str | None = None,
    db: Session = Depends(get_db),
):
    """Every line booked to a category or anything filed under it, newest first. With a department or location (or
    `dimension` for a kind's root) instead: the Profit & Loss lines tagged with it or anything nested under it."""
    accts = db.scalars(select(Account)).all()
    scope = None
    if department_id is not None or location_id is not None or dimension is not None:
        scope = _dimension_scope(db, department_id, location_id, dimension)
        ids = {a.id for a in accts if a.type not in ("asset", "liability", "equity")}
    elif group is not None:
        if group not in CATEGORY_GROUPS:
            raise HTTPException(404, "Category not found")
        ids = {a.id for a in accts if group_of(a) == group}
    elif account_id is not None:
        if not any(a.id == account_id for a in accts):
            raise HTTPException(404, "Category not found")
        kids: dict[int, list[int]] = {}
        for a in accts:
            if a.parent_id:
                kids.setdefault(a.parent_id, []).append(a.id)
        ids, todo = set(), [account_id]
        while todo:
            n = todo.pop()
            if n not in ids:
                ids.add(n)
                todo.extend(kids.get(n, []))
    else:
        raise HTTPException(400, "Say which category.")
    by_id = {a.id: a for a in accts}
    q = (
        select(JournalLine, JournalEntry, Party.name)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .outerjoin(Party, Party.id == JournalLine.party_id)
        .where(JournalLine.account_id.in_(ids))
        .order_by(JournalEntry.date.desc(), JournalEntry.id.desc())
    )
    if scope is not None:
        q = _dimension_filter(q, *scope)
    if start:
        q = q.where(JournalEntry.date >= start)
    if end:
        q = q.where(JournalEntry.date <= end)
    found = db.execute(q).all()
    # The other side of each line: a bank line's category or account, or a two-line entry's other line.
    entry_ids = {e.id for _, e, _ in found}
    siblings: dict[int, list[JournalLine]] = {}
    if entry_ids:
        for jl in db.scalars(select(JournalLine).where(JournalLine.entry_id.in_(entry_ids))):
            siblings.setdefault(jl.entry_id, []).append(jl)
    bank_ids = {e.ref_id for _, e, _ in found if e.source == "bank" and e.ref_id}
    bank = {t.id: t for t in db.scalars(select(Transaction).where(Transaction.id.in_(bank_ids)))} if bank_ids else {}

    def counterpart(line: JournalLine, e: JournalEntry):
        if e.source == "bank" and e.ref_id in bank:
            t = bank[e.ref_id]
            other = t.source_account_id if line.account_id != t.source_account_id else t.category_account_id
            return other, None
        rest = [x for x in siblings.get(e.id, []) if x.id != line.id]
        if len(rest) == 1:
            return rest[0].account_id, rest[0].id
        return None, None

    lines, total = [], 0
    for line, e, pname in found:
        a = by_id[line.account_id]
        if scope is not None:
            # Kira lists a department's lines as spending (debits less credits) and a location's as their effect on
            # profit (credits less debits: -$123.45 for an expense), the same signs as their charts.
            amt = (line.debit_cents - line.credit_cents) * (1 if scope[0] == "department" else -1)
        else:
            amt = natural_sign(a.type) * (line.debit_cents - line.credit_cents)
        total += amt
        lines.append({
            "line_id": line.id,
            "entry_id": e.id,
            "date": e.date.isoformat(),
            "memo": e.memo,
            "description": line.description or "",
            "reference": e.reference or "",
            "kind": e.kind or "",
            "created_by": e.created_by or "",
            "party": pname,
            "party_id": line.party_id,
            "source": e.source,
            "transaction_id": e.ref_id if e.source == "bank" else None,
            "account_id": a.id,
            "account_name": a.name,
            "account_icon": a.icon or "",
            "account_type": a.type,
            "account_subtype": a.subtype,
            "amount": dollars(amt),
        })
        other_id, other_line = counterpart(line, e)
        lines[-1]["counter_account_id"] = other_id
        lines[-1]["counter_account_name"] = by_id[other_id].name if other_id in by_id else None
        lines[-1]["counter_line_id"] = other_line
        lines[-1]["department_id"] = line.department_id
        lines[-1]["location_id"] = line.location_id
    return {"lines": lines, "total": dollars(total)}


def _check_name(db: Session, name: str, own_id: int | None = None) -> str:
    name = name.strip()
    if not name:
        raise HTTPException(400, "Enter a category name.")
    if len(name) > 120:
        raise HTTPException(400, "Category names can be at most 120 characters.")
    clash = db.scalar(select(Account).where(func.lower(Account.name) == name.lower()))
    if clash and clash.id != own_id:
        raise HTTPException(400, f"There's already a category called {clash.name}.")
    return name


# GraphQL: see gql/categories.py
def list_accounts(db: Session = Depends(get_db)):
    accts = db.scalars(select(Account).order_by(Account.code)).all()
    bals = balances(db)
    line_counts = dict(
        db.execute(select(JournalLine.account_id, func.count(JournalLine.id)).group_by(JournalLine.account_id)).all()
    )
    # Bank and card categories fed by a connection, with how many lines came in.
    feed_counts = dict(
        db.execute(
            select(Transaction.source_account_id, func.count(Transaction.id)).group_by(Transaction.source_account_id)
        ).all()
    )
    return [
        _account_json(
            a,
            natural_sign(a.type) * bals.get(a.id, 0),
            int(line_counts.get(a.id, 0)),
            int(feed_counts.get(a.id, 0)),
        )
        for a in accts
    ]


# GraphQL: see gql/categories.py
def create_account(body: AccountCreate, db: Session = Depends(get_db)):
    name = _check_name(db, body.name)
    parent = None
    if body.parent_id is not None:
        parent = db.get(Account, body.parent_id)
        if not parent:
            raise HTTPException(404, "Parent category not found")
        _check_parent(db, parent.type, parent.id)
    detail = ""
    if parent:
        # A category under another takes its parent's subtype, detailed one included.
        detail = _detail_of(parent)
    elif body.detail:
        d = subtypes.BY_KEY.get(body.detail)
        if not d:
            raise HTTPException(400, "Choose one of the listed subtypes.")
        detail, body.type, body.subtype = d[0], d[3], d[4]
    a_type = parent.type if parent else (body.type or "")
    if a_type not in ACCOUNT_SUBTYPES:
        raise HTTPException(400, "Choose what type of category this is.")
    subtype = body.subtype or (parent.subtype if parent else ACCOUNT_SUBTYPES[a_type][0])
    allowed = set(ACCOUNT_SUBTYPES[a_type]) | ({parent.subtype} if parent else set())
    if subtype not in allowed:
        raise HTTPException(400, f"{subtype!r} isn't a subtype of {a_type} categories.")
    code = (
        _check_code(db, body.code)
        if body.code.strip()
        else _next_code(db, a_type, subtype, parent.code if parent else "")
    )
    a = Account(
        code=code,
        name=name,
        type=a_type,
        subtype=subtype,
        description=body.description.strip(),
        icon=body.icon.strip()[:40],
        parent_id=parent.id if parent else None,
        is_system=False,
        active=True,
        detail=detail or subtypes.default_detail(a_type, subtype, name),
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    return _account_json(a)


# GraphQL: see gql/categories.py
def update_account(account_id: int, body: AccountUpdate, db: Session = Depends(get_db)):
    a = db.get(Account, account_id)
    if not a:
        raise HTTPException(404, "Category not found")
    if body.name is not None:
        a.name = _check_name(db, body.name, a.id)
    if body.code is not None:
        a.code = _check_code(db, body.code, a.id)
    if body.description is not None:
        a.description = body.description.strip()
    if body.icon is not None:
        a.icon = body.icon.strip()[:40]
    if "parent_id" in body.model_fields_set:
        _check_parent(db, a.type, body.parent_id, a.id)
        a.parent_id = body.parent_id
    if body.active is not None and body.active != (a.active is not False):
        if body.active:
            parent = db.get(Account, a.parent_id) if a.parent_id else None
            if parent and parent.active is False:
                raise HTTPException(400, f"Activate {parent.name} first, since {a.name} sits under it.")
            a.active = True
        else:
            # Switching a category off switches off everything filed under it too.
            kids: dict[int, list[Account]] = {}
            for x in db.scalars(select(Account).where(Account.parent_id.is_not(None))):
                kids.setdefault(x.parent_id, []).append(x)
            branch, todo = [], [a]
            while todo:
                n = todo.pop()
                branch.append(n)
                todo.extend(kids.get(n.id, []))
            for n in branch:
                if n.subtype in ESSENTIAL_SUBTYPES:
                    raise HTTPException(400, f"{n.name} can't be deactivated because Kira's books rely on it.")
            ids = [n.id for n in branch]
            # Rules that book into them would keep choosing them, so they go.
            db.execute(delete(Rule).where(Rule.account_id.in_(ids)))
            for n in branch:
                n.active = False
    db.commit()
    db.refresh(a)
    return _account_json(a)


# GraphQL: see gql/categories.py
def accounts_monthly(months: int = Query(12, ge=1, le=24), db: Session = Depends(get_db)):
    """Each category's activity per month, ending with the books' latest month."""
    end_d = _today(db)
    start_d = add_months(end_d.replace(day=1), -(months - 1))
    keys = [add_months(start_d, i) for i in range(months)]
    idx = {(k.year, k.month): i for i, k in enumerate(keys)}
    types = dict(db.execute(select(Account.id, Account.type)).all())
    rows = db.execute(
        select(JournalLine.account_id, JournalEntry.date, JournalLine.debit_cents - JournalLine.credit_cents)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(JournalEntry.date >= start_d, JournalEntry.date <= month_end(end_d))
    ).all()
    values: dict[int, list[int]] = {}
    for account_id, day, net in rows:
        series = values.setdefault(account_id, [0] * months)
        series[idx[(day.year, day.month)]] += natural_sign(types[account_id]) * net
    return {
        "keys": [k.strftime("%Y-%m") for k in keys],
        "values": {str(k): [dollars(x) for x in v] for k, v in values.items()},
    }


@app.get("/api/category-trend")
def category_trend(
    group: str | None = None,
    account_id: int | None = None,
    end: str | None = None,
    months: int = Query(12, ge=2, le=132),
    department_id: int | None = None,
    location_id: int | None = None,
    dimension: str | None = None,
    db: Session = Depends(get_db),
):
    """Kira' category chart: twelve months ending with `end` (YYYY-MM, default the books' latest month) — the balance
    at each month-end for assets, liabilities and equity, the month's total for income and expenses — for a category
    and everything filed under it."""
    accts = db.scalars(select(Account)).all()
    scope = None
    if department_id is not None or location_id is not None or dimension is not None:
        # Kira' department / location chart: P&L lines tagged with it or anything under it. A department's figure
        # is what it spent (debits less credits); a location's is its profit (credits less debits), as Kira shows.
        scope = _dimension_scope(db, department_id, location_id, dimension)
        ids = {a.id for a in accts if a.type not in ("asset", "liability", "equity")}
    elif group is not None:
        if group not in CATEGORY_GROUPS:
            raise HTTPException(404, "Category not found")
        ids = {a.id for a in accts if group_of(a) == group}
    elif account_id is not None:
        if not any(a.id == account_id for a in accts):
            raise HTTPException(404, "Category not found")
        kids: dict[int, list[int]] = {}
        for a in accts:
            if a.parent_id:
                kids.setdefault(a.parent_id, []).append(a.id)
        ids, todo = set(), [account_id]
        while todo:
            n = todo.pop()
            if n not in ids:
                ids.add(n)
                todo.extend(kids.get(n, []))
    else:
        raise HTTPException(400, "Say which category.")
    if end:
        try:
            end_d = datetime.strptime(end, "%Y-%m").date()
        except ValueError:
            raise HTTPException(422, "Use YYYY-MM for the month.")
    else:
        end_d = _today(db)
    first = add_months(end_d.replace(day=1), -(months - 1))
    keys = [add_months(first, i) for i in range(months)]
    types = {a.id: a.type for a in accts}
    balance = all(types[i] in ("asset", "liability", "equity") for i in ids) if ids else False
    q = (
        select(JournalLine.account_id, JournalEntry.date, JournalLine.debit_cents - JournalLine.credit_cents)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(JournalLine.account_id.in_(ids), JournalEntry.date <= month_end(end_d))
    )
    if scope is not None:
        q = _dimension_filter(q, *scope)
        balance = False
    if not balance:
        q = q.where(JournalEntry.date >= first)
    opening = 0
    per = [0] * months
    idx = {(k.year, k.month): i for i, k in enumerate(keys)}
    for aid, day, net in db.execute(q).all() if ids else []:
        v = (net if scope[0] == "department" else -net) if scope is not None else natural_sign(types[aid]) * net
        i = idx.get((day.year, day.month))
        if i is None:
            opening += v  # before the first month: only balances carry it
        else:
            per[i] += v
    points, run = [], opening
    for k, v in zip(keys, per):
        run += v
        points.append({"month": k.strftime("%Y-%m"), "value": dollars(run if balance else v)})
    return {"kind": "balance" if balance else "activity", "points": points}


# Kira' department / location charts (LocationChartComponent, public chunk read 2026-11-26).
_LOCATION_FLOWS = (("income", "Income"), ("other_income", "Other Income"), ("cogs", "COGS"), ("expenses", "Expenses"), ("other_expenses", "Other Expenses"))


def _flow_of(a: Account) -> str | None:
    if a.type == "revenue":
        return "other_income" if a.subtype == "other" else "income"
    if a.type == "expense":
        return "cogs" if a.subtype == "cogs" else "other_expenses" if a.subtype == "other" else "expenses"
    return None


@app.get("/api/dimension-chart")
def dimension_chart(
    kind: str,
    id: str = "root",
    end: str | None = None,
    months: int = Query(13, ge=2, le=132),
    db: Session = Depends(get_db),
):
    """The chart on a department's or location's page, month by month up to `end` (YYYY-MM).

    Location (Kira' LocationChart): each month's change by kind — Income, Other Income, COGS, Expenses, Other
    Expenses — signed as their effect on profit, and the Total (profit), for the location and everything under it.

    Department (Kira' DepartmentChart): what each part spent (debits less credits) — one series per department
    directly under this one (each with everything under it), plus this department's own postings — so the page can
    stack them; Kira keeps the 15 biggest and puts the rest in "Other"."""
    if kind not in DIMENSION_KINDS:
        raise HTTPException(400, "Choose department or location.")
    if end:
        try:
            end_d = datetime.strptime(end, "%Y-%m").date()
        except ValueError:
            raise HTTPException(422, "Use YYYY-MM for the month.")
    else:
        end_d = _today(db)
    first = add_months(end_d.replace(day=1), -(months - 1))
    keys = [add_months(first, i) for i in range(months)]
    idx = {(k.year, k.month): i for i, k in enumerate(keys)}
    dims = db.scalars(select(Dimension).where(Dimension.kind == kind)).all()
    by_id = {d.id: d for d in dims}
    node = None
    if id != "root":
        try:
            node = by_id.get(int(id))
        except ValueError:
            node = None
        if node is None:
            raise HTTPException(404, "Not found")
    kids: dict[int | None, list[int]] = {}
    for d in dims:
        kids.setdefault(d.parent_id if d.parent_id in by_id else None, []).append(d.id)

    def subtree(root: int) -> set[int]:
        out, todo = set(), [root]
        while todo:
            n = todo.pop()
            if n not in out:
                out.add(n)
                todo.extend(kids.get(n, []))
        return out

    accts = {a.id: a for a in db.scalars(select(Account)).all() if a.type in ("revenue", "expense")}
    column = JournalLine.department_id if kind == "department" else JournalLine.location_id
    scope = subtree(node.id) if node else set(by_id)
    rows = db.execute(
        select(column, JournalLine.account_id, JournalEntry.date, JournalLine.debit_cents - JournalLine.credit_cents)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(column.in_(scope or [0]), JournalLine.account_id.in_(list(accts) or [0]),
               JournalEntry.date >= first, JournalEntry.date <= month_end(end_d))
    ).all()
    month_keys = [k.strftime("%Y-%m") for k in keys]
    if kind == "location":
        flows = {f: [0] * months for f, _ in _LOCATION_FLOWS}
        for _dim, aid, day, net in rows:
            i = idx.get((day.year, day.month))
            f = _flow_of(accts[aid])
            if i is not None and f:
                flows[f][i] += -net  # profit effect: income credits up, expense debits down
        total = [sum(flows[f][i] for f, _ in _LOCATION_FLOWS) for i in range(months)]
        # Each location directly under this one (with what's under it), for the page's "Did you know?" sentence.
        child_of = {}
        for c in kids.get(node.id if node else None, []):
            for d in subtree(c):
                child_of[d] = c
        per_child = {c: [0] * months for c in kids.get(node.id if node else None, [])}
        for dim, aid, day, net in rows:
            i = idx.get((day.year, day.month))
            c = child_of.get(dim)
            if i is not None and c is not None and _flow_of(accts[aid]):
                per_child[c][i] += -net
        return {
            "kind": "location",
            "months": month_keys,
            "children": [{"id": str(c), "name": by_id[c].name, "total": [dollars(v) for v in vals]} for c, vals in per_child.items()],
            "flows": [{"key": f, "label": label, "values": [dollars(v) for v in flows[f]]} for f, label in _LOCATION_FLOWS],
            "total": [dollars(v) for v in total],
        }
    # Departments: one series per child (with its subtree), plus the node's own postings.
    parts: list[tuple[str, str, set[int]]] = []
    for c in kids.get(node.id if node else None, []):
        parts.append((str(c), by_id[c].name, subtree(c)))
    if node is not None:
        parts.append((str(node.id), node.name, {node.id}))
    owner = {d: key for key, _, ids in parts for d in ids}
    vals = {key: [0] * months for key, _, _ in parts}
    for dim, aid, day, net in rows:
        i = idx.get((day.year, day.month))
        k = owner.get(dim)
        if i is not None and k is not None:
            vals[k][i] += net
    series = [{"id": key, "name": name, "values": [dollars(v) for v in vals[key]]} for key, name, _ in parts]
    series = [s for s in series if any(s["values"])]
    series.sort(key=lambda s: -sum(s["values"]) / max(len(s["values"]), 1))
    if len(series) > 15:
        rest = series[15:]
        series = series[:15] + [{"id": "Other", "name": "Other", "values": [round(sum(s["values"][i] for s in rest), 2) for i in range(months)]}]
    return {"kind": "department", "months": month_keys, "series": series}


# GraphQL: see gql/categories.py
def get_account_activity(
    account_id: int,
    start: date | None = None,
    end: date | None = None,
    party_id: int | None = None,
    db: Session = Depends(get_db),
):
    acct = db.get(Account, account_id)
    if not acct:
        raise HTTPException(404, "Account not found")
    return account_activity(db, account_id, start, end, party_id)


# ---------------------------------------------------------------- Period locks
def _check_month(m: str) -> str:
    try:
        valid = datetime.strptime(m, "%Y-%m").strftime("%Y-%m") == m
    except ValueError:
        valid = False
    if not valid:
        raise ValueError(f"{m!r} isn't a month like 2026-09")
    return m


class PeriodMonths(BaseModel):
    months: list[str]
    include_unfinished: bool = False

    @field_validator("months")
    @classmethod
    def _valid_months(cls, months: list[str]) -> list[str]:
        return [_check_month(m) for m in months]


class StatementFigures(BaseModel):
    closing: float | None = None
    opening: float | None = None
    deposits: float | None = None
    withdrawals: float | None = None


class StatementFile(BaseModel):
    filename: str = "statement.csv"
    csv_text: str = Field(default="", max_length=2_000_000)
    file_base64: str | None = Field(default=None, max_length=14_000_000)  # a PDF, PNG or JPEG

    def file_bytes(self) -> bytes | None:
        if not self.file_base64:
            return None
        try:
            return base64.b64decode(self.file_base64, validate=True)
        except ValueError:
            raise reconcile.ReconciliationRefused("That file isn't a readable PDF.")


class ReconciliationComment(BaseModel):
    text: str = Field(max_length=2000)


class FlagUpdate(BaseModel):
    dismissed: bool


def _month_param(month: str) -> str:
    try:
        return _check_month(month)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


class BooksLockBody(BaseModel):
    locked_through: date | None = None
    unlock_all: bool = False


@app.get("/api/books-lock")
def read_books_lock(request: Request, db: Session = Depends(get_db)):
    """Kira' Lock Period dialog: the business and the date its books are locked through."""
    from . import platform
    from .periods import books_lock
    slug = getattr(request.state, "legal_entity", "") or ""
    name = slug
    with platform.PlatformSessionLocal() as pdb:
        le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == slug)) if slug else None
        if le is not None:
            name = le.name
    lock = books_lock(db)
    from .models import PeriodLock
    if not lock.get("date"):
        # Locked from Checklist → Locked Periods month by month: the last locked month is the last lock date.
        last = db.scalars(select(PeriodLock).order_by(PeriodLock.month.desc())).first()
        if last is not None:
            y, m = (int(x) for x in last.month.split("-"))
            end = (date(y + 1, 1, 1) if m == 12 else date(y, m + 1, 1)).toordinal() - 1
            lock = {"date": date.fromordinal(end).isoformat(), "by": last.locked_by, "by_email": last.locked_by_email,
                    "at": last.locked_at.isoformat() if last.locked_at else None, "months_only": True}
    # "By" is whoever made the most recent lock — the Lock Period dialog or a month locked from the Checklist,
    # whichever came last (any admin of the books can do either).
    newest = db.scalars(select(PeriodLock).where(PeriodLock.locked_by != "").order_by(PeriodLock.locked_at.desc())).first()
    if newest is not None and newest.locked_at is not None:
        at = lock.get("at")
        try:
            older = not at or datetime.fromisoformat(str(at).replace("Z", "+00:00")).replace(tzinfo=None) < newest.locked_at
        except ValueError:
            older = True
        if older or not lock.get("by"):
            lock = {**lock, "by": newest.locked_by, "by_email": newest.locked_by_email, "at": newest.locked_at.isoformat()}
    user = getattr(request.state, "user", None)
    # Kira: approvers (ApprovalQueue: Update) lock and unlock; in Kira that's the books' admins.
    return {"business": name, "locked_through": lock.get("date"), "locked_by": lock.get("by") or None,
            "locked_by_email": lock.get("by_email") or None, "locked_at": lock.get("at"), "can_manage": bool(user and user.role == "admin")}


@app.put("/api/books-lock")
async def save_books_lock(body: BooksLockBody, request: Request, db: Session = Depends(get_db)):
    """Lock everything on or before a date (it cascades), or Unlock All Periods (the date and any locked months).
    Approvers apply it (an unlock approves the pending proposals it reopens); anyone else proposes it."""
    from .models import PeriodLock
    from .periods import books_locked_through, set_books_locked_through
    from . import closed_period
    if not closed_period.is_approver(request):
        closed_period.propose_lock_date(db, request, {"unlock_all": body.unlock_all,
                                                      "locked_through": body.locked_through.isoformat() if body.locked_through else None})
        return {**read_books_lock(request, db), "proposed": True}
    before = books_locked_through(db)
    if body.unlock_all:
        set_books_locked_through(db, None)
        for lock in db.scalars(select(PeriodLock)).all():
            db.delete(lock)
    else:
        from .periods import actor_name
        who, email = actor_name(request)
        set_books_locked_through(db, body.locked_through, who, email)
    db.commit()
    after = None if body.unlock_all else body.locked_through
    approved = 0
    if before and (after is None or after < before):
        approved = await closed_period.approve_reopened(request, db, after)
    return {**read_books_lock(request, db), "approved": approved}


# GraphQL: see gql/books.py
def get_periods(db: Session = Depends(get_db)):
    return list_periods(db)


# GraphQL: see gql/books.py
def lock_periods(body: PeriodMonths, request: Request = None, db: Session = Depends(get_db)):
    from .periods import actor_name
    who, email = actor_name(request) if request is not None else ("", "")
    lock_months(db, body.months, body.include_unfinished, by=who, by_email=email)
    db.commit()
    return list_periods(db)


# GraphQL: see gql/books.py
def reopen_periods(body: PeriodMonths, db: Session = Depends(get_db)):
    reopen_months(db, body.months)
    db.commit()
    return list_periods(db)


# ---------------------------------------------------------------- Reconciliations
# GraphQL: see gql/statements.py
def get_reconciliations(db: Session = Depends(get_db)):
    months = [p["key"] for p in list_periods(db) if p["start"] <= date.today().isoformat() or p["closed"]]
    return {
        "accounts": [{"id": a.id, "code": a.code, "name": a.name, "subtype": a.subtype} for a in reconcile.accounts(db)],
        "rows": reconcile.status_rows(db, months),
    }


# ---------------------------------------------------------------- Vault
class VaultUpload(BaseModel):
    filename: str = Field(max_length=300)
    file_base64: str = Field(max_length=14_000_000)


class VaultAssignment(BaseModel):
    account_id: int


# GraphQL: see gql/statements.py
def get_vault(db: Session = Depends(get_db)):
    return vault.list_documents(db)


# GraphQL: see gql/statements.py
def upload_to_vault(body: VaultUpload, request: Request, db: Session = Depends(get_db)):
    try:
        data = base64.b64decode(body.file_base64, validate=True)
    except ValueError:
        raise reconcile.ReconciliationRefused("That file couldn't be read.")
    doc = vault.upload(db, body.filename, data, request.state.user.name)
    db.commit()
    return vault.serialize(db, doc)


# GraphQL: see gql/statements.py
def assign_vault_account(document_id: int, body: VaultAssignment, request: Request, db: Session = Depends(get_db)):
    doc = vault.assign_account(db, document_id, body.account_id, request.state.user.name)
    db.commit()
    return vault.serialize(db, doc)


_IMAGE_TYPES = {b"\x89PNG": "image/png", b"\xff\xd8\xff": "image/jpeg", b"GIF8": "image/gif", b"RIFF": "image/webp"}


def _image_type(data: bytes) -> str | None:
    for magic, kind in _IMAGE_TYPES.items():
        if data.startswith(magic):
            return kind
    return None


def document_page_count(doc: Document) -> int:
    """Pages a stored document shows: a PDF's page count, 1 for an image, 0 for anything else."""
    data = doc.content or b""
    if data.startswith(b"%PDF"):
        try:
            import fitz  # PyMuPDF
            with fitz.open(stream=data, filetype="pdf") as pdf:
                return pdf.page_count
        except Exception:
            return 0
    return 1 if _image_type(data) else 0


@app.get("/api/vault/{document_id}/page/{page}")
def vault_page_image(document_id: int, page: int, db: Session = Depends(get_db)):
    """One page of a stored document as a PNG (images are returned as they are)."""
    doc = db.get(Document, document_id)
    if not doc:
        raise HTTPException(404, "Document not found")
    data = doc.content or b""
    kind = _image_type(data)
    if kind:
        if page != 1:
            raise HTTPException(404, "No such page")
        return Response(data, media_type=kind, headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"})
    if not data.startswith(b"%PDF"):
        raise HTTPException(415, "This document can't be shown as pages")
    import fitz  # PyMuPDF
    with fitz.open(stream=data, filetype="pdf") as pdf:
        if not 1 <= page <= pdf.page_count:
            raise HTTPException(404, "No such page")
        png = pdf[page - 1].get_pixmap(dpi=144).tobytes("png")
    return Response(png, media_type="image/png", headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"})


@app.get("/api/vault/{document_id}/file")
def download_vault_file(document_id: int, db: Session = Depends(get_db)):
    doc = db.get(Document, document_id)
    if not doc:
        raise HTTPException(404, "Document not found")
    return Response(
        doc.content,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="{vault.safe_download_name(doc.filename)}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


# GraphQL: see gql/statements.py
def delete_vault_file(document_id: int, db: Session = Depends(get_db)):
    doc = db.get(Document, document_id)
    if not doc:
        raise HTTPException(404, "Document not found")
    for bill in db.scalars(select(Bill).where(Bill.document_id == document_id)).all():
        bill.document_id = None
    db.delete(doc)
    db.commit()
    return {"deleted": document_id}


# GraphQL: see gql/statements.py
def add_statement_for_its_month(account_id: int, body: StatementFile, request: Request, db: Session = Depends(get_db)):
    """A statement dropped on an account, reconciled against the month it covers."""
    months = reconcile.add_statement(
        db, account_id, None, body.filename, body.csv_text, request.state.user.name, body.file_bytes()
    )
    db.commit()
    return {**reconcile.detail(db, account_id, months[-1]), "months": months}


@app.get("/api/reconciliations/{account_id}/{month}/statement/page/{index}.png")
def reconciliation_statement_page(account_id: int, month: str, index: int, db: Session = Depends(get_db)):
    image = reconcile.statement_page(db, account_id, _month_param(month), index)
    if image is None:
        raise HTTPException(404, "No such statement page")
    return Response(image, media_type="image/png", headers={"Cache-Control": "private, no-cache"})


@app.get("/api/reconciliations/{account_id}/{month}/report.pdf")
def reconciliation_report(account_id: int, month: str, db: Session = Depends(get_db)):
    content, filename = reconcile.report_pdf(db, account_id, _month_param(month))
    return Response(
        content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# GraphQL: see gql/statements.py
def comment_on_reconciliation(
    account_id: int, month: str, body: ReconciliationComment, request: Request, db: Session = Depends(get_db)
):
    normalized = _month_param(month)
    reconcile.add_comment(db, account_id, normalized, request.state.user.name, body.text)
    db.commit()
    return reconcile.detail(db, account_id, normalized)


# GraphQL: see gql/statements.py
def update_reconciliation_flag(account_id: int, month: str, index: int, body: FlagUpdate, db: Session = Depends(get_db)):
    normalized = _month_param(month)
    reconcile.set_flag_dismissed(db, account_id, normalized, index, body.dismissed)
    db.commit()
    return reconcile.detail(db, account_id, normalized)


# GraphQL: see gql/statements.py
def get_reconciliation(account_id: int, month: str, db: Session = Depends(get_db)):
    return reconcile.detail(db, account_id, _month_param(month))


# GraphQL: see gql/statements.py
def add_reconciliation_statement(
    account_id: int, month: str, body: StatementFile, request: Request, db: Session = Depends(get_db)
):
    normalized = _month_param(month)
    reconcile.add_statement(
        db, account_id, normalized, body.filename, body.csv_text, request.state.user.name, body.file_bytes()
    )
    db.commit()
    return reconcile.detail(db, account_id, normalized)


# GraphQL: see gql/statements.py
def save_reconciliation(
    account_id: int, month: str, body: StatementFigures, request: Request, db: Session = Depends(get_db)
):
    normalized = _month_param(month)
    reconcile.save_figures(db, account_id, normalized, body.model_dump(), request.state.user.name)
    db.commit()
    return reconcile.detail(db, account_id, normalized)


# GraphQL: see gql/statements.py
def finalize_reconciliation(account_id: int, month: str, request: Request, db: Session = Depends(get_db)):
    normalized = _month_param(month)
    reconcile.finalize(db, account_id, normalized, request.state.user.name)
    db.commit()
    return reconcile.detail(db, account_id, normalized)


# GraphQL: see gql/statements.py
def discard_reconciliation(account_id: int, month: str, db: Session = Depends(get_db)):
    normalized = _month_param(month)
    reconcile.discard(db, account_id, normalized)
    db.commit()
    return reconcile.detail(db, account_id, normalized)


# GraphQL: see gql/books.py
def ledger_summary(start: date, end: date, db: Session = Depends(get_db)):
    """Opening, activity and ending balance per account, from journal lines."""
    prior = balances(db, None, start - timedelta(days=1))
    period = balances(db, start, end)
    out = []
    for a in db.scalars(select(Account).order_by(Account.code)):
        sign = natural_sign(a.type)
        opening = sign * prior.get(a.id, 0)
        activity = sign * period.get(a.id, 0)
        out.append({
            "account_id": a.id,
            "opening": dollars(opening),
            "activity": dollars(activity),
            "ending": dollars(opening + activity),
        })
    return out


# ---------------------------------------------------------------- Transactions & AGL Categorization
# GraphQL: see gql/books.py
def list_transactions(
    status: str | None = None,
    account_id: int | None = None,
    source_account_id: int | None = None,
    party_id: int | None = None,
    q: str | None = None,
    start: date | None = None,
    end: date | None = None,
    limit: int = Query(150, le=500),
    offset: int = 0,
    db: Session = Depends(get_db),
):
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    stmt = select(Transaction).order_by(Transaction.date.desc(), Transaction.id.desc())
    if status and status != "all":
        stmt = stmt.where(Transaction.status == status)
    if account_id:
        stmt = stmt.where(Transaction.category_account_id == account_id)
    if source_account_id:
        stmt = stmt.where(Transaction.source_account_id == source_account_id)
    if party_id:
        stmt = stmt.where(Transaction.party_id == party_id)
    if start:
        stmt = stmt.where(Transaction.date >= start)
    if end:
        stmt = stmt.where(Transaction.date <= end)
    if q:
        pat = f"%{q.strip()}%"
        stmt = stmt.where(or_(Transaction.raw_description.ilike(pat), Transaction.description.ilike(pat), Transaction.memo.ilike(pat)))

    total_filtered = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.offset(offset).limit(limit)).all()

    counts_raw = dict(
        db.execute(select(Transaction.status, func.count(Transaction.id)).group_by(Transaction.status)).all()
    )
    return {
        "items": [_serialize_txn(t, accts, parties) for t in rows],
        "total": total_filtered,
        "counts": {
            "needs_review": int(counts_raw.get("needs_review", 0)),
            "categorized": int(counts_raw.get("categorized", 0)),
            "confirmed": int(counts_raw.get("confirmed", 0)),
            "all": sum(int(v) for v in counts_raw.values()),
        },
    }


# GraphQL: see gql/books.py
def get_transaction_detail(txn_id: int, db: Session = Depends(get_db)):
    t = db.get(Transaction, txn_id)
    if not t:
        raise HTTPException(404, "Transaction not found")
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    data = _serialize_txn(t, accts, parties)
    data["locked"] = is_locked(db, t.date)

    # Include double-entry journal lines for transparency
    je_data = None
    if t.journal_entry_id:
        je = db.scalar(
            select(JournalEntry).options(selectinload(JournalEntry.lines)).where(JournalEntry.id == t.journal_entry_id)
        )
        if je:
            je_data = {
                "id": je.id,
                "date": je.date.isoformat(),
                "memo": je.memo,
                "source": je.source,
                "lines": [
                    {
                        "account_id": l.account_id,
                        "account_code": accts[l.account_id].code if l.account_id in accts else "",
                        "account_name": accts[l.account_id].name if l.account_id in accts else "",
                        "debit": dollars(l.debit_cents),
                        "credit": dollars(l.credit_cents),
                    }
                    for l in je.lines
                ],
            }
    data["journal_entry"] = je_data
    events = json.loads(t.activity or "[]")
    data["history"] = [e for e in events if e["kind"] != "comment"]
    data["comments"] = [e for e in events if e["kind"] == "comment"]
    data["similar"] = _similar_transactions(db, t, accts)
    data["party_chart"] = _party_chart(db, t, accts)

    # Include vector nearest neighbors from the AGL index
    categorizer.ensure_index(db)
    sign = 1 if t.amount_cents > 0 else -1
    nn = INDEX.query(t.raw_description, sign, k=5)
    data["vector_neighbors"] = [
        {
            "similarity": round(sim, 3),
            "account_id": aid,
            "account_name": accts[aid].name if aid in accts else "?",
            "account_code": accts[aid].code if aid in accts else "?",
        }
        for sim, aid in nn
    ]
    return data


def _similar_transactions(db: Session, t: Transaction, accts: dict[int, Account]) -> list[dict]:
    if not t.party_id:
        return []
    rows = db.scalars(
        select(Transaction)
        .where(Transaction.party_id == t.party_id, Transaction.id != t.id)
        .order_by(Transaction.date.desc(), Transaction.id.desc())
        .limit(12)
    )
    return [
        {
            "id": r.id,
            "date": r.date.isoformat(),
            "description": r.description or r.raw_description,
            "category": accts[r.category_account_id].name if r.category_account_id in accts else "Uncategorized",
            "amount": dollars(r.amount_cents),
        }
        for r in rows
    ]


def _party_chart(db: Session, t: Transaction, accts: dict[int, Account]) -> dict | None:
    """What this party's transactions came to each month, over the past year."""
    if not t.party_id:
        return None
    end = _today(db).replace(day=1)
    months = [add_months(end, i - 11) for i in range(12)]
    totals = {m.strftime("%Y-%m"): 0 for m in months}
    rows = db.execute(
        select(Transaction.date, Transaction.amount_cents).where(
            Transaction.party_id == t.party_id, Transaction.date >= months[0]
        )
    )
    for when, cents in rows:
        key = when.strftime("%Y-%m")
        if key in totals:
            totals[key] += abs(cents)
    category = accts.get(t.category_account_id)
    return {
        "category": category.name if category else "Uncategorized",
        "months": [{"key": k, "total": dollars(v)} for k, v in totals.items()],
    }


def _log_transaction(t: Transaction, kind: str, by: str, text_value: str = "") -> None:
    events = json.loads(t.activity or "[]")
    events.append({"kind": kind, "by": by, "at": utcnow().isoformat(), "text": text_value})
    t.activity = json.dumps(events)


class TransactionUpdate(BaseModel):
    category_account_id: int | None = None
    description: str | None = None
    memo: str | None = None
    confirm: bool = True
    party_id: int | None = None
    party_name: str | None = Field(default=None, max_length=160)
    reference: str | None = Field(default=None, max_length=120)
    date: DateType | None = None
    amount: float | None = None
    source_account_id: int | None = None
    raw_description: str | None = Field(default=None, max_length=300)
    # Sent as null to clear; left out to keep.
    department_id: int | None = None
    location_id: int | None = None
    # Filing a transaction to the account it came from puts that account on both sides. It is
    # refused unless whoever asked has been shown that and chose to go on.
    allow_same_account: bool = False


class TransactionBulkItem(TransactionUpdate):
    # One or the other: a bank transaction by its id, or one line of an entry made by hand.
    id: int | None = None
    line_id: int | None = None


# What a line of an entry made by hand can take in a bulk change, and the two flags that only
# mean something for a bank transaction.
LINE_FIELDS = {"category_account_id", "party_name", "department_id", "location_id"}
LINE_IGNORED = {"id", "line_id", "confirm", "allow_same_account"}


class TransactionBulkUpdate(BaseModel):
    updates: list[TransactionBulkItem] = Field(min_length=1)


BULK_LIMIT = 200


class TransactionComment(BaseModel):
    text: str = Field(max_length=2000)
    # Someone on the team to ask; their name is kept with the comment.
    assignee_id: int | None = None


class MatchRequest(BaseModel):
    other_id: int


class TransactionSplitLineInput(BaseModel):
    category_account_id: int
    amount: float | None = None
    amount_cents: int | None = None
    description: str = Field(default="", max_length=300)
    party_id: int | None = None
    party_name: str | None = Field(default=None, max_length=160)
    department_id: int | None = None
    location_id: int | None = None


class TransactionSplitRequest(BaseModel):
    splits: list[TransactionSplitLineInput]
    allow_same_account: bool = False


# GraphQL: see gql/books.py
def split_transaction(txn_id: int, body: TransactionSplitRequest, request: Request, db: Session = Depends(get_db)):
    t = db.get(Transaction, txn_id)
    if not t:
        raise HTTPException(404, "Transaction not found")
    if is_locked(db, t.date):
        raise HTTPException(409, f"{t.date:%B %Y} is locked. Reopen it from the Checklist to change it.")
    if len(body.splits) < 2:
        raise HTTPException(400, "Split a transaction into at least 2 lines.")

    expected = abs(t.amount_cents)
    normalized: list[dict[str, Any]] = []
    same = False
    kind = "vendor" if t.amount_cents < 0 else "customer"
    for sp in body.splits:
        cents = sp.amount_cents if sp.amount_cents is not None else int(round((sp.amount or 0) * 100))
        if cents <= 0:
            raise HTTPException(400, "Each split line must have a positive amount.")
        cat = db.get(Account, sp.category_account_id)
        if not cat:
            raise HTTPException(404, "Category not found")
        if cat.active is False:
            raise HTTPException(400, f"{cat.name} is deactivated. Activate it in Categories to book to it.")
        if cat.id == t.source_account_id:
            if not body.allow_same_account:
                raise HTTPException(400, f"A transaction from {cat.name} can't also be filed to {cat.name}.")
            same = True
        pid = sp.party_id
        if sp.party_name and sp.party_name.strip():
            pid = categorizer.get_or_create_party(db, sp.party_name.strip(), kind).id
        elif pid is not None and not db.get(Party, pid):
            raise HTTPException(404, "Party not found")
        had = {t.department_id, t.location_id} | {x.get(f) for x in json.loads(t.splits or "[]") for f in ("department_id", "location_id")}
        if sp.department_id is not None:
            _taggable(db, sp.department_id, "department", had)
        if sp.location_id is not None:
            _taggable(db, sp.location_id, "location", had)
        normalized.append({
            "category_account_id": cat.id,
            "amount_cents": cents,
            "description": sp.description.strip(),
            "party_id": pid,
            "department_id": sp.department_id,
            "location_id": sp.location_id,
        })

    if sum(item["amount_cents"] for item in normalized) != expected:
        raise HTTPException(400, f"Split amounts must add up to RM {dollars(expected):,.2f}.")

    set_same_account(t, same)
    t.splits = json.dumps(normalized)
    t.category_account_id = normalized[0]["category_account_id"]
    t.status = "confirmed"
    t.confidence = 1.0
    t.ai_source = "manual"
    t.ai_reason = f"Split across {len(normalized)} categories"
    flags = [f for f in t.flags.split(",") if f and f != "duplicate"]
    if "split" not in flags:
        flags.append("split")
    t.flags = ",".join(flags)
    _log_transaction(t, "edited", request.state.user.name, f"split into {len(normalized)} lines")
    post_transaction(db, t)
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    return {"transaction": _serialize_txn(t, accts, parties)}


# GraphQL: see gql/books.py
def update_transaction(txn_id: int, body: TransactionUpdate, request: Request, db: Session = Depends(get_db)):
    t, propagated = _change_transaction(db, txn_id, body, request.state.user.name)
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    return {
        "transaction": _serialize_txn(t, accts, parties),
        "propagated_count": propagated,
    }


# GraphQL: see gql/books.py
def update_transactions(body: TransactionBulkUpdate, request: Request, db: Session = Depends(get_db)):
    """Many transactions changed in one go: all of them, or none if one can't take its change.
    Bank transactions and lines of entries made by hand travel together. What the corrections
    teach is learned once and applied once at the end, not after each."""
    if len(body.updates) > BULK_LIMIT:
        raise HTTPException(400, f"You can edit up to {BULK_LIMIT} transactions at a time.")
    learned: set = set()
    confirmed: dict[int | None, Transaction] = {}
    for item in body.updates:
        if (item.id is None) == (item.line_id is None):
            raise HTTPException(400, "Each change names a transaction or a line of an entry made by hand, not both.")
        if item.line_id is not None:
            sent = item.model_fields_set - LINE_IGNORED
            if sent - LINE_FIELDS:
                raise HTTPException(400, "A line entered by hand takes a category, party, department or location.")
            change = {("account_id" if f == "category_account_id" else f): getattr(item, f) for f in sent}
            _change_journal_line(db, item.line_id, JournalLineUpdate(**change))
            continue
        t, _ = _change_transaction(db, item.id, item, request.state.user.name, learned=learned)
        if t.status == "confirmed" and t.party_id:
            confirmed.setdefault(t.party_id, t)
    propagated = sum(categorizer.propagate_correction(db, t) for t in confirmed.values())
    db.commit()
    return {"updated": len(body.updates), "propagated_count": propagated}


def _change_transaction(db: Session, txn_id: int, body: TransactionUpdate, who: str, learned: set | None = None) -> tuple[Transaction, int]:
    """One transaction's change, not yet committed. With `learned` (a bulk change) the rules it
    teaches are shared and nothing is propagated here; the caller does that once."""
    t = db.get(Transaction, txn_id)
    if not t:
        raise HTTPException(404, "Transaction not found")
    prev_cat = t.category_account_id
    changed: list[str] = []

    def change(label: str, attribute: str, value) -> None:
        if value != getattr(t, attribute):
            setattr(t, attribute, value)
            changed.append(label)

    if body.description is not None:
        change("description", "description", body.description.strip())
    if body.memo is not None:
        change("memo", "memo", body.memo.strip())
    if body.reference is not None:
        change("reference number", "reference", body.reference.strip())
    if body.raw_description is not None:
        if not body.raw_description.strip():
            raise HTTPException(400, "The line description can't be empty.")
        change("line description", "raw_description", body.raw_description.strip())
    if body.date is not None:
        change("date", "date", body.date)
    if body.amount is not None:
        cents = int(round(body.amount * 100))
        if cents == 0:
            raise HTTPException(400, "Amount must be non-zero")
        change("amount", "amount_cents", cents)
    if body.source_account_id is not None:
        source = db.get(Account, body.source_account_id)
        if not source or source.subtype not in reconcile.SUBTYPES:
            raise HTTPException(400, "Choose a bank or card account.")
        change("account", "source_account_id", source.id)
    party = None
    if body.party_name and body.party_name.strip():
        party = categorizer.get_or_create_party(db, body.party_name.strip(), "vendor" if t.amount_cents < 0 else "customer")
    elif body.party_id is not None:
        party = db.get(Party, body.party_id)
        if not party:
            raise HTTPException(404, "Party not found")
    if party:
        change("party", "party_id", party.id)
        t.description = party.name
    elif ("party_id" in body.model_fields_set and body.party_id is None) or (
        "party_name" in body.model_fields_set and not (body.party_name or "").strip()
    ):
        change("party", "party_id", None)
        t.description = categorizer.party_name(t.raw_description)[0] or t.raw_description

    if body.category_account_id is not None and (body.category_account_id != prev_cat or (t.splits and t.splits != "[]")):
        category = db.get(Account, body.category_account_id)
        if not category:
            raise HTTPException(404, "Category not found")
        if category.active is False:
            raise HTTPException(400, f"{category.name} is deactivated. Activate it in Categories to book to it.")
        if category.id == t.source_account_id and not body.allow_same_account:
            raise HTTPException(400, f"A transaction from {category.name} can't also be filed to {category.name}.")
        if t.splits and t.splits != "[]":
            t.splits = "[]"
            t.flags = ",".join(f for f in t.flags.split(",") if f and f != "split")
        changed.append("category")
    elif "amount" in changed and t.splits and t.splits != "[]":
        raise HTTPException(400, "This transaction is split; update the split amounts or pick a single category.")
    for field, kind in (("department_id", "department"), ("location_id", "location")):
        if field in body.model_fields_set:
            value = getattr(body, field)
            if value is not None:
                _taggable(db, value, kind, {getattr(t, field)})
            change(kind, field, value)
    if changed:
        _log_transaction(t, "edited", who, ", ".join(changed))

    propagated = 0
    target_cat = body.category_account_id if body.category_account_id is not None else t.category_account_id
    same = bool(target_cat) and target_cat == t.source_account_id
    if body.category_account_id is not None or "account" in changed:
        set_same_account(t, same and (body.allow_same_account or same_account_ok(t)))
    if same and same_account_ok(t) and body.category_account_id is not None:
        # Chosen knowingly, and nothing to learn from: no rule should send others the same way.
        t.category_account_id = target_cat
        t.status, t.confidence = "confirmed", 1.0
        t.ai_source, t.ai_reason = "manual", "Categorized by you"
        post_transaction(db, t)
    elif body.confirm and target_cat:
        if learned is None:
            propagated = categorizer.learn_from_correction(db, t, target_cat, prev_cat)
        else:
            categorizer.confirm_category(db, t, target_cat, prev_cat, learned)
    elif body.category_account_id is not None or changed:
        if body.category_account_id is not None:
            t.category_account_id = body.category_account_id
        post_transaction(db, t)
    return t, propagated


# GraphQL: see gql/books.py
def delete_transaction(txn_id: int, db: Session = Depends(get_db)):
    t = db.get(Transaction, txn_id)
    if not t:
        raise HTTPException(404, "Transaction not found")
    entry_id = t.journal_entry_id
    t.journal_entry_id = None
    db.flush()
    delete_entry(db, entry_id)
    # Its attached documents stay in the Vault, no longer attached to anything.
    db.execute(update(Document).where(Document.transaction_id == t.id).values(transaction_id=None))
    db.delete(t)
    db.commit()
    return {"deleted": txn_id}


# GraphQL: see gql/books.py
def match_transactions(txn_id: int, body: MatchRequest, request: Request, db: Session = Depends(get_db)):
    """Two records of the same money movement become one: this transaction stays, the other goes."""
    keep = db.get(Transaction, txn_id)
    other = db.get(Transaction, body.other_id)
    if not keep or not other:
        raise HTTPException(404, "Transaction not found")
    if keep.id == other.id:
        raise HTTPException(400, "Pick two different transactions to match.")
    if abs(keep.amount_cents) != abs(other.amount_cents):
        raise HTTPException(400, "Only transactions with the same amount can be matched.")
    if feed_accounts(keep) & feed_accounts(other):
        raise HTTPException(400, "Transactions with the same source account can't be matched to one another.")
    note = f"Matched with {other.description or other.raw_description} on {other.date.isoformat()}; the duplicate was removed."
    _log_transaction(keep, "matched", request.state.user.name, note)
    # The duplicate leaves the books, but a copy stays with the kept one so Unmatch can restore it. The kept
    # one takes what it lacks, the more authoritative category and the earlier date (see matching.py).
    matching.merge(db, keep, other)
    db.commit()
    return {"kept": keep.id, "removed": body.other_id}


# GraphQL: see gql/books.py
def unmatch_transaction(txn_id: int, request: Request, db: Session = Depends(get_db)):
    """Brings back what was matched into this transaction, each booked on its own again."""
    keep = db.get(Transaction, txn_id)
    if not keep:
        raise HTTPException(404, "Transaction not found")
    copies = json.loads(keep.matched or "[]")
    if not copies:
        raise HTTPException(400, "This transaction isn't matched with anything.")
    restored = []
    refill = False
    for copy in copies:
        copy = dict(copy)
        for field, value in (copy.pop("_filled", None) or {}).items():
            setattr(keep, field, matching.restore_value(field, value))
            refill = True
        copy["date"] = DateType.fromisoformat(copy["date"])
        t = Transaction(**{k: v for k, v in copy.items() if k in Transaction.__table__.columns.keys()})
        db.add(t)
        db.flush()
        _log_transaction(t, "unmatched", request.state.user.name, f"Separated again from transaction #{keep.id}")
        post_transaction(db, t)
        restored.append(t.id)
    keep.matched = "[]"
    if refill:
        post_transaction(db, keep)
    _log_transaction(keep, "unmatched", request.state.user.name, "Unmatched; the transactions are booked on their own again.")
    db.commit()
    return {"restored": restored}


# GraphQL: see gql/books.py
def duplicate_transaction(txn_id: int, request: Request, db: Session = Depends(get_db)):
    t = db.get(Transaction, txn_id)
    if not t:
        raise HTTPException(404, "Transaction not found")
    copy = Transaction(
        date=t.date,
        raw_description=t.raw_description,
        description=t.description,
        memo=t.memo,
        reference=t.reference,
        amount_cents=t.amount_cents,
        source_account_id=t.source_account_id,
        party_id=t.party_id,
        category_account_id=t.category_account_id,
        department_id=t.department_id,
        location_id=t.location_id,
        status="needs_review",
        confidence=t.confidence,
        ai_source="manual",
        ai_reason="Copied from another transaction",
    )
    db.add(copy)
    db.flush()
    _log_transaction(copy, "created", request.state.user.name, f"Copied from transaction #{t.id}")
    post_transaction(db, copy)
    db.commit()
    return {"id": copy.id}


# GraphQL: see gql/books.py
def reverse_transaction(txn_id: int, request: Request, db: Session = Depends(get_db)):
    """Creates a reversing transaction with opposite sign dated today so the two entries offset."""
    t = db.get(Transaction, txn_id)
    if not t:
        raise HTTPException(404, "Transaction not found")
    label = t.memo or t.description or t.raw_description or f"transaction #{t.id}"
    rev = Transaction(
        date=_today(db),
        raw_description=f"Reversal of {t.raw_description or label}"[:300],
        description=f"Reversal of {t.description or label}"[:300],
        memo=f"Reversal of {label}"[:300],
        reference=t.reference,
        amount_cents=-int(t.amount_cents),
        source_account_id=t.source_account_id,
        party_id=t.party_id,
        category_account_id=t.category_account_id,
        department_id=t.department_id,
        location_id=t.location_id,
        status="needs_review",
        confidence=1.0,
        ai_source="manual",
        ai_reason=f"Reversal of transaction #{t.id}",
    )
    db.add(rev)
    db.flush()
    _log_transaction(rev, "created", request.state.user.name, f"Reversal of transaction #{t.id}")
    post_transaction(db, rev)
    db.commit()
    return {"id": rev.id}


# GraphQL: see gql/books.py
def comment_on_transaction(txn_id: int, body: TransactionComment, request: Request, db: Session = Depends(get_db)):
    t = db.get(Transaction, txn_id)
    if not t:
        raise HTTPException(404, "Transaction not found")
    if not body.text.strip():
        raise HTTPException(400, "Write a comment first.")
    events = json.loads(t.activity or "[]")
    event = {"kind": "comment", "by": request.state.user.name, "at": utcnow().isoformat(), "text": body.text.strip()}
    if body.assignee_id is not None:
        person = db.get(User, body.assignee_id)
        if not person:
            raise HTTPException(404, "That teammate wasn't found.")
        event["assignee"] = person.name
    events.append(event)
    # Comments don't touch the books, so this goes around the locked-month guard on purpose.
    db.execute(update(Transaction).where(Transaction.id == t.id).values(activity=json.dumps(events)))
    db.commit()
    return {"ok": True}


class BatchConfirmRequest(BaseModel):
    transaction_ids: list[int] | None = None


# GraphQL: see gql/books.py
def confirm_batch(body: BatchConfirmRequest, db: Session = Depends(get_db)):
    if body.transaction_ids:
        txns = db.scalars(select(Transaction).where(Transaction.id.in_(body.transaction_ids))).all()
    else:
        txns = db.scalars(select(Transaction).where(Transaction.status == "categorized")).all()
    locked = locked_months(db)
    count = 0
    skipped_locked = 0
    for t in txns:
        if month_key(t.date) in locked:
            skipped_locked += 1
        elif t.category_account_id:
            t.status = "confirmed"
            t.flags = ",".join(f for f in t.flags.split(",") if f and f != "duplicate")
            count += 1
    db.commit()
    return {"confirmed": count, "skipped_locked": skipped_locked}


class TransactionCreate(BaseModel):
    date: DateType | None = None
    raw_description: str
    amount: float
    source_account_code: str = "1000"
    memo: str = ""
    category_account_id: int | None = None
    party_id: int | None = None
    party_name: str | None = Field(default=None, max_length=160)
    department_id: int | None = None
    location_id: int | None = None
    reference: str = Field(default="", max_length=120)
    allow_same_account: bool = False


# GraphQL: see gql/books.py
def create_transaction(body: TransactionCreate, db: Session = Depends(get_db), created_by: str | None = None):
    raw = body.raw_description.strip()
    if not raw:
        raise HTTPException(400, "Description is required")
    when = body.date or _today(db)
    if is_locked(db, when):
        raise HTTPException(409, f"{when:%B %Y} is locked. Reopen it from the Checklist to add to it.")
    try:
        src = account_by_code(db, body.source_account_code)
    except LedgerError as e:
        raise HTTPException(404, str(e)) from None
    if src.subtype not in reconcile.SUBTYPES:
        raise HTTPException(400, "Choose a bank or card account.")
    cents = int(round(body.amount * 100))
    if cents == 0:
        raise HTTPException(400, "Amount must be non-zero")
    cat = _bookable(db, body.category_account_id) if body.category_account_id is not None else None
    if cat and cat.id == src.id and not body.allow_same_account:
        raise HTTPException(400, f"A transaction from {cat.name} can't also be filed to {cat.name}.")
    explicit_party = None
    if body.party_name and body.party_name.strip():
        explicit_party = categorizer.get_or_create_party(db, body.party_name.strip(), "customer" if cents > 0 else "vendor")
    elif body.party_id is not None:
        explicit_party = db.get(Party, body.party_id)
        if not explicit_party:
            raise HTTPException(404, "Party not found")
    dept = _taggable(db, body.department_id, "department").id if body.department_id is not None else None
    loc = _taggable(db, body.location_id, "location").id if body.location_id is not None else None
    # Remembered from the start, so the ledger can show who entered it and matching knows it came by hand.
    added = [{"kind": "created", "by": created_by, "at": utcnow().isoformat(), "text": "Added by hand"}] if created_by else None
    t = categorizer.ingest(db, when, raw, cents, src.id, memo=body.memo, activity=added)
    repost = False
    if explicit_party is not None:
        t.party_id = explicit_party.id
        t.description = explicit_party.name
        categorizer.learn_dimensions(db, t)
        repost = True
    if cat is not None:
        t.category_account_id = cat.id
        t.ai_source = "manual"
        t.confidence = 0.0 if cat.subtype == "suspense" else 1.0
        t.status = "needs_review" if cat.subtype == "suspense" else "confirmed"
        if cat.subtype != "suspense":
            t.flags = ",".join(f for f in t.flags.split(",") if f and f != "duplicate")
        t.ai_reason = "Categorized on creation"
        set_same_account(t, cat.id == src.id and body.allow_same_account)
        repost = True
    if dept is not None:
        t.department_id = dept
        repost = True
    if loc is not None:
        t.location_id = loc
        repost = True
    if body.reference.strip():
        t.reference = body.reference.strip()
        repost = True
    if repost:
        post_transaction(db, t)
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    return _serialize_txn(t, accts, parties)


LIVE_FEED_POOL = [
    ("AMAZON WEB SERVICES AWS.AMAZON.CO WA", -4280.50, "2000"),
    ("OPENAI *CHATGPT API SAN FRANCISCO", -1490.00, "2000"),
    ("ANTHROPIC API ANTHROPIC.COM CA", -820.00, "2000"),
    ("STRIPE TRANSFER ST-884920", 14250.00, "1000"),
    ("SQ *BLUE BOTTLE COFFEE 0231 NEW YORK NY", -24.50, "2000"),
    ("UBER   *TRIP HELP.UBER.COM CA 99412", -38.90, "2000"),
    ("SNOWFLAKE INC COMPUTE USAGE", -2150.00, "2000"),
    ("WIRE OUT TO ACME DESIGN STUDIO LLC", -4800.00, "1000"),
    ("POS DEBIT MYSTERY VENDOR #4821 AUSTIN TX", -975.00, "2000"),
    ("INCOMING WIRE GLOBEX CORPORATION REF 882311", 18000.00, "1000"),
]


# GraphQL: see gql/books.py
def simulate_bank_feed(count: int = 4, db: Session = Depends(get_db)):
    today = _today(db)
    samples = random.sample(LIVE_FEED_POOL, k=min(count, len(LIVE_FEED_POOL)))
    created = []
    for raw, amt, src_code in samples:
        src = account_by_code(db, src_code)
        jitter = round(amt * random.uniform(0.92, 1.08), 2)
        t = categorizer.ingest(db, today, raw, int(round(jitter * 100)), src.id, auto_match=True)
        created.append(t)
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    return {"added": [_serialize_txn(t, accts, parties) for t in created]}


class CsvImportRequest(BaseModel):
    csv_text: str
    source_account_code: str = "1000"


# GraphQL: see gql/books.py
def import_csv(body: CsvImportRequest, db: Session = Depends(get_db)):
    src = account_by_code(db, body.source_account_code)
    reader = csv.DictReader(io.StringIO(body.csv_text.strip()))
    locked = locked_months(db)
    skipped_locked = 0
    created = []
    for row in reader:
        norm = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
        d_str = norm.get("date") or _today(db).isoformat()
        desc = norm.get("description") or norm.get("merchant") or norm.get("raw_description") or ""
        amt_str = norm.get("amount") or "0"
        if not desc:
            continue
        try:
            when = date.fromisoformat(d_str[:10])
            cents = int(round(float(amt_str.replace("$", "").replace(",", "")) * 100))
        except ValueError:
            continue
        if cents == 0:
            continue
        if month_key(when) in locked:
            skipped_locked += 1
            continue
        t = categorizer.ingest(
            db, when, desc, cents, src.id, memo=norm.get("memo", ""), auto_match=True,
            activity=[{"kind": "imported", "by": "CSV import", "at": utcnow().isoformat(), "text": "Imported from a CSV file"}],
        )
        # Department and Location columns: existing ones are used, missing ones are made.
        tagged = False
        for field, kind in (("department_id", "department"), ("location_id", "location")):
            name = norm.get(kind, "")
            d = _dimension_named(db, kind, name) if name else None
            if d is not None and dimension_available(db, d):  # a deactivated one isn't booked to
                setattr(t, field, d.id)
                tagged = True
        if tagged:
            post_transaction(db, t)
        created.append(t)
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    return {
        "imported": len(created),
        "skipped_locked": skipped_locked,
        "items": [_serialize_txn(t, accts, parties) for t in created],
    }


# ---------------------------------------------------------------- 3-Statement Reports
# GraphQL: see gql/books.py
def get_pnl(
    months: int = Query(12, ge=1, le=120),
    end: date | None = None,
    by: str | None = None,
    ids: str | None = None,
    hide_unassigned: bool = False,
    basis: str = "accrual",
    hide_other: bool = False,
    db: Session = Depends(get_db),
):
    if basis not in ("accrual", "cash"):
        raise HTTPException(400, "Accounting basis must be accrual or cash.")
    end_d = end or _today(db)
    start_d = add_months(end_d.replace(day=1), -(months - 1))
    if by:
        if by not in DIMENSION_KINDS:
            raise HTTPException(400, "Drill down by department or location.")
        chosen = [int(x) for x in ids.split(",") if x.strip().isdigit()] if ids else None
        # As Kira: a column per department / location with what's tagged to it directly (every one, nested ones
        # included, unless some are chosen), then Other (tagged to one not chosen) and Unassigned.
        return pnl_by_dimension(db, start_d, end_d, by, chosen, hide_unassigned, basis=basis,
                                other=bool(chosen) and not hide_other, rollup=False)
    return pnl(db, start_d, end_d, basis=basis)


# GraphQL: see gql/books.py
def get_balance_sheet(
    months: int = Query(6, ge=1, le=18),
    as_of: date | None = None,
    basis: str = "accrual",
    db: Session = Depends(get_db),
):
    if basis not in ("accrual", "cash"):
        raise HTTPException(400, "Accounting basis must be accrual or cash.")
    return balance_sheet(db, as_of or _today(db), months=months, basis=basis)


# GraphQL: see gql/books.py
def get_cash_flow(
    months: int = Query(12, ge=1, le=120),
    end: date | None = None,
    db: Session = Depends(get_db),
):
    end_d = end or _today(db)
    start_d = add_months(end_d.replace(day=1), -(months - 1))
    res = cash_flow(db, start_d, end_d)
    res.pop("_raw", None)
    return res


# ---------------------------------------------------------------- Parties (Vendors & Customers)
# GraphQL: see gql/books.py
def list_parties(kind: str | None = None, db: Session = Depends(get_db)):
    stmt = select(Party).order_by(Party.name)
    if kind and kind != "all":
        stmt = stmt.where(Party.kind == kind)
    parties = db.scalars(stmt).all()
    stats = {
        pid: (int(cnt), int(tot or 0), mx.isoformat() if mx else None)
        for pid, cnt, tot, mx in db.execute(
            select(
                Transaction.party_id,
                func.count(Transaction.id),
                func.sum(Transaction.amount_cents),
                func.max(Transaction.date),
            )
            .where(Transaction.party_id.is_not(None))
            .group_by(Transaction.party_id)
        )
    }
    out = []
    for p in parties:
        cnt, net_cents, last_date = stats.get(p.id, (0, 0, None))
        if cnt == 0:
            continue
        out.append({
            "id": p.id,
            "name": p.name,
            "kind": p.kind,
            "color": p.color,
            "email": p.email or "",
            "transaction_count": cnt,
            "total_volume": dollars(abs(net_cents)),
            "net_amount": dollars(net_cents),
            "last_date": last_date,
        })
    out.sort(key=lambda r: -r["total_volume"])
    return out


@app.get("/api/parties/overview")
def get_parties_overview(
    kind: str = Query("vendor", pattern="^(vendor|customer)$"),
    start: date | None = None,
    end: date | None = None,
    days: int | None = Query(None, ge=1, le=3650),
    db: Session = Depends(get_db),
):
    """Kira' Vendors / Customers overview: directory + period activity, category breakdown, and aging buckets."""
    today = _today(db)
    eff_start, eff_end = start, end
    if days is not None and eff_start is None and eff_end is None:
        eff_end = today
        eff_start = today - timedelta(days=days)

    parties = db.scalars(select(Party).where(Party.kind == kind).order_by(Party.name)).all()
    accts = {a.id: a for a in db.scalars(select(Account)).all()}
    txns = db.scalars(select(Transaction).where(Transaction.party_id.is_not(None))).all()

    party_ids = {p.id for p in parties}
    first_date: dict[int, date] = {}
    last_date: dict[int, date] = {}
    all_cnt: dict[int, int] = defaultdict(int)
    all_net: dict[int, int] = defaultdict(int)
    per_cnt: dict[int, int] = defaultdict(int)
    per_abs: dict[int, int] = defaultdict(int)
    per_cats: dict[int, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    last_desc: dict[int, str] = {}
    month_parties: dict[str, set[int]] = defaultdict(set)
    # Kira' activity table shows each party's money flow (net: refunds count against it) with its transaction count,
    # a 12-month trend ending with the period's last month, and the timeline pills count transactions per period.
    flow_sign = 1 if kind == "customer" else -1
    per_net: dict[int, int] = defaultdict(int)
    per_uncat: dict[int, int] = defaultdict(int)
    per_cat_net: dict[int, int] = defaultdict(int)
    month_txns: dict[str, int] = defaultdict(int)
    trend_end = eff_end or today
    trend_keys = []
    _y, _m = trend_end.year, trend_end.month
    for _ in range(12):
        trend_keys.append(f"{_y:04d}-{_m:02d}")
        _m -= 1
        if _m == 0:
            _y, _m = _y - 1, 12
    trend_keys.reverse()
    trend_set = set(trend_keys)
    trend_net: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    trend_cnt: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    span_first: date | None = None
    span_last: date | None = None

    for t in txns:
        pid = t.party_id
        if pid not in party_ids:
            continue
        if pid not in first_date or t.date < first_date[pid]:
            first_date[pid] = t.date
        if pid not in last_date or t.date >= last_date[pid]:
            last_date[pid] = t.date
            if t.description or t.raw_description:
                last_desc[pid] = t.description or t.raw_description
        all_cnt[pid] += 1
        all_net[pid] += t.amount_cents
        mkey = t.date.strftime("%Y-%m")
        month_parties[mkey].add(pid)
        month_txns[mkey] += 1
        if span_first is None or t.date < span_first:
            span_first = t.date
        if span_last is None or t.date > span_last:
            span_last = t.date
        if mkey in trend_set:
            trend_net[pid][mkey] += t.amount_cents * flow_sign
            trend_cnt[pid][mkey] += 1

        in_range = True
        if eff_start is not None and t.date < eff_start:
            in_range = False
        if eff_end is not None and t.date > eff_end:
            in_range = False
        if in_range:
            per_cnt[pid] += 1
            per_abs[pid] += abs(t.amount_cents)
            per_net[pid] += t.amount_cents * flow_sign
            if t.category_account_id and t.category_account_id in accts:
                per_cats[pid][t.category_account_id] += abs(t.amount_cents)
                per_cat_net[t.category_account_id] += t.amount_cents * flow_sign
            else:
                per_uncat[pid] += 1

    # Outstanding AP bills (vendors) or AR invoices (customers) with Kira aging buckets.
    out_cents: dict[int, int] = defaultdict(int)
    overdue_cents: dict[int, int] = defaultdict(int)
    bucket_cents = {"current": 0, "1_30": 0, "31_60": 0, "61_90": 0, "over_90": 0}

    def _add_aging(pid: int | None, amt_cents: int, due: date | None):
        if amt_cents <= 0:
            return
        if pid is not None and pid in party_ids:
            out_cents[pid] += amt_cents
        days_past = (today - due).days if due else 0
        if days_past <= 0:
            bucket_cents["current"] += amt_cents
        else:
            if pid is not None and pid in party_ids:
                overdue_cents[pid] += amt_cents
            if days_past <= 30:
                bucket_cents["1_30"] += amt_cents
            elif days_past <= 60:
                bucket_cents["31_60"] += amt_cents
            elif days_past <= 90:
                bucket_cents["61_90"] += amt_cents
            else:
                bucket_cents["over_90"] += amt_cents

    if kind == "vendor":
        for b in db.scalars(select(Bill).where(Bill.status != "paid")).all():
            _add_aging(b.party_id, b.amount_cents, b.due_date)
    else:
        for inv in db.scalars(select(Invoice).where(Invoice.status.in_(("approved", "sent")))).all():
            _add_aging(inv.party_id, inv.amount_cents, inv.due_date)

    cat_totals: dict[int, int] = defaultdict(int)
    rows = []
    new_count = 0
    active_count = 0
    multi_count = 0
    uncat_count = 0
    total_period_cents = 0

    for p in parties:
        cnt = all_cnt.get(p.id, 0)
        p_cnt = per_cnt.get(p.id, 0)
        p_amt = per_abs.get(p.id, 0)
        if cnt == 0 and out_cents.get(p.id, 0) == 0:
            continue
        fd = first_date.get(p.id)
        is_new = bool(
            p_cnt > 0
            and fd is not None
            and (eff_start is None or fd >= eff_start)
            and (eff_end is None or fd <= eff_end)
        )
        cats_map = per_cats.get(p.id, {})
        cats_sorted = sorted(cats_map.items(), key=lambda kv: -kv[1])
        cat_list = [
            {
                "id": cid,
                "name": accts[cid].name,
                "type": accts[cid].type,
                "subtype": accts[cid].subtype,
                "icon": accts[cid].icon or "",
                "amount": dollars(camt),
            }
            for cid, camt in cats_sorted
        ]
        for cid, camt in cats_sorted:
            cat_totals[cid] += camt
        is_multi = len(cat_list) > 1
        # Kira' "Uncategorized" insight: parties with activity in the period that is not categorized yet.
        is_uncat = per_uncat.get(p.id, 0) > 0
        if p_cnt > 0:
            active_count += 1
            total_period_cents += p_amt
        if is_new:
            new_count += 1
        if is_multi:
            multi_count += 1
        if is_uncat:
            uncat_count += 1
        rows.append({
            "id": p.id,
            "name": p.name,
            "kind": p.kind,
            "color": p.color,
            "email": p.email or "",
            "description": last_desc.get(p.id, ""),
            "transaction_count": cnt,
            "total_volume": dollars(abs(all_net.get(p.id, 0))),
            "net_amount": dollars(all_net.get(p.id, 0)),
            "first_date": fd.isoformat() if fd else None,
            "last_date": last_date[p.id].isoformat() if p.id in last_date else None,
            "period_amount": dollars(p_amt),
            "period_count": p_cnt,
            "is_new": is_new,
            "multiple_categories": is_multi,
            "uncategorized": is_uncat,
            "categories": cat_list,
            "period_net": dollars(per_net.get(p.id, 0)),
            "trend": [
                {"key": k, "amount": dollars(trend_net[p.id].get(k, 0)), "count": trend_cnt[p.id].get(k, 0)}
                for k in trend_keys
            ],
            "outstanding": dollars(out_cents.get(p.id, 0)),
            "overdue": dollars(overdue_cents.get(p.id, 0)),
        })

    # Top 5 parties by period amount (or all-time volume when no period bounds are active)
    top_src = [r for r in rows if r["period_amount"] > 0]
    top_src.sort(key=lambda r: -r["period_amount"])
    denom_top = sum(r["period_amount"] for r in top_src) or 1.0
    top_parties = [
        {
            "id": r["id"],
            "name": r["name"],
            "color": r["color"],
            "amount": r["period_amount"],
            "pct": round((r["period_amount"] / denom_top) * 100, 1),
        }
        for r in top_src[:5]
    ]

    # Spend / Revenue by Category breakdown (top 5 + Other)
    sorted_cats = sorted(cat_totals.items(), key=lambda kv: -kv[1])
    cat_denom = sum(v for _, v in sorted_cats) or 1
    by_category = []
    for cid, camt in sorted_cats[:5]:
        a = accts[cid]
        by_category.append({
            "id": cid,
            "name": a.name,
            "type": a.type,
            "subtype": a.subtype,
            "amount": dollars(camt),
            "pct": round((camt / cat_denom) * 100),
        })
    if len(sorted_cats) > 5:
        other_amt = sum(v for _, v in sorted_cats[5:])
        by_category.append({
            "id": None,
            "name": "Other",
            "type": "",
            "subtype": "",
            "amount": dollars(other_amt),
            "pct": max(1, round((other_amt / cat_denom) * 100)),
        })

    aging_total = sum(bucket_cents.values())
    aging_labels = [
        ("current", "Current"),
        ("1_30", "1–30 days"),
        ("31_60", "31–60 days"),
        ("61_90", "61–90 days"),
        ("over_90", "Over 90 days"),
    ]
    aging = {
        "total": dollars(aging_total),
        "buckets": [
            {
                "key": k,
                "label": lbl,
                "amount": dollars(bucket_cents[k]),
                "pct": round((bucket_cents[k] / aging_total) * 100) if aging_total else 0,
            }
            for k, lbl in aging_labels
        ],
    }

    return {
        "kind": kind,
        "start": eff_start.isoformat() if eff_start else None,
        "end": eff_end.isoformat() if eff_end else None,
        "total_count": len(rows),
        "new_count": new_count,
        "active_count": active_count,
        "multiple_categories_count": multi_count,
        "uncategorized_count": uncat_count,
        "total_period_amount": dollars(total_period_cents),
        "top_parties": top_parties,
        "by_category": by_category,
        "aging": aging,
        "period_counts": {k: len(v) for k, v in month_parties.items()},
        # Transactions per month (the timeline pills), the first/last transaction dates (the timeline's span), and
        # Kira' category totals: the period's money flow per category, only categories with a positive total.
        "month_transaction_counts": dict(month_txns),
        "first_transaction_date": span_first.isoformat() if span_first else None,
        "last_transaction_date": span_last.isoformat() if span_last else None,
        "category_totals": [
            {
                "id": cid,
                "name": accts[cid].name,
                "type": accts[cid].type,
                "subtype": accts[cid].subtype,
                "amount": dollars(v),
            }
            for cid, v in sorted(per_cat_net.items(), key=lambda kv: (-kv[1], accts[kv[0]].name))
            if v > 0
        ],
        "parties": rows,
    }


# GraphQL: see gql/books.py
def get_party_activity(
    kind: str = Query(..., pattern="^(vendor|customer|supplier)$"),
    months: int = Query(12, ge=1, le=120),
    end: date | None = None,
    category_id: int | None = None,
    db: Session = Depends(get_db),
):
    end_d = end or _today(db)
    start_d = add_months(end_d.replace(day=1), -(months - 1))
    return party_activity(db, kind, start_d, end_d, category_id=category_id)


@app.get("/api/books-span")
def get_books_span(db: Session = Depends(get_db)):
    """Kira' readLegalEntityMetadata: the first and latest transaction dates of the books (All Time runs between
    their years)."""
    from .models import JournalEntry

    first, latest = db.execute(select(func.min(JournalEntry.date), func.max(JournalEntry.date))).one()
    return {"first": first.isoformat() if first else None, "latest": latest.isoformat() if latest else None}


@app.get("/api/scene-counts")
def get_scene_counts(
    scene: str = Query(..., pattern="^(revenue|expenses|cogs)$"),
    start: date = Query(...),
    end: date = Query(...),
    db: Session = Depends(get_db),
):
    from .reports import scene_counts

    return scene_counts(db, scene, start, end)


@app.get("/api/scene-insights")
def get_insights(
    scene: str = Query(..., pattern="^(revenue|expenses)$"),
    interval: str = Query("month", pattern="^(month|quarter|year)$"),
    end: date | None = None,
    db: Session = Depends(get_db),
):
    """The Revenue/Expenses Overview's "Did you know?" sentences for the bucket ending at `end` (rule-based)."""
    from .reports import insights

    end_d = end or _today(db)
    span = {"month": 1, "quarter": 3, "year": 12}[interval]
    first = end_d.replace(day=1)
    if interval == "quarter":
        first = first.replace(month=(first.month - 1) // 3 * 3 + 1)
    elif interval == "year":
        first = first.replace(month=1)
    last = add_months(first, span) - timedelta(days=1)
    prev_first = add_months(first, -span)
    when = first.strftime("%B") if interval == "month" else f"Q{(first.month - 1) // 3 + 1}" if interval == "quarter" else str(first.year)
    return insights(db, scene, first, last, prev_first, first - timedelta(days=1), when, interval)


# GraphQL: see gql/books.py
def get_party_detail(party_id: int, db: Session = Depends(get_db)):
    p = db.get(Party, party_id)
    if not p:
        raise HTTPException(404, "Party not found")
    today = _today(db)
    start = add_months(today.replace(day=1), -11)
    months = [add_months(start, i) for i in range(12)]
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p}
    txns = db.scalars(
        select(Transaction).where(Transaction.party_id == party_id).order_by(Transaction.date.desc())
    ).all()
    by_month = { (m.year, m.month): 0 for m in months }
    for t in txns:
        k = (t.date.year, t.date.month)
        if k in by_month:
            by_month[k] += abs(t.amount_cents)
    return {
        "party": {"id": p.id, "name": p.name, "kind": p.kind, "color": p.color},
        "total_volume": dollars(sum(abs(t.amount_cents) for t in txns)),
        "transaction_count": len(txns),
        "monthly": [
            {"month": m.strftime("%b %Y"), "amount": dollars(by_month[(m.year, m.month)])}
            for m in months
        ],
        "transactions": [_serialize_txn(t, accts, parties) for t in txns[:50]],
    }


# ---------------------------------------------------------------- Invoices (AR) & Bills (AP)
_INVOICE_CREATE_STATUSES = ("draft", "approved", "sent")
# In Kira, both Approved and Sent invoices are posted to AR & Revenue; Draft and Voided are unposted.
_INVOICE_POSTED_STATUSES = ("approved", "sent")


def _next_invoice_number(db: Session) -> str:
    """Kira' Auto-Number Invoices: the next number after the starting number set in Settings › Invoices."""
    return settings.next_invoice_number(db, db.scalars(select(Invoice.number)))


def _effective_invoice_lines(inv: Invoice, accts: dict[int, Account]) -> list[dict[str, Any]]:
    raw = json.loads(inv.lines or "[]")
    if raw:
        out = []
        for entry in raw:
            acct_id = entry.get("account_id") or inv.revenue_account_id
            acct = accts.get(acct_id)
            amt_cents = int(entry.get("amount_cents", 0))
            gross_cents = int(entry.get("gross_cents", amt_cents))
            disc_cents = int(entry.get("discount_cents", 0))
            rate_cents = int(entry.get("unit_price_cents", gross_cents))
            out.append({
                "product_id": entry.get("product_id"),
                "item": entry.get("item", ""),
                "description": entry.get("description", ""),
                "qty": float(entry.get("qty", 1)),
                "unit_price": dollars(rate_cents),
                "amount": dollars(amt_cents),
                "gross_amount": dollars(gross_cents),
                "discount_type": entry.get("discount_type", "") or "",
                "discount_value": float(entry.get("discount_value", 0) or 0),
                "discount": dollars(disc_cents),
                "discount_label": entry.get("discount_label", "") or "",
                "account_id": acct_id,
                "account_name": acct.name if acct else None,
            })
        return out
    rev = accts.get(inv.revenue_account_id)
    gross = inv.amount_cents + (inv.discount_cents or 0)
    return [{
        "item": inv.memo or "Services",
        "description": inv.memo or "",
        "qty": 1.0,
        "unit_price": dollars(gross),
        "amount": dollars(gross),
        "gross_amount": dollars(gross),
        "discount_type": "",
        "discount_value": 0.0,
        "discount": 0.0,
        "discount_label": "",
        "account_id": inv.revenue_account_id,
        "account_name": rev.name if rev else None,
    }]


def _append_invoice_activity(inv: Invoice, kind: str, by: str, text: str = "") -> None:
    events = json.loads(inv.activity or "[]")
    events.append({"kind": kind, "by": by, "at": utcnow().isoformat(), "text": text})
    inv.activity = json.dumps(events)


def _invoice_journal_lines(
    db: Session | None, inv: Invoice, accts: dict[int, Account]
) -> list[dict[str, Any]]:
    if db is None or not inv.journal_entry_id:
        return []
    rows = db.scalars(
        select(JournalLine)
        .where(JournalLine.entry_id == inv.journal_entry_id)
        .order_by(JournalLine.id)
    ).all()
    out: list[dict[str, Any]] = []
    for ln in rows:
        acct = accts.get(ln.account_id)
        out.append({
            "account_id": ln.account_id,
            "account_code": acct.code if acct else None,
            "account_name": acct.name if acct else None,
            "debit": dollars(ln.debit_cents),
            "credit": dollars(ln.credit_cents),
        })
    return out


def _serialize_invoice(
    inv: Invoice,
    accts: dict[int, Account],
    today: date,
    db: Session | None = None,
) -> dict[str, Any]:
    rev = accts.get(inv.revenue_account_id)
    lines = _effective_invoice_lines(inv, accts)
    disc_cents = inv.discount_cents or 0
    raw = json.loads(inv.lines or "[]")
    if raw:
        sub_cents = sum(int(e.get("gross_cents", e.get("amount_cents", 0))) for e in raw)
        line_disc_cents = sum(int(e.get("discount_cents", 0)) for e in raw)
    else:
        sub_cents = inv.amount_cents + disc_cents
        line_disc_cents = 0
    total_disc_cents = line_disc_cents + disc_cents
    display_status = (
        "overdue"
        if inv.status in _INVOICE_POSTED_STATUSES and inv.due_date < today
        else inv.status
    )
    events = json.loads(inv.activity or "[]")
    return {
        "id": inv.id,
        "number": inv.number,
        "customer": inv.party.name if inv.party else "",
        "customer_email": (inv.party.email or "") if inv.party else "",
        "party_id": inv.party_id,
        "issue_date": inv.issue_date.isoformat(),
        "due_date": inv.due_date.isoformat(),
        "amount": dollars(inv.amount_cents),
        "subtotal": dollars(sub_cents),
        "discount": dollars(total_disc_cents),
        "discount_label": inv.discount_label or "",
        "status": display_status,
        "paid_date": inv.paid_date.isoformat() if inv.paid_date else None,
        "void_date": inv.void_date.isoformat() if inv.void_date else None,
        "void_reason": inv.void_reason or "",
        # Kira' board chip: invoices sent outside Kira read "Manual Send".
        "delivery": inv.delivery or ("manual" if inv.status in ("sent", "paid") else ""),
        "memo": inv.memo,
        "reference": inv.reference or "",
        "lines": lines,
        "activity": events,
        "revenue_account_id": inv.revenue_account_id,
        "revenue_account": {"id": rev.id, "code": rev.code, "name": rev.name} if rev else None,
        "journal_entry_id": inv.journal_entry_id,
        "journal_lines": _invoice_journal_lines(db, inv, accts),
    }


def _resolve_payment_target(
    db: Session,
    setting_kind: str,
    paid_date: DateType | None,
    source_account_id: int | None,
) -> tuple[DateType, Account]:
    pay_dt = paid_date or _today(db)
    if is_locked(db, pay_dt):
        raise HTTPException(409, f"{pay_dt:%B %Y} is locked. Reopen it from the Checklist to record payments there.")
    if source_account_id is not None:
        acct = db.get(Account, source_account_id)
        if not acct:
            raise HTTPException(404, "Payment account not found")
        _bookable(db, acct.id)
        return pay_dt, acct
    return pay_dt, settings.ledger_account(db, setting_kind, "cash")


# GraphQL: see gql/books.py
def list_invoices(db: Session = Depends(get_db)):
    today = _today(db)
    accts = {a.id: a for a in db.scalars(select(Account))}
    invs = db.scalars(select(Invoice).options(selectinload(Invoice.party)).order_by(Invoice.issue_date.desc(), Invoice.id.desc())).all()
    return [_serialize_invoice(i, accts, today, db) for i in invs]


# GraphQL: see gql/books.py
def get_invoice(inv_id: int, db: Session = Depends(get_db)):
    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not inv:
        raise HTTPException(404, "Invoice not found")
    accts = {a.id: a for a in db.scalars(select(Account))}
    return _serialize_invoice(inv, accts, _today(db), db)


class InvoiceLineIn(BaseModel):
    item: str = ""
    # The Products & Services item the line was picked from (Kira keeps the catalog id on the line).
    product_id: int | None = None
    description: str = ""
    qty: float = 1.0
    unit_price: float = 0.0
    account_id: int | None = None
    discount_type: str = ""
    discount_value: float = 0.0
    discount_label: str = ""


class InvoiceCreate(BaseModel):
    customer_name: str
    amount: float | None = None
    issue_date: date | None = None
    due_date: date | None = None
    due_days: int = 30
    memo: str = "Monthly platform subscription"
    reference: str = ""
    number: str | None = None
    status: str = "sent"
    lines: list[InvoiceLineIn] | None = None
    discount: float = 0.0
    discount_label: str = ""
    revenue_account_code: str | None = None


class InvoiceUpdate(BaseModel):
    customer_name: str | None = None
    number: str | None = None
    amount: float | None = None
    issue_date: DateType | None = None
    due_date: DateType | None = None
    memo: str | None = None
    reference: str | None = None
    revenue_account_code: str | None = None
    lines: list[InvoiceLineIn] | None = None
    discount: float | None = None
    discount_label: str | None = None


def _compute_line_discount_cents(gross_cents: int, dtype: str, val: float) -> tuple[str, float, int]:
    kind = (dtype or "").strip().lower()
    raw_val = max(0.0, float(val or 0))
    if kind in ("percentage", "percent", "%") and raw_val > 0:
        pct = min(100.0, raw_val)
        return "percentage", pct, int(round(gross_cents * (pct / 100.0)))
    if kind in ("fixed", "amount", "$") and raw_val > 0:
        fixed_cents = int(round(raw_val * 100))
        return "fixed", raw_val, min(gross_cents, fixed_cents)
    return "", 0.0, 0


def _normalize_invoice_amounts(
    db: Session,
    lines_in: list[InvoiceLineIn] | None,
    amount_in: float | None,
    discount_in: float | None,
    default_rev: Account,
    fallback_memo: str,
) -> tuple[list[dict[str, Any]], int, int, Account]:
    disc_cents = int(round(max(0.0, float(discount_in or 0)) * 100))
    if lines_in is not None and len(lines_in) > 0:
        norm: list[dict[str, Any]] = []
        for idx, line in enumerate(lines_in, 1):
            qty = float(line.qty or 0)
            if qty <= 0:
                raise HTTPException(400, f"Line {idx} quantity must be positive")
            rate_cents = int(round(float(line.unit_price or 0) * 100))
            if rate_cents < 0:
                raise HTTPException(400, f"Line {idx} price cannot be negative")
            gross_cents = int(round(qty * rate_cents))
            dtype, dval, line_disc_cents = _compute_line_discount_cents(
                gross_cents, line.discount_type, line.discount_value
            )
            net_cents = gross_cents - line_disc_cents
            if net_cents <= 0:
                raise HTTPException(400, f"Line {idx} total must be positive")
            acct_id = line.account_id or default_rev.id
            acct = db.get(Account, acct_id)
            if not acct:
                raise HTTPException(404, f"Line {idx} account not found")
            _bookable(db, acct.id)
            product_id = None
            if line.product_id is not None:
                if not db.get(CatalogItem, line.product_id):
                    raise HTTPException(404, f"Line {idx} item isn't in Products & Services any more")
                product_id = line.product_id
            norm.append({
                "product_id": product_id,
                "item": (line.item or "").strip()[:120],
                "description": (line.description or "").strip()[:300],
                "qty": round(qty, 4),
                "unit_price_cents": rate_cents,
                "gross_cents": gross_cents,
                "discount_type": dtype,
                "discount_value": dval,
                "discount_cents": line_disc_cents,
                "discount_label": (line.discount_label or "").strip()[:120],
                "amount_cents": net_cents,
                "account_id": acct.id,
            })
        sub_cents = sum(x["amount_cents"] for x in norm)
        total_cents = sub_cents - disc_cents
        if total_cents <= 0:
            raise HTTPException(400, "Invoice total after discount must be positive")
        primary_rev = db.get(Account, norm[0]["account_id"]) or default_rev
        return norm, total_cents, disc_cents, primary_rev
    if amount_in is None:
        raise HTTPException(400, "Add at least one line item or enter an amount")
    total_cents = int(round(float(amount_in) * 100))
    if total_cents <= 0:
        raise HTTPException(400, "Amount must be positive")
    gross_cents = total_cents + disc_cents
    norm = [{
        "item": (fallback_memo or "Services").strip()[:120] or "Services",
        "description": (fallback_memo or "").strip()[:300],
        "qty": 1.0,
        "unit_price_cents": gross_cents,
        "gross_cents": gross_cents,
        "discount_type": "",
        "discount_value": 0.0,
        "discount_cents": 0,
        "discount_label": "",
        "amount_cents": gross_cents,
        "account_id": default_rev.id,
    }]
    return norm, total_cents, disc_cents, default_rev


def _post_invoice_entry(db: Session, inv: Invoice, ar: Account, rev: Account, party_name_val: str) -> JournalEntry:
    raw = json.loads(inv.lines or "[]")
    disc = inv.discount_cents or 0
    # Kira books an invoice's discount to its Sales Discounts category (Settings › Invoices › Ledger Integration);
    # a chart without one keeps netting it from the income lines.
    disc_acct = settings.ledger_account_or_none(db, "invoice", "discounts") if disc > 0 else None
    if disc_acct is not None and raw:
        grouped_gross: dict[int, int] = {}
        for e in raw:
            acct_id = int(e.get("account_id") or rev.id)
            grouped_gross[acct_id] = grouped_gross.get(acct_id, 0) + int(e.get("amount_cents", 0))
        lines = [(ar.id, inv.amount_cents, 0, inv.party_id), (disc_acct.id, disc, 0, inv.party_id)]
        lines += [(aid, 0, c, inv.party_id) for aid, c in grouped_gross.items() if c > 0]
        je = post_entry(db, inv.issue_date, f"Invoice {inv.number} — {party_name_val}", "invoice", lines, inv.id)
        inv.journal_entry_id = je.id
        return je
    if not raw:
        credit_lines = [(rev.id, inv.amount_cents)]
    else:
        sub = sum(int(e.get("amount_cents", 0)) for e in raw)
        allocated = 0
        reduced: list[tuple[int, int]] = []
        for idx, e in enumerate(raw):
            amt = int(e.get("amount_cents", 0))
            acct_id = int(e.get("account_id") or rev.id)
            if disc <= 0 or sub <= 0:
                cut = 0
            elif idx == len(raw) - 1:
                cut = disc - allocated
            else:
                cut = int(round(disc * (amt / sub)))
                allocated += cut
            reduced.append((acct_id, amt - cut))
        # Adjust if rounding made any single line negative.
        if any(c < 0 for _, c in reduced):
            credit_lines = [(rev.id, inv.amount_cents)]
        else:
            grouped: dict[int, int] = {}
            for acct_id, c in reduced:
                grouped[acct_id] = grouped.get(acct_id, 0) + c
            credit_lines = [(aid, c) for aid, c in grouped.items() if c > 0]
    je_lines = [(ar.id, inv.amount_cents, 0, inv.party_id)] + [
        (acct_id, 0, credit, inv.party_id) for acct_id, credit in credit_lines
    ]
    je = post_entry(
        db,
        inv.issue_date,
        f"Invoice {inv.number} — {party_name_val}",
        "invoice",
        je_lines,
        inv.id,
    )
    inv.journal_entry_id = je.id
    return je


# GraphQL: see gql/books.py
def create_invoice(body: InvoiceCreate, db: Session = Depends(get_db), by: str = "Kira"):
    today = _today(db)
    issue = body.issue_date or today
    due = body.due_date or (issue + timedelta(days=body.due_days))
    if due < issue:
        raise HTTPException(400, "Due date cannot be before issue date")
    status = (body.status or "sent").strip().lower()
    if status not in _INVOICE_CREATE_STATUSES:
        raise HTTPException(400, f"Status must be one of {', '.join(_INVOICE_CREATE_STATUSES)}")
    if status in _INVOICE_POSTED_STATUSES and is_locked(db, issue):
        raise HTTPException(409, f"{issue:%B %Y} is locked. Reopen it from the Checklist to add to it.")
    customer_name = body.customer_name.strip()
    if not customer_name:
        raise HTTPException(400, "Customer name is required")
    if body.revenue_account_code:
        try:
            default_rev = account_by_code(db, body.revenue_account_code)
        except LedgerError as e:
            raise HTTPException(404, str(e)) from None
        _bookable(db, default_rev.id)
    else:
        default_rev = settings.ledger_account(db, "invoice", "income")
    norm_lines, total_cents, disc_cents, primary_rev = _normalize_invoice_amounts(
        db, body.lines, body.amount, body.discount, default_rev, body.memo
    )
    party = categorizer.get_or_create_party(db, customer_name, "customer")
    ar = settings.ledger_account(db, "invoice", "receivable")
    num = (body.number or "").strip()[:30]
    if num:
        if db.scalar(select(Invoice).where(Invoice.number == num)):
            raise HTTPException(409, f"Invoice number {num} already exists")
    else:
        num = _next_invoice_number(db)
    inv = Invoice(
        number=num,
        party_id=party.id,
        issue_date=issue,
        due_date=due,
        amount_cents=total_cents,
        revenue_account_id=primary_rev.id,
        status=status,
        memo=body.memo,
        reference=(body.reference or "").strip()[:120],
        lines=json.dumps(norm_lines),
        discount_cents=disc_cents,
        discount_label=(body.discount_label or "").strip()[:120],
    )
    _append_invoice_activity(inv, "created", by, "Manually created the invoice")
    db.add(inv)
    db.flush()
    if status in _INVOICE_POSTED_STATUSES:
        _post_invoice_entry(db, inv, ar, primary_rev, party.name)
    db.commit()
    return {"id": inv.id, "number": inv.number}


# GraphQL: see gql/books.py
def update_invoice(inv_id: int, body: InvoiceUpdate, db: Session = Depends(get_db), by: str = "Kira"):
    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not inv:
        raise HTTPException(404, "Invoice not found")
    if inv.status in ("paid", "voided"):
        raise HTTPException(400, f"{inv.status.title()} invoices cannot be edited.")
    if inv.status in _INVOICE_POSTED_STATUSES and is_locked(db, inv.issue_date):
        raise HTTPException(409, f"{inv.issue_date:%B %Y} is locked. Reopen it from the Checklist to edit this invoice.")
    if body.customer_name is not None:
        cname = body.customer_name.strip()
        if not cname:
            raise HTTPException(400, "Customer name is required")
        inv.party_id = categorizer.get_or_create_party(db, cname, "customer").id
    if body.number is not None:
        num = body.number.strip()[:30]
        if not num:
            raise HTTPException(400, "Invoice number is required")
        dup = db.scalar(select(Invoice).where(Invoice.number == num, Invoice.id != inv.id))
        if dup:
            raise HTTPException(409, f"Invoice number {num} already exists")
        inv.number = num
    if body.issue_date is not None:
        if inv.status in _INVOICE_POSTED_STATUSES and is_locked(db, body.issue_date):
            raise HTTPException(409, f"{body.issue_date:%B %Y} is locked. Reopen it from the Checklist to move this invoice there.")
        inv.issue_date = body.issue_date
    if body.due_date is not None:
        inv.due_date = body.due_date
    if inv.due_date < inv.issue_date:
        raise HTTPException(400, "Due date cannot be before issue date")
    if body.memo is not None:
        inv.memo = body.memo
    if body.reference is not None:
        inv.reference = body.reference.strip()[:120]
    if body.discount_label is not None:
        inv.discount_label = body.discount_label.strip()[:120]
    if body.revenue_account_code is not None:
        try:
            rev = account_by_code(db, body.revenue_account_code)
        except LedgerError as e:
            raise HTTPException(404, str(e)) from None
        _bookable(db, rev.id)
        inv.revenue_account_id = rev.id
    else:
        rev = db.get(Account, inv.revenue_account_id) or settings.ledger_account(db, "invoice", "income")

    disc_val = body.discount if body.discount is not None else dollars(inv.discount_cents or 0)
    if body.lines is not None:
        norm, total_cents, disc_cents, primary_rev = _normalize_invoice_amounts(
            db, body.lines, body.amount, disc_val, rev, inv.memo
        )
        inv.lines = json.dumps(norm)
        inv.amount_cents = total_cents
        inv.discount_cents = disc_cents
        inv.revenue_account_id = primary_rev.id
        rev = primary_rev
    elif body.amount is not None or body.discount is not None:
        amt_val = body.amount if body.amount is not None else dollars(inv.amount_cents)
        norm, total_cents, disc_cents, primary_rev = _normalize_invoice_amounts(
            db, None, amt_val, disc_val, rev, inv.memo
        )
        inv.lines = json.dumps(norm)
        inv.amount_cents = total_cents
        inv.discount_cents = disc_cents
        inv.revenue_account_id = primary_rev.id

    _append_invoice_activity(inv, "updated", by, "Updated invoice")
    ar = settings.ledger_account(db, "invoice", "receivable")
    party = db.get(Party, inv.party_id)
    je_id = inv.journal_entry_id
    inv.journal_entry_id = None
    db.flush()
    delete_entry(db, je_id)
    if inv.status in _INVOICE_POSTED_STATUSES:
        _post_invoice_entry(db, inv, ar, rev, party.name if party else "")
    db.commit()
    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    accts = {a.id: a for a in db.scalars(select(Account))}
    return _serialize_invoice(inv, accts, _today(db), db)


# GraphQL: see gql/books.py
def approve_invoice(inv_id: int, db: Session = Depends(get_db), by: str = "Kira"):
    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not inv:
        raise HTTPException(404, "Invoice not found")
    if inv.status != "draft":
        raise HTTPException(400, "Only Draft invoices can be approved.")
    if is_locked(db, inv.issue_date):
        raise HTTPException(409, f"{inv.issue_date:%B %Y} is locked. Reopen it from the Checklist to post this invoice.")
    inv.status = "approved"
    ar = settings.ledger_account(db, "invoice", "receivable")
    rev = db.get(Account, inv.revenue_account_id) or settings.ledger_account(db, "invoice", "income")
    if inv.journal_entry_id is None:
        _post_invoice_entry(db, inv, ar, rev, inv.party.name if inv.party else "")
    _append_invoice_activity(inv, "approved", by, "Approved invoice and posted to General Ledger")
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    return _serialize_invoice(inv, accts, _today(db), db)


# GraphQL: see gql/books.py
def send_invoice(inv_id: int, db: Session = Depends(get_db), by: str = "Kira", delivery: str = "manual", recipients: list[str] | None = None):
    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not inv:
        raise HTTPException(404, "Invoice not found")
    if inv.status not in ("draft", "approved", "sent"):
        raise HTTPException(400, "Only Draft, Approved or Sent invoices can be sent.")
    if is_locked(db, inv.issue_date):
        raise HTTPException(409, f"{inv.issue_date:%B %Y} is locked. Reopen it from the Checklist to post this invoice.")
    inv.status = "sent"
    ar = settings.ledger_account(db, "invoice", "receivable")
    rev = db.get(Account, inv.revenue_account_id) or settings.ledger_account(db, "invoice", "income")
    if inv.journal_entry_id is None:
        _post_invoice_entry(db, inv, ar, rev, inv.party.name if inv.party else "")
    inv.delivery = "email" if delivery == "email" else "manual"
    if inv.delivery == "email":
        _append_invoice_activity(inv, "sent", by, "Sent the invoice by email" + (f" to {', '.join(recipients)}" if recipients else ""))
    else:
        _append_invoice_activity(inv, "sent", by, "Marked the invoice as sent manually")
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    return _serialize_invoice(inv, accts, _today(db), db)


@app.get("/api/invoices/{inv_id}/pdf")
def invoice_pdf(inv_id: int, db: Session = Depends(get_db)):
    """The invoice as a PDF: the layout of its preview card (company, date and number, total, due date,
    memo, items, From / To)."""
    from io import BytesIO

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas as _canvas

    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not inv:
        raise HTTPException(404, "Invoice not found")
    accts = {a.id: a for a in db.scalars(select(Account))}
    data = _serialize_invoice(inv, accts, _today(db), db)
    from . import settings as _settings_mod
    prof = _settings_mod.invoice_profile(db)
    company = prof["company_name"] or (db.scalar(select(Company)) or Company(name="Kira")).name
    buf = BytesIO()
    c = _canvas.Canvas(buf, pagesize=letter)
    w, h = letter
    c.setTitle(f"Invoice {inv.number}")
    c.setFillColor(colors.HexColor("#1f6f8b"))
    c.rect(0, h - 140, w, 140, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 24)
    c.drawString(48, h - 80, company)
    c.setFont("Helvetica-Bold", 12)
    c.drawRightString(w - 48, h - 70, f"{inv.issue_date:%B} {inv.issue_date.day}, {inv.issue_date.year}")
    c.setFont("Helvetica", 10)
    c.drawRightString(w - 48, h - 88, f"Invoice  {inv.number}")
    c.setFillColor(colors.HexColor("#133463"))
    c.setFont("Helvetica-Bold", 30)
    c.drawString(48, h - 200, f"RM {data['amount']:,.2f}")
    c.setFont("Helvetica-Bold", 11)
    c.drawString(48, h - 224, f"Due {inv.due_date:%B} {inv.due_date.day}, {inv.due_date.year}")
    c.setFont("Helvetica", 10)
    y = h - 200
    for line in (inv.memo or f"Invoice {inv.number} to {data['customer']}").splitlines()[:6]:
        c.drawString(320, y, line[:60])
        y -= 14
    y = h - 290
    c.setFont("Helvetica-Bold", 10)
    for x, label in ((48, "Item"), (360, "Qty"), (430, "Price"), (520, "Total")):
        c.drawString(x, y, label)
    c.setFont("Helvetica", 10)
    for ln in data["lines"]:
        y -= 20
        c.drawString(48, y, str(ln.get("item") or ln.get("description") or "Line item")[:48])
        c.drawString(360, y, f"{ln.get('qty', 1):g}" if isinstance(ln.get("qty"), (int, float)) else str(ln.get("qty", 1)))
        c.drawString(430, y, f"RM {float(ln.get('unit_price', 0)):,.2f}")
        c.drawString(520, y, f"RM {float(ln.get('amount', 0)):,.2f}")
    y -= 28
    c.setFont("Helvetica-Bold", 11)
    c.drawString(430, y, "Total")
    c.drawString(520, y, f"RM {data['amount']:,.2f}")
    y -= 60
    c.setFont("Helvetica-Bold", 10)
    c.drawString(48, y, "From")
    c.drawString(320, y, "To")
    c.setFont("Helvetica", 10)
    c.drawString(48, y - 16, company)
    from_lines = [prof["email"], "", prof["address_line_1"], prof["address_line_2"],
                  ", ".join(x for x in (prof["city"], " ".join(x for x in (prof["state"], prof["zip_code"]) if x)) if x)]
    yy = y - 30
    for line in from_lines:
        if line:
            c.drawString(48, yy, line[:60])
        yy -= 14
    c.drawString(320, y - 16, data["customer"])
    if inv.party and inv.party.email:
        c.drawString(320, y - 30, inv.party.email)
    c.showPage()
    c.save()
    return Response(buf.getvalue(), media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="Invoice {inv.number}.pdf"'})


# GraphQL: see gql/books.py
def return_invoice_to_draft(inv_id: int, db: Session = Depends(get_db), by: str = "Kira"):
    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not inv:
        raise HTTPException(404, "Invoice not found")
    if inv.status not in ("approved", "sent"):
        raise HTTPException(400, "Only Approved or Sent invoices can return to Draft.")
    if inv.journal_entry_id is not None and is_locked(db, inv.issue_date):
        raise HTTPException(409, f"{inv.issue_date:%B %Y} is locked. Reopen it from the Checklist first.")
    je_id = inv.journal_entry_id
    inv.journal_entry_id = None
    db.flush()
    delete_entry(db, je_id)
    inv.status = "draft"
    _append_invoice_activity(inv, "reopened", by, "Returned to Draft")
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    return _serialize_invoice(inv, accts, _today(db), db)


# GraphQL: see gql/books.py
def void_invoice(
    inv_id: int,
    void_date: DateType | None = None,
    void_reason: str = "",
    db: Session = Depends(get_db),
    by: str = "Kira",
):
    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not inv:
        raise HTTPException(404, "Invoice not found")
    if inv.status == "paid":
        raise HTTPException(400, "Paid invoices cannot be voided.")
    if inv.status == "voided":
        accts = {a.id: a for a in db.scalars(select(Account))}
        return _serialize_invoice(inv, accts, _today(db), db)
    void_dt = void_date or _today(db)
    if inv.journal_entry_id is not None and is_locked(db, inv.issue_date):
        raise HTTPException(409, f"{inv.issue_date:%B %Y} is locked. Reopen it from the Checklist to void this invoice.")
    if is_locked(db, void_dt):
        raise HTTPException(409, f"{void_dt:%B %Y} is locked. Choose an open void date.")
    je_id = inv.journal_entry_id
    inv.journal_entry_id = None
    db.flush()
    delete_entry(db, je_id)
    reason = (void_reason or "").strip()[:300]
    inv.status = "voided"
    inv.void_date = void_dt
    inv.void_reason = reason
    detail = f"Voided invoice on {void_dt.isoformat()}" + (f" ({reason})" if reason else "")
    _append_invoice_activity(inv, "voided", by, detail)
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    return _serialize_invoice(inv, accts, _today(db), db)


# GraphQL: see gql/books.py
def duplicate_invoice(inv_id: int, db: Session = Depends(get_db), by: str = "Kira"):
    src = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not src:
        raise HTTPException(404, "Invoice not found")
    today = _today(db)
    term_days = max(0, (src.due_date - src.issue_date).days)
    clone = Invoice(
        number=_next_invoice_number(db),
        party_id=src.party_id,
        issue_date=today,
        due_date=today + timedelta(days=term_days),
        amount_cents=src.amount_cents,
        revenue_account_id=src.revenue_account_id,
        status="draft",
        memo=src.memo,
        reference=src.reference,
        lines=src.lines,
        discount_cents=src.discount_cents,
        discount_label=src.discount_label,
    )
    _append_invoice_activity(clone, "created", by, f"Duplicated from {src.number}")
    db.add(clone)
    db.commit()
    clone = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == clone.id))
    accts = {a.id: a for a in db.scalars(select(Account))}
    return _serialize_invoice(clone, accts, today, db)


# GraphQL: see gql/books.py
def add_invoice_comment(inv_id: int, body: CategoryCommentIn, request: Request, db: Session = Depends(get_db)):
    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not inv:
        raise HTTPException(404, "Invoice not found")
    text = body.text.strip()
    if not text:
        raise HTTPException(400, "Write a comment first.")
    _append_invoice_activity(inv, "comment", request.state.user.name, text)
    db.commit()
    accts = {a.id: a for a in db.scalars(select(Account))}
    return _serialize_invoice(inv, accts, _today(db), db)


# GraphQL: see gql/books.py
def delete_invoice(inv_id: int, db: Session = Depends(get_db)):
    inv = db.get(Invoice, inv_id)
    if not inv:
        raise HTTPException(404, "Invoice not found")
    if inv.status == "paid":
        raise HTTPException(400, "Paid invoices cannot be deleted.")
    if inv.journal_entry_id is not None and is_locked(db, inv.issue_date):
        raise HTTPException(409, f"{inv.issue_date:%B %Y} is locked. Reopen it from the Checklist to remove this invoice.")
    je_id = inv.journal_entry_id
    inv.journal_entry_id = None
    db.flush()
    delete_entry(db, je_id)
    db.delete(inv)
    db.commit()
    return {"deleted": inv_id}


# GraphQL: see gql/books.py
def mark_invoice_paid(
    inv_id: int,
    paid_date: DateType | None = None,
    source_account_id: int | None = None,
    reference: str = "",
    db: Session = Depends(get_db),
    by: str = "Kira",
    memo: str = "",
):
    inv = db.scalar(select(Invoice).options(selectinload(Invoice.party)).where(Invoice.id == inv_id))
    if not inv:
        raise HTTPException(404, "Invoice not found")
    if inv.status == "paid":
        return {"status": "already_paid"}
    if inv.status in ("draft", "voided"):
        raise HTTPException(400, "Approve the invoice before recording a payment.")
    ar = settings.ledger_account(db, "invoice", "receivable")
    if inv.status in _INVOICE_POSTED_STATUSES and inv.journal_entry_id is None:
        if is_locked(db, inv.issue_date):
            raise HTTPException(409, f"{inv.issue_date:%B %Y} is locked. Reopen it from the Checklist to post this invoice.")
        rev = db.get(Account, inv.revenue_account_id) or settings.ledger_account(db, "invoice", "income")
        _post_invoice_entry(db, inv, ar, rev, inv.party.name if inv.party else "")
    pay_dt, bank = _resolve_payment_target(db, "invoice", paid_date, source_account_id)
    inv.status = "paid"
    inv.paid_date = pay_dt
    note = (memo or "").strip()[:300]
    _append_invoice_activity(inv, "paid", by, f"Marked as paid on {pay_dt.isoformat()}" + (f" ({note})" if note else ""))
    t = Transaction(
        date=pay_dt,
        raw_description=f"INCOMING WIRE {inv.party.name.upper()} {inv.number}",
        description=inv.party.name,
        memo=f"Payment for {inv.number}",
        reference=(reference or "").strip()[:120],
        amount_cents=inv.amount_cents,
        source_account_id=bank.id,
        party_id=inv.party_id,
        category_account_id=ar.id,
        status="confirmed",
        confidence=1.0,
        ai_source="rule",
        ai_reason=f"Matched to open invoice {inv.number}",
    )
    db.add(t)
    db.flush()
    post_transaction(db, t)
    db.commit()
    return {"status": "paid", "transaction_id": t.id}


# GraphQL: see gql/books.py
def list_bills(db: Session = Depends(get_db)):
    today = _today(db)
    bills = db.scalars(select(Bill).options(selectinload(Bill.party)).order_by(Bill.bill_date.desc())).all()
    return [
        {
            "id": b.id,
            "number": b.number,
            "vendor": b.party.name if b.party else "",
            "party_id": b.party_id,
            "bill_date": b.bill_date.isoformat(),
            "due_date": b.due_date.isoformat(),
            "amount": dollars(b.amount_cents),
            "status": "overdue" if b.status == "open" and b.due_date < today else b.status,
            "paid_date": b.paid_date.isoformat() if b.paid_date else None,
            "memo": b.memo,
            "source": b.source,
            "read": b.source == "upload" and b.read_fields not in ("", "[]"),
            "days_overdue": max((today - b.due_date).days, 0) if b.status not in ("paid", "voided") else 0,
            "void_date": b.void_date.isoformat() if b.void_date else None,
        }
        for b in bills
    ]


class BillCreate(BaseModel):
    vendor_name: str
    number: str
    amount: float
    # Left out, the bill goes to the default expense category chosen in Settings.
    expense_account_code: str | None = None
    due_days: int = 30
    bill_date: DateType | None = None
    memo: str = ""


# GraphQL: see gql/books.py
def create_bill(body: BillCreate, db: Session = Depends(get_db)):
    today = _today(db)
    bill_date = body.bill_date or today
    due = bill_date + timedelta(days=body.due_days)
    if is_locked(db, bill_date):
        raise HTTPException(409, f"{bill_date:%B %Y} is locked. Reopen it from the Checklist to add to it.")
    vendor_name = body.vendor_name.strip()
    if not vendor_name:
        raise HTTPException(400, "Vendor name is required")
    cents = int(round(body.amount * 100))
    if cents <= 0:
        raise HTTPException(400, "Amount must be positive")
    ap = settings.ledger_account(db, "bill", "payable")
    if body.expense_account_code:
        try:
            exp = account_by_code(db, body.expense_account_code)
        except LedgerError as e:
            raise HTTPException(404, str(e)) from None
        _bookable(db, exp.id)
    else:
        exp = settings.ledger_account(db, "bill", "expense")
    party = categorizer.get_or_create_party(db, vendor_name, "vendor")
    b = Bill(
        number=body.number.strip() or f"BILL-{random.randint(1000,9999)}",
        party_id=party.id,
        bill_date=bill_date,
        due_date=due,
        amount_cents=cents,
        expense_account_id=exp.id,
        status="open",
        memo=body.memo,
    )
    db.add(b)
    db.flush()
    je = post_entry(
        db,
        bill_date,
        f"Bill {b.number} — {party.name}",
        "bill",
        [(exp.id, cents, 0, party.id), (ap.id, 0, cents, party.id)],
        b.id,
    )
    b.journal_entry_id = je.id
    db.commit()
    return {"id": b.id, "number": b.number}


# GraphQL: see gql/books.py
def pay_bill(
    bill_id: int,
    paid_date: DateType | None = None,
    source_account_id: int | None = None,
    reference: str = "",
    db: Session = Depends(get_db),
    by: str = "Kira",
    memo: str = "",
):
    b = db.scalar(select(Bill).options(selectinload(Bill.party)).where(Bill.id == bill_id))
    if not b:
        raise HTTPException(404, "Bill not found")
    if b.status == "paid":
        return {"status": "already_paid"}
    if b.status in ("review", "pending_approval"):
        raise HTTPException(400, "Approve the bill before paying it.")
    if b.status == "voided":
        raise HTTPException(400, "A voided bill can't be paid.")
    pay_dt, bank = _resolve_payment_target(db, "bill", paid_date, source_account_id)
    b.status = "paid"
    b.paid_date = pay_dt
    ap = settings.ledger_account(db, "bill", "payable")
    t = Transaction(
        date=pay_dt,
        raw_description=f"ACH DEBIT {b.party.name.upper()} {b.number}",
        description=b.party.name,
        memo=f"Payment for bill {b.number}",
        reference=(reference or "").strip()[:120],
        amount_cents=-b.amount_cents,
        source_account_id=bank.id,
        party_id=b.party_id,
        category_account_id=ap.id,
        status="confirmed",
        confidence=1.0,
        ai_source="rule",
        ai_reason=f"Matched to open bill {b.number}",
    )
    db.add(t)
    db.flush()
    post_transaction(db, t)
    from . import bill_upload as _bu
    note = (memo or "").strip()[:300]
    _bu.log(b, by, "paid", f"Marked as paid on {pay_dt.isoformat()}" + (f" ({note})" if note else ""))
    db.commit()
    return {"status": "paid", "transaction_id": t.id}


# ---------------------------------------------------------------- Journal Entries & Learned Rules
# GraphQL: see gql/books.py
def list_journal(limit: int = 80, source: str | None = None, db: Session = Depends(get_db)):
    accts = {a.id: a for a in db.scalars(select(Account))}
    stmt = select(JournalEntry).options(selectinload(JournalEntry.lines)).order_by(JournalEntry.date.desc(), JournalEntry.id.desc())
    if source and source != "all":
        stmt = stmt.where(JournalEntry.source == source)
    entries = db.scalars(stmt.limit(limit)).all()
    return [
        {
            "id": e.id,
            "date": e.date.isoformat(),
            "memo": e.memo,
            "source": e.source,
            "ref_id": e.ref_id,
            "lines": [
                {
                    "account_id": l.account_id,
                    "account_code": accts[l.account_id].code if l.account_id in accts else "",
                    "account_name": accts[l.account_id].name if l.account_id in accts else "",
                    "debit": dollars(l.debit_cents),
                    "credit": dollars(l.credit_cents),
                }
                for l in e.lines
            ],
        }
        for e in entries
    ]


class JournalLineIn(BaseModel):
    account_id: int
    debit: float = 0
    credit: float = 0
    description: str = Field(default="", max_length=300)
    party_name: str | None = Field(default=None, max_length=160)
    department_id: int | None = None
    location_id: int | None = None


TRANSACTION_KINDS = ("journal", "pay_in", "pay_out", "transfer")


class JournalEntryCreate(BaseModel):
    date: DateType | None = None
    memo: str = Field(default="", max_length=300)
    reference: str = Field(default="", max_length=120)
    kind: str = "journal"
    lines: list[JournalLineIn]


def _bookable(db: Session, account_id: int) -> Account:
    a = db.get(Account, account_id)
    if not a:
        raise HTTPException(404, "Category not found")
    if a.active is False:
        raise HTTPException(400, f"{a.name} is deactivated. Activate it in Categories to book to it.")
    return a


def _manual_party(db: Session, name: str | None, kind: str):
    name = (name or "").strip()
    return categorizer.get_or_create_party(db, name, kind).id if name else None


# GraphQL: see gql/books.py
def create_journal_entry(body: JournalEntryCreate, request: Request, db: Session = Depends(get_db)):
    when = body.date or _today(db)
    if is_locked(db, when):
        raise HTTPException(409, f"{when:%B %Y} is locked. Reopen it from the Checklist to add to it.")
    lines = _entry_lines(db, body)
    je = post_entry(db, when, body.memo.strip(), "manual", [x[:4] for x in lines])
    for line, extra in zip(je.lines, lines):
        line.description, line.department_id, line.location_id = extra[4], extra[5], extra[6]
    je.reference = body.reference.strip()
    je.kind = body.kind
    je.created_by = request.state.user.name
    db.commit()
    return {"id": je.id}


def _manual_entry(db: Session, entry_id: int) -> JournalEntry:
    je = db.get(JournalEntry, entry_id)
    if not je:
        raise HTTPException(404, "Transaction not found")
    if je.source != "manual":
        raise HTTPException(400, "Only transactions added by hand can be changed here.")
    if is_locked(db, je.date):
        raise HTTPException(409, f"{je.date:%B %Y} is locked. Reopen it from the Checklist to change it.")
    return je


class JournalLineUpdate(BaseModel):
    account_id: int | None = None
    party_name: str | None = Field(default=None, max_length=160)
    department_id: int | None = None
    location_id: int | None = None


# GraphQL: see gql/books.py
def update_journal_line(line_id: int, body: JournalLineUpdate, db: Session = Depends(get_db)):
    _change_journal_line(db, line_id, body)
    db.commit()
    return {"ok": True}


def _change_journal_line(db: Session, line_id: int, body: JournalLineUpdate) -> None:
    """One line's change, not yet committed."""
    line = db.get(JournalLine, line_id)
    if not line:
        raise HTTPException(404, "Line not found")
    _manual_entry(db, line.entry_id)
    if body.account_id is not None:
        line.account_id = _bookable(db, body.account_id).id
    if body.party_name is not None:
        line.party_id = _manual_party(db, body.party_name, "customer" if line.credit_cents and not line.debit_cents else "vendor")
    for field, kind in (("department_id", "department"), ("location_id", "location")):
        if field in body.model_fields_set:
            value = getattr(body, field)
            setattr(line, field, _taggable(db, value, kind, {getattr(line, field)}).id if value is not None else None)


def _entry_json(db: Session, je: JournalEntry) -> dict:
    accts = {a.id: a for a in db.scalars(select(Account))}
    party_ids = {l.party_id for l in je.lines if l.party_id}
    parties = {p.id: p.name for p in db.scalars(select(Party).where(Party.id.in_(party_ids)))} if party_ids else {}
    return {
        "id": je.id,
        "date": je.date.isoformat(),
        "memo": je.memo,
        "reference": je.reference or "",
        "kind": je.kind or "journal",
        "source": je.source,
        "created_by": je.created_by or "",
        "locked": is_locked(db, je.date),
        "lines": [
            {
                "id": l.id,
                "account_id": l.account_id,
                "account_name": accts[l.account_id].name if l.account_id in accts else "",
                "debit": dollars(l.debit_cents),
                "credit": dollars(l.credit_cents),
                "description": l.description or "",
                "party": parties.get(l.party_id),
                "department_id": l.department_id,
                "location_id": l.location_id,
            }
            for l in sorted(je.lines, key=lambda x: x.id)
        ],
    }


# GraphQL: see gql/books.py
def list_manual_entries(start: date, end: date, db: Session = Depends(get_db)):
    """Entries made by hand in a period, newest first, with their lines: the ledger lists them beside bank transactions."""
    rows = db.scalars(
        select(JournalEntry)
        .options(selectinload(JournalEntry.lines))
        .where(JournalEntry.source == "manual", JournalEntry.date >= start, JournalEntry.date <= end)
        .order_by(JournalEntry.date.desc(), JournalEntry.id.desc())
    ).all()
    return [_entry_json(db, je) for je in rows]


# GraphQL: see gql/books.py
def get_journal_entry(entry_id: int, db: Session = Depends(get_db)):
    je = db.get(JournalEntry, entry_id)
    if not je:
        raise HTTPException(404, "Transaction not found")
    return _entry_json(db, je)


def _entry_lines(db: Session, body: "JournalEntryCreate", kept=()) -> list[tuple]:
    if body.kind not in TRANSACTION_KINDS:
        raise HTTPException(400, "Choose Journal, Pay In, Pay Out or Transfer.")
    out = []
    for l in body.lines:
        if not (l.debit or l.credit):
            continue
        if l.debit < 0 or l.credit < 0:
            raise HTTPException(400, "Amounts can't be negative.")
        _bookable(db, l.account_id)
        kind = "customer" if l.credit and not l.debit else "vendor"
        dept = _taggable(db, l.department_id, "department", kept).id if l.department_id else None
        loc = _taggable(db, l.location_id, "location", kept).id if l.location_id else None
        out.append((l.account_id, int(round(l.debit * 100)), int(round(l.credit * 100)),
                    _manual_party(db, l.party_name, kind), l.description.strip(), dept, loc))
    if not out:
        raise HTTPException(400, "Enter an amount.")
    if sum(x[1] for x in out) != sum(x[2] for x in out):
        raise HTTPException(400, "Debits and credits must add up to the same amount.")
    return out


# GraphQL: see gql/books.py
def replace_journal_entry(entry_id: int, body: JournalEntryCreate, db: Session = Depends(get_db)):
    """Saves an edited hand-made transaction: its details and all of its lines."""
    je = _manual_entry(db, entry_id)
    when = body.date or je.date
    if is_locked(db, when):
        raise HTTPException(409, f"{when:%B %Y} is locked. Reopen it from the Checklist to move a transaction into it.")
    lines = _entry_lines(db, body, {x for l in je.lines for x in (l.department_id, l.location_id) if x})
    for old_line in list(je.lines):
        je.lines.remove(old_line)
    db.flush()
    je.date, je.memo, je.reference, je.kind = when, body.memo.strip()[:300], body.reference.strip(), body.kind
    for acct_id, d, c, party_id, desc, dept, loc in lines:
        je.lines.append(JournalLine(account_id=acct_id, debit_cents=d, credit_cents=c, party_id=party_id,
                                    description=desc, department_id=dept, location_id=loc))
    db.commit()
    db.refresh(je)
    return _entry_json(db, je)


def _copy_entry(db: Session, je: JournalEntry, when, memo: str, swap: bool, who: str) -> JournalEntry:
    if is_locked(db, when):
        raise HTTPException(409, f"{when:%B %Y} is locked. Reopen it from the Checklist to add to it.")
    for l in je.lines:
        _bookable(db, l.account_id)
    copy = JournalEntry(date=when, memo=memo[:300], source="manual", reference=je.reference or "",
                        kind=je.kind or "journal", created_by=who)
    for l in sorted(je.lines, key=lambda x: x.id):
        copy.lines.append(JournalLine(
            account_id=l.account_id, party_id=l.party_id, description=l.description or "",
            department_id=l.department_id, location_id=l.location_id,
            debit_cents=l.credit_cents if swap else l.debit_cents,
            credit_cents=l.debit_cents if swap else l.credit_cents,
        ))
    db.add(copy)
    db.commit()
    return copy


# GraphQL: see gql/books.py
def duplicate_journal_entry(entry_id: int, request: Request, db: Session = Depends(get_db)):
    je = db.get(JournalEntry, entry_id)
    if not je or je.source != "manual":
        raise HTTPException(404, "Only transactions added by hand can be copied here.")
    return {"id": _copy_entry(db, je, je.date, je.memo, False, request.state.user.name).id}


# GraphQL: see gql/books.py
def reverse_journal_entry(entry_id: int, request: Request, db: Session = Depends(get_db)):
    """Books the same lines the other way round, today, so the two cancel out."""
    je = db.get(JournalEntry, entry_id)
    if not je or je.source != "manual":
        raise HTTPException(404, "Only transactions added by hand can be reversed here.")
    memo = f"Reversal of {je.memo}" if je.memo else f"Reversal of the {je.date:%b %d, %Y} transaction"
    return {"id": _copy_entry(db, je, _today(db), memo, True, request.state.user.name).id}


# GraphQL: see gql/books.py
def list_journal_comments(entry_id: int, db: Session = Depends(get_db)):
    if not db.get(JournalEntry, entry_id):
        raise HTTPException(404, "Transaction not found")
    rows = db.scalars(select(CategoryComment).where(CategoryComment.category == f"je_{entry_id}").order_by(CategoryComment.id))
    return [{"id": c.id, "by": c.author, "at": c.created_at.isoformat(), "text": c.text} for c in rows]


# GraphQL: see gql/books.py
def add_journal_comment(entry_id: int, body: CategoryCommentIn, request: Request, db: Session = Depends(get_db)):
    if not db.get(JournalEntry, entry_id):
        raise HTTPException(404, "Transaction not found")
    if not body.text.strip():
        raise HTTPException(400, "Write a comment first.")
    c = CategoryComment(category=f"je_{entry_id}", author=request.state.user.name, text=body.text.strip())
    db.add(c)
    db.commit()
    return {"id": c.id, "by": c.author, "at": c.created_at.isoformat(), "text": c.text}


# GraphQL: see gql/books.py
def delete_journal_entry(entry_id: int, db: Session = Depends(get_db)):
    je = _manual_entry(db, entry_id)
    db.delete(je)
    db.commit()
    return {"deleted": entry_id}


def _serialize_rule(r: Rule, accts: dict[int, Account], parties: dict[int, Party]) -> dict[str, Any]:
    return {
        "id": r.id,
        "pattern": r.pattern,
        "party_id": r.party_id,
        "party": parties[r.party_id].name if r.party_id in parties else None,
        "account": {"id": r.account_id, "code": accts[r.account_id].code, "name": accts[r.account_id].name} if r.account_id in accts else None,
        "hits": r.hits,
    }


def _resolve_rule_party(db: Session, party_id: int | None, party_name_val: str | None) -> int | None:
    if party_id is not None:
        p = db.get(Party, party_id)
        if not p:
            raise HTTPException(404, "Party not found")
        return p.id
    if party_name_val is not None:
        cleaned = party_name_val.strip()
        if not cleaned:
            return None
        return categorizer.get_or_create_party(db, cleaned, "vendor").id
    return None


class RuleCreate(BaseModel):
    pattern: str
    account_id: int
    party_id: int | None = None
    party_name: str | None = None


class RuleUpdate(BaseModel):
    pattern: str | None = None
    account_id: int | None = None
    party_id: int | None = None
    party_name: str | None = None


# GraphQL: see gql/books.py
def list_rules(db: Session = Depends(get_db)):
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    rules = db.scalars(select(Rule).order_by(Rule.id.desc())).all()
    return [_serialize_rule(r, accts, parties) for r in rules]


# GraphQL: see gql/books.py
def create_rule(body: RuleCreate, db: Session = Depends(get_db)):
    raw_pat = body.pattern.strip()
    if not raw_pat:
        raise HTTPException(400, "Rule pattern is required")
    pat = fingerprint(raw_pat) or raw_pat.upper()
    acct = _bookable(db, body.account_id)
    pid = _resolve_rule_party(db, body.party_id, body.party_name)
    r = Rule(pattern=pat[:160], party_id=pid, account_id=acct.id)
    db.add(r)
    db.commit()
    db.refresh(r)
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    return _serialize_rule(r, accts, parties)


# GraphQL: see gql/books.py
def update_rule(rule_id: int, body: RuleUpdate, db: Session = Depends(get_db)):
    r = db.get(Rule, rule_id)
    if not r:
        raise HTTPException(404, "Rule not found")
    if body.pattern is not None:
        raw_pat = body.pattern.strip()
        if not raw_pat:
            raise HTTPException(400, "Rule pattern is required")
        r.pattern = (fingerprint(raw_pat) or raw_pat.upper())[:160]
    if body.account_id is not None:
        r.account_id = _bookable(db, body.account_id).id
    if "party_id" in body.model_fields_set or "party_name" in body.model_fields_set:
        r.party_id = _resolve_rule_party(db, body.party_id, body.party_name)
    db.commit()
    db.refresh(r)
    accts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    return _serialize_rule(r, accts, parties)


# GraphQL: see gql/books.py
def apply_rule(rule_id: int, db: Session = Depends(get_db)):
    r = db.get(Rule, rule_id)
    if not r:
        raise HTTPException(404, "Rule not found")
    acct = _bookable(db, r.account_id)
    locked = locked_months(db)
    pending = db.scalars(select(Transaction).where(Transaction.status != "confirmed")).all()
    applied = 0
    skipped_locked = 0
    pat_upper = (r.pattern or "").upper()
    for t in pending:
        if t.source_account_id == r.account_id:
            continue
        matched = bool(r.party_id and t.party_id == r.party_id)
        if not matched and pat_upper:
            fp = fingerprint(t.raw_description)
            matched = (
                pat_upper in fp
                or pat_upper in (t.raw_description or "").upper()
                or pat_upper in (t.description or "").upper()
            )
        if not matched:
            continue
        if month_key(t.date) in locked:
            skipped_locked += 1
            continue
        party = db.get(Party, t.party_id) if t.party_id else (db.get(Party, r.party_id) if r.party_id else None)
        t.splits = "[]"
        categorizer.apply(
            db,
            t,
            categorizer.Suggestion(
                r.account_id,
                party,
                0.99,
                "rule",
                f'Applied rule "{r.pattern}" → {acct.name}',
            ),
        )
        applied += 1
    if applied:
        r.hits += applied
    db.commit()
    return {"applied": applied, "skipped_locked": skipped_locked}


# GraphQL: see gql/books.py
def delete_rule(rule_id: int, db: Session = Depends(get_db)):
    r = db.get(Rule, rule_id)
    if r:
        db.delete(r)
        db.commit()
    return {"deleted": True}


# ---------------------------------------------------------------- Ask Kira (Conversational AI) & Kira GraphQL Layer
class AskRequest(BaseModel):
    question: str = ""
    history: list[dict[str, str]] | None = None
    threadId: str | None = None
    viewKey: dict[str, Any] | None = None
    qaResponses: list[dict[str, Any]] | None = None


class GraphQLRequest(BaseModel):
    query: str = ""
    operationName: str | None = None
    variables: dict[str, Any] | None = None


# GraphQL: see gql/statements.py
def ask_kira(body: AskRequest, db: Session = Depends(get_db)):
    return graphql_schema.build_assistant_turn(
        db,
        question=body.question,
        history=body.history,
        thread_id=body.threadId,
        view_key=body.viewKey,
        qa_responses=body.qaResponses,
    )


# The earlier operation-name dispatcher. It isn't GraphQL (it ignores the query text), so it
# moved off /api/graphql when the real schema arrived, and it now needs a signed-in user.
@app.post("/api/kira-operations")
def kira_graphql_endpoint(body: GraphQLRequest, request: Request, db: Session = Depends(get_db)):
    user = getattr(request.state, "user", None)
    return graphql_schema.execute_kira_graphql(
        db,
        query=body.query,
        operation_name=body.operationName,
        variables=body.variables,
        user=user,
    )


# GraphQL: see gql/statements.py
def get_object_entities(db: Session = Depends(get_db)):
    return graphql_schema.build_object_entities(db, include_all_categories=True, include_all_parties=True)


@app.get("/api/quality-checks")
def list_quality_checks(db: Session = Depends(get_db)):
    res = graphql_schema.execute_kira_graphql(db, query="query ListQualityCheckGroups { listQualityCheckGroups }", operation_name="ListQualityCheckGroups")
    return res["data"]["listQualityCheckGroups"]


@app.patch("/api/quality-checks/{check_id}")
def patch_quality_check(check_id: str, body: dict[str, Any], db: Session = Depends(get_db)):
    return graphql_schema.update_quality_check(
        db,
        check_id,
        enabled=body.get("enabled"),
        name=body.get("name"),
        description=body.get("description"),
    )


@app.post("/api/quality-checks/{check_id}/instructions")
def update_quality_check_instruction(check_id: str, body: dict[str, Any], db: Session = Depends(get_db)):
    instr = str(body.get("userInstruction") or "")
    name = body.get("name")
    return graphql_schema.save_quality_check_instruction(db, check_id, instr, name=name)


@app.post("/api/quality-checks/{check_id}/reset")
def reset_quality_check(check_id: str, db: Session = Depends(get_db)):
    return graphql_schema.reset_quality_check_instruction(db, check_id)


@app.post("/api/quality-checks/{check_id}/dry-run")
def dry_run_quality_check(check_id: str, body: dict[str, Any] | None = None, db: Session = Depends(get_db)):
    instr = (body or {}).get("userInstruction")
    return graphql_schema.run_quality_check_dry_run(db, check_id, instr)


@app.get("/api/reconciliation-flags")
def list_reconciliation_flags(db: Session = Depends(get_db)):
    return graphql_schema.compute_reconciliation_flags(db)


@app.post("/api/reconciliation-flags/{flag_id}/resolve")
def resolve_reconciliation_flag(flag_id: str, body: dict[str, Any] | None = None, db: Session = Depends(get_db)):
    res_type = str((body or {}).get("resolutionType") or "Resolved")
    return graphql_schema.resolve_reconciliation_flag(db, flag_id, res_type)


@app.get("/api/parties/merge-candidates")
def get_party_merge_candidates(kind: str = "vendor", db: Session = Depends(get_db)):
    return graphql_schema.compute_party_merge_candidates(db, kind)


@app.post("/api/parties/merge")
def post_party_merge(body: dict[str, Any], db: Session = Depends(get_db)):
    primary_id = int(body.get("primaryPartyId") or body.get("primaryId") or 0)
    secondary_ids = [int(x) for x in (body.get("secondaryPartyIds") or body.get("secondaryIds") or [])]
    group_id = body.get("groupId")
    try:
        return graphql_schema.merge_parties(db, primary_id, secondary_ids, group_id)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/api/parties/1099-readiness")
def get_party_1099_readiness(tax_year: int = 2026, db: Session = Depends(get_db)):
    return graphql_schema.compute_party_1099_readiness(db, tax_year)


@app.post("/api/parties/{party_id}/request-w9")
def post_request_party_w9(party_id: int, body: dict[str, Any] | None = None, db: Session = Depends(get_db)):
    email = (body or {}).get("email")
    try:
        return graphql_schema.request_party_w9(db, party_id, email)
    except ValueError as e:
        raise HTTPException(404, str(e))


@app.post("/api/parties")
def create_new_party(body: dict[str, Any], db: Session = Depends(get_db)):
    name = str(body.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "Party name is required")
    kind = str(body.get("kind") or "vendor").strip().lower()
    email = str(body.get("email") or "").strip()
    party = categorizer.get_or_create_party(db, name, kind)
    if email:
        party.email = email
    db.commit()
    db.refresh(party)
    return {
        "id": party.id,
        "name": party.name,
        "kind": party.kind,
        "email": party.email or "",
        "color": party.color,
        "transaction_count": 0,
        "total_volume": 0.0,
        "net_amount": 0.0,
        "last_date": None,
    }


@app.get("/api/insights")
def list_live_insights(year: int = 2026, interval: str = "Month", index: int = 9, db: Session = Depends(get_db)):
    return graphql_schema.compute_kira_insights(db, {"year": year, "interval": interval, "index": index})


@app.get("/api/ai/status")
def get_ai_pipeline_status(db: Session = Depends(get_db)):
    """Live telemetry for Kira's 6-stage Kira-compatible AGL AI pipeline."""
    return categorizer.pipeline_status(db)


@app.get("/api/ai/activity")
def get_ai_recent_activity(db: Session = Depends(get_db)):
    """Live autonomous agent activity feed for Ask Kira → Recent Activity."""
    items: list[dict[str, str]] = []
    # 1. Recent AI-categorized transactions
    recent_txns = db.scalars(
        select(Transaction)
        .where(Transaction.ai_source.in_(("rule", "memory", "vector", "ml", "network", "llm", "connect")))
        .order_by(Transaction.date.desc(), Transaction.id.desc())
        .limit(12)
    ).all()
    if recent_txns:
        top_names = ", ".join(dict.fromkeys((t.description or t.raw_description)[:28] for t in recent_txns[:4]))
        avg_conf = round(sum(float(t.confidence or 0.0) for t in recent_txns[:4]) / min(4, len(recent_txns)) * 100)
        sources = sorted({t.ai_source for t in recent_txns[:4]})
        items.append({
            "time": recent_txns[0].date.strftime("%b %d"),
            "action": f"Auto-classified {len(recent_txns)} transactions via AGL ({', '.join(sources)})",
            "detail": top_names,
            "confidence": f"{avg_conf}%",
        })
    # 2. Recent reconciliations
    from .models import Reconciliation
    recs = db.scalars(select(Reconciliation).order_by(Reconciliation.id.desc()).limit(2)).all()
    accts = {a.id: a.name for a in db.scalars(select(Account))}
    for rec in recs:
        acct_name = accts.get(rec.account_id, f"Account #{rec.account_id}")
        rec_state = (rec.state or "draft")
        items.append({
            "time": rec.month,
            "action": f"{rec_state.replace('_', ' ').title()} reconciliation for {acct_name}",
            "detail": f"Period {rec.month}",
            "confidence": "100%" if rec_state == "finalized" else "Draft",
        })
    # 3. Active Book & Review guardrails
    from . import review_checks as _rc
    today = _today(db)
    flagged = _rc.items(db, today)
    if flagged:
        top = flagged[0]
        items.append({
            "time": top["date"],
            "action": f"Flagged {len(flagged)} Book & Review guardrail item{'s' if len(flagged) != 1 else ''}",
            "detail": f"{top['check_title']}: {top['reason']}",
            "confidence": "Guardrail",
        })
    # 4. Top proactive anomaly
    proactive = insights.insights(db, today)
    if proactive:
        p0 = proactive[0]
        items.append({
            "time": "Live",
            "action": p0["title"],
            "detail": p0["detail"],
            "confidence": p0["severity"].title(),
        })
    return items[:8]


@app.get("/api/budgets")
def get_budgets(db: Session = Depends(get_db)):
    return graphql_schema.list_kira_budgets(db)


@app.post("/api/budgets")
def create_budget(body: dict[str, Any], db: Session = Depends(get_db)):
    return graphql_schema.save_kira_budget(db, body)


@app.get("/api/audit-log")
def get_audit_log(db: Session = Depends(get_db)):
    return graphql_schema.list_kira_audit_log(db)


@app.get("/api/products-services")
def get_products_services(db: Session = Depends(get_db)):
    from . import catalog
    return catalog.legacy_products(db)


@app.post("/api/products-services")
def post_products_services(body: dict[str, Any], request: Request, db: Session = Depends(get_db)):
    """The invoice page's quick "new product": a Basic item with a sell price and income category."""
    from . import catalog
    try:
        item = catalog.save_item(db, {
            "name": body.get("name"), "active": True,
            "variants": [{"sell_price": body.get("unitPrice") or body.get("price") or 0, "income_account_id": body.get("category_id")}],
        }, getattr(getattr(request.state, "user", None), "name", "Kira"))
    except catalog.CatalogRefused as err:
        raise HTTPException(400, str(err)) from None
    return next(p for p in catalog.legacy_products(db) if p["id"] == item["id"])


@app.get("/api/discounts")
def get_discounts(db: Session = Depends(get_db)):
    from . import catalog
    return catalog.legacy_discounts(db)


@app.post("/api/discounts")
def post_discounts(body: dict[str, Any], request: Request, db: Session = Depends(get_db)):
    from . import catalog
    kind = "fixed" if str(body.get("discountType") or "").lower().startswith("fix") else "percentage"
    try:
        d = catalog.save_discount(db, {"name": body.get("name"), "kind": kind,
                                       "percent": body.get("rate") if kind == "percentage" else 0,
                                       "amount": body.get("rate") if kind == "fixed" else 0, "active": True},
                                  getattr(getattr(request.state, "user", None), "name", "Kira"))
    except catalog.CatalogRefused as err:
        raise HTTPException(400, str(err)) from None
    return next(x for x in catalog.legacy_discounts(db) if x["id"] == d["id"])


# The GraphQL API. It sits under /api so the sign-in check covers it.
from .gql import router as graphql_router  # noqa: E402

app.include_router(graphql_router)

# Kira-compatible Connect API (/v1/*, /v1/openapi.json, /llms.txt) and Read+Write MCP Server (/mcp).
from . import connect_api as _connect_api  # noqa: E402
from . import mcp_server as _mcp_server  # noqa: E402

app.include_router(_connect_api.router)
app.include_router(_connect_api.docs_router)
app.include_router(_mcp_server.router)


# ---------------------------------------------------------------- Ledger ⋮: Download CSV and Download Financial Package…
def _export_range(start: str, end: str) -> tuple[date, date]:
    try:
        s, e = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError:
        raise HTTPException(400, "Choose a period.") from None
    if e < s:
        raise HTTPException(400, "The period's end is before its start.")
    return s, e


@app.get("/api/ledger/export.csv")
def ledger_csv_download(start: str, end: str, account_id: int | None = None, db: Session = Depends(get_db)):
    """Kira' Download CSV: every posted line in the period, or (Banks & Cards' account ⋮) one account's lines."""
    from . import ledger_export

    s, e = _export_range(start, end)
    if account_id is None:
        body = ledger_export.ledger_csv(db, s, e).encode("utf-8-sig")
        name = vault.safe_download_name(ledger_export.ledger_filename(s, e))
    else:
        try:
            body = ledger_export.account_csv(db, account_id, s, e).encode("utf-8-sig")
        except ValueError as exc:
            raise HTTPException(404, str(exc)) from None
        name = vault.safe_download_name(ledger_export.account_filename(db, s, e))
    return Response(body, media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.get("/api/ledger/financial-package")
def financial_package_download(start: str, end: str, format: str = "pdf", parts: str = "", db: Session = Depends(get_db)):
    """Kira' Download Financial Package…: the chosen reports for the period, as one PDF or one Excel workbook."""
    from . import ledger_export

    s, e = _export_range(start, end)
    try:
        body, name, ctype = ledger_export.package(db, s, e, [p for p in parts.split(",") if p], format)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
    return Response(body, media_type=ctype, headers={"Content-Disposition": f'attachment; filename="{vault.safe_download_name(name)}"'})


# Serve built frontend bundle at / if present
import os as _os
from fastapi.responses import FileResponse as _FileResponse
from fastapi.staticfiles import StaticFiles as _StaticFiles

# KIRA_DIST points at another build of the frontend, for trying one out beside the live site.
_DIST = _os.path.realpath(
    _os.getenv("KIRA_DIST")
    or _os.path.join(_os.path.dirname(_os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))), "frontend", "dist")
)
if _os.path.isdir(_DIST):
    app.mount("/assets", _StaticFiles(directory=_os.path.join(_DIST, "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str):
        """Serve built files; every other page URL gets the app, which routes it client-side."""
        if full_path == "api" or full_path.startswith("api/") or full_path == "v1" or full_path.startswith("v1/") or full_path == "mcp" or full_path.startswith("mcp/"):
            raise HTTPException(404, "Not found")
        candidate = _os.path.realpath(_os.path.join(_DIST, full_path))
        if full_path and candidate.startswith(_DIST + _os.sep) and _os.path.isfile(candidate):
            return _FileResponse(candidate)
        # Missing files such as robots.txt or sitemap.xml are real 404s, not the app page.
        if "." in full_path.rsplit("/", 1)[-1]:
            raise HTTPException(404, "Not found")
        return _FileResponse(_os.path.join(_DIST, "index.html"), headers={"X-Robots-Tag": "noindex", "Cache-Control": "no-cache"})


