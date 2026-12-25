"""Kira' Schedules (Accounting → Schedules), only for a business working with an accounting firm (read from Kira'
SchedulesApplication, its ScheduleFields / ScheduleEvent / ReadScheduleDefaults / ListScheduleSnapshots operations and
the live demo client, 2026-11-20).

A schedule is built from a purchase transaction:
  - Fixed Asset ("A long-term resource depreciated over its useful life."): Purchased → Placed Into Service → (Disposed).
    Straight line over a length in months, less any salvage value: Dr Depreciation Expense / Cr Accumulated Depreciation.
  - Prepaid Expense ("Payment made now for a value received over time."): Purchased → Activated.
    Straight line over the service period: Dr the expense (Insurance, Rent, …) / Cr the prepaid account.
Each month-end from the start month gets an equal amount; the last one takes the rounding (Kira: $1,046.50 over 12
months is 11 × $87.21 and $87.19). Entries are journal entries with source "schedule" and ref_id = the schedule; editing
re-posts only the entries that change, so closed months stay as they are (the period lock refuses anything else).
Disposing of an asset stops depreciation from the disposal month and books the disposal: Dr Cash (proceeds), Dr
Accumulated Depreciation, Cr the asset, and the difference to the gain/loss category.
"""
from __future__ import annotations

import calendar
import json
import re
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from . import platform
from .db import get_db
from .ledger import post_entry, post_transaction
from .models import Account, JournalEntry, Party, Schedule, Transaction

router = APIRouter(prefix="/api/schedules", tags=["schedules"])

KINDS = {
    "fixed_asset": {"label": "Fixed Asset", "plural": "Fixed Assets", "description": "A long-term resource depreciated over its useful life."},
    "prepaid_expense": {"label": "Prepaid Expense", "plural": "Prepaids", "description": "Payment made now for a value received over time."},
}
# Kira' specializations and their defaults (ReadScheduleDefaults): length in months and the category it books to.
FIXED_ASSET_TYPES = [
    ("Company Car", 60, ""), ("Computer", 60, "Computer Assets"), ("Copier", 60, ""), ("Cubicle", 84, "Furniture & Fixtures"),
    ("Delivery Van", 60, ""), ("Desk", 84, "Furniture & Fixtures"), ("Furniture", 84, "Furniture & Fixtures"),
    ("Leased Space Build-Out", 180, ""), ("Monitor", 60, "Computer Assets"), ("Office Chair", 84, "Furniture & Fixtures"),
    ("Phone System", 60, ""), ("Printer", 60, ""), ("Projector", 60, "Computer Assets"), ("Server", 60, "Computer Assets"),
    ("Shelving", 84, "Furniture & Fixtures"), ("Something Else…", 60, ""),
]
PREPAID_TYPES = [("Insurance", 12, "Insurance"), ("Rent", 12, "Rent"), ("Software", 12, "Business Applications & Software"), ("Something Else…", 12, "")]
ICONS = {"Company Car": "car", "Computer": "laptop", "Copier": "printer", "Cubicle": "building", "Delivery Van": "truck", "Desk": "desk",
         "Furniture": "sofa", "Leased Space Build-Out": "building", "Monitor": "monitor", "Office Chair": "chair", "Phone System": "phone",
         "Printer": "printer", "Projector": "projector", "Server": "server", "Shelving": "box", "Insurance": "shield", "Rent": "building",
         "Software": "laptop", "Something Else…": "box"}
MAX_MONTHS = 600


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _who(request: Request) -> str:
    ident = getattr(request.state, "identity", None)
    user = getattr(request.state, "user", None)
    if ident is not None:
        return (" ".join(x for x in (ident.first_name, ident.last_name) if x) or ident.email).strip()
    return getattr(user, "name", "") or "Someone"


def require_firm(request: Request) -> None:
    """Kira only shows Schedules on a business that works with an accounting firm."""
    slug = getattr(request.state, "legal_entity", "") or ""
    with platform.PlatformSessionLocal() as pdb:
        le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == slug)) if slug else None
        if le is None or platform.firm_of(pdb, le) is None:
            raise HTTPException(404, "Schedules are available on businesses that work with an accounting firm.")


# ---- dates and amounts ---------------------------------------------------------------------------------------------

def month_end(d: date) -> date:
    return date(d.year, d.month, calendar.monthrange(d.year, d.month)[1])


def add_months(d: date, n: int) -> date:
    m = d.month - 1 + n
    y = d.year + m // 12
    m = m % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def month_key(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def split_evenly(total: int, n: int) -> list[int]:
    """Equal monthly cents, rounded half up; the last month takes what's left (Kira)."""
    if n <= 0:
        return []
    each = int((abs(total) * 2 + n) // (2 * n)) * (1 if total >= 0 else -1)
    return [each] * (n - 1) + [total - each * (n - 1)]


def _iso(d: date | None) -> str | None:
    return d.isoformat() if d else None


# ---- the plan: what a schedule posts ---------------------------------------------------------------------------------

class Plan:
    """The entries a schedule posts, worked out from its fields (used for drafts as well as saved schedules)."""

    def __init__(self, s: Schedule):
        self.s = s
        n = max(1, min(int(s.months or 1), MAX_MONTHS))
        base = s.amount_cents - (s.salvage_cents if s.kind == "fixed_asset" else 0)
        first = month_end(s.start_date)
        dates = [month_end(add_months(first, i)) for i in range(n)]
        # Existing depreciation (Kira' cut-over): what's already booked up to the cut-over date isn't posted again;
        # the rest is spread evenly over the months after it.
        self.existing = 0
        cut = s.cutover_date if getattr(s, "existing_cents", 0) and s.cutover_date else None
        if cut is not None:
            self.existing = min(max(s.existing_cents or 0, 0), max(base, 0))
            later = [d for d in dates if d > month_end(cut)]
            amounts = [0] * (n - len(later)) + split_evenly(max(base - self.existing, 0), len(later)) if later else [0] * n
        else:
            amounts = split_evenly(max(base, 0), n)
        self.cutover = cut
        self.periodic: list[tuple[date, int]] = []
        for when, a in zip(dates, amounts):
            if cut is not None and when <= month_end(cut):
                continue
            # Depreciation stops once the asset is gone: nothing for the month it's disposed of or after.
            if s.disposed_on and month_end(when) >= month_end(s.disposed_on):
                break
            self.periodic.append((when, a))
        self.length = n
        self.end_date = month_end(add_months(first, n - 1))

    @property
    def booked(self) -> int:
        """Accumulated depreciation, counting what was booked before the cut-over."""
        return self.existing + sum(a for _, a in self.periodic)

    def entries(self) -> list[dict]:
        s = self.s
        out = []
        verb = "Depreciation" if s.kind == "fixed_asset" else "Amortization"
        credit = s.contra_account_id if s.kind == "fixed_asset" else s.asset_account_id
        for when, a in self.periodic:
            if a and s.expense_account_id and credit:
                out.append({"date": when, "memo": f"{s.name} · {verb}", "kind": "periodic", "amount": a,
                            "lines": [(s.expense_account_id, a, 0, s.party_id), (credit, 0, a, s.party_id)]})
        if s.kind == "fixed_asset" and s.disposed_on and s.gain_loss_account_id and s.contra_account_id:
            acc = self.booked
            proceeds = max(s.proceeds_cents or 0, 0)
            lines = [(s.contra_account_id, acc, 0, s.party_id), (s.asset_account_id, 0, s.amount_cents, s.party_id)]
            if proceeds and s.cash_account_id:
                lines.append((s.cash_account_id, proceeds, 0, s.party_id))
            else:
                proceeds = 0
            gain = proceeds + acc - s.amount_cents
            lines.append((s.gain_loss_account_id, 0, gain, s.party_id) if gain >= 0 else (s.gain_loss_account_id, -gain, 0, s.party_id))
            out.append({"date": s.disposed_on, "memo": f"{s.name} · Disposal", "kind": "disposal", "amount": s.amount_cents, "lines": lines})
        return out

    def remaining(self, as_of: date) -> int:
        """What's still on the books at the end of as_of's month."""
        if self.s.disposed_on and self.s.disposed_on <= month_end(as_of):
            return 0
        before = self.existing if self.cutover and self.cutover <= month_end(as_of) else 0
        return self.s.amount_cents - before - sum(a for d, a in self.periodic if d <= month_end(as_of))

    def months_left(self, as_of: date) -> int:
        if self.s.disposed_on and self.s.disposed_on <= month_end(as_of):
            return 0
        return sum(1 for d, _ in self.periodic if d > month_end(as_of))

    def series(self) -> list[dict]:
        """The remaining balance from the start, after each month-end (Kira' Schedule Details chart)."""
        bal = self.s.amount_cents
        pts = [{"date": self.s.start_date.isoformat(), "balance": bal / 100}]
        if self.cutover:
            bal -= self.existing
            pts.append({"date": self.cutover.isoformat(), "balance": bal / 100})
        for d, a in self.periodic:
            bal -= a
            pts.append({"date": d.isoformat(), "balance": bal / 100})
        if self.s.disposed_on:
            pts.append({"date": self.s.disposed_on.isoformat(), "balance": 0})
        return pts


def _signature(when: date, memo: str, lines) -> tuple:
    return (when, memo, tuple(sorted((a, d, c, p) for a, d, c, p in lines if d or c)))


def sync_entries(db: Session, s: Schedule) -> None:
    """Post what the schedule should, touching only the entries that change (closed months are refused by the lock)."""
    want = {}
    for e in Plan(s).entries():
        want.setdefault(_signature(e["date"], e["memo"], e["lines"]), []).append(e)
    have = db.scalars(select(JournalEntry).where(JournalEntry.source == "schedule", JournalEntry.ref_id == s.id)).all()
    for je in have:
        sig = _signature(je.date, je.memo, [(l.account_id, l.debit_cents, l.credit_cents, l.party_id) for l in je.lines])
        if want.get(sig):
            want[sig].pop()
        else:
            db.delete(je)
    db.flush()
    for items in want.values():
        for e in items:
            je = post_entry(db, e["date"], e["memo"], "schedule", e["lines"], ref_id=s.id)
            je.kind = "journal"
            je.reference = f"Schedule #{s.number}"
    db.flush()


# ---- defaults ------------------------------------------------------------------------------------------------------

def _accounts(db: Session) -> list[Account]:
    return db.scalars(select(Account).where(Account.active.is_(True)).order_by(Account.code)).all()


def _named(accts: list[Account], name: str, type_: str | None = None) -> Account | None:
    name = name.lower()
    return next((a for a in accts if a.name.lower() == name and (type_ is None or a.type == type_)), None)


def is_fixed_asset(a: Account | None) -> bool:
    return bool(a) and a.type == "asset" and (a.subtype == "fixed" or a.detail == "fixed_assets") and not a.name.lower().startswith("accumulated")


def is_prepaid(a: Account | None) -> bool:
    return bool(a) and a.type == "asset" and (a.detail == "prepaid_expenses" or "prepaid" in a.name.lower())


def kind_for(a: Account | None) -> str | None:
    return "fixed_asset" if is_fixed_asset(a) else "prepaid_expense" if is_prepaid(a) else None


def contra_for(accts: list[Account], asset: Account | None) -> Account | None:
    if asset is None:
        return None
    exact = _named(accts, f"Accumulated Depreciation - {asset.name}", "asset")
    if exact:
        return exact
    return next((a for a in accts if a.type == "asset" and a.name.lower().startswith("accumulated depreciation")), None)


def defaults(db: Session, txn: Transaction | None, kind: str, specialization: str) -> dict:
    accts = _accounts(db)
    table = FIXED_ASSET_TYPES if kind == "fixed_asset" else PREPAID_TYPES
    months, booked = next(((m, b) for n, m, b in table if n == specialization), (60 if kind == "fixed_asset" else 12, ""))
    cat = db.get(Account, txn.category_account_id) if txn and txn.category_account_id else None
    if kind == "fixed_asset":
        asset = cat if is_fixed_asset(cat) else (_named(accts, booked, "asset") if booked else None) or _named(accts, "Other Fixed Assets", "asset") \
            or next((a for a in accts if is_fixed_asset(a)), None)
        expense = _named(accts, "Fixed Assets Depreciation", "expense") or next((a for a in accts if a.type == "expense" and a.detail == "depreciation_amortization"), None)
        contra = contra_for(accts, asset)
    else:
        asset = cat if is_prepaid(cat) else _named(accts, "Other Prepaid Expenses", "asset") or next((a for a in accts if is_prepaid(a)), None)
        expense = _named(accts, booked, "expense") if booked else None
        contra = asset
    when = txn.date if txn else date.today()
    return {
        "kind": kind, "specialization": specialization, "name": KINDS[kind]["label"],
        "transaction_id": txn.id if txn else None, "party_id": txn.party_id if txn else None,
        "asset_account_id": asset.id if asset else None, "expense_account_id": expense.id if expense else None,
        "contra_account_id": contra.id if contra else None,
        "amount": abs(txn.amount_cents) / 100 if txn else 0, "purchased_on": when.isoformat(), "start_date": when.isoformat(),
        "months": months, "salvage": 0, "existing_depreciation": 0, "cutover_date": None, "disposed_on": None, "proceeds": 0, "gain_loss_account_id": None, "cash_account_id": None,
        "notes": {},
    }


# ---- what the pages read -------------------------------------------------------------------------------------------

def _acct(a: Account | None) -> dict | None:
    return {"id": a.id, "name": a.name, "code": a.code, "type": a.type, "subtype": a.subtype, "detail": a.detail, "icon": a.icon} if a else None


def _party(p: Party | None) -> dict | None:
    return {"id": p.id, "name": p.name, "kind": p.kind, "color": p.color} if p else None


def _txn(db: Session, t: Transaction | None) -> dict | None:
    if t is None:
        return None
    return {"id": t.id, "date": t.date.isoformat(), "description": t.description or t.raw_description, "raw_description": t.raw_description,
            "amount": t.amount_cents / 100, "party": _party(t.party), "category": _acct(t.category)}


def _row(db: Session, s: Schedule, as_of: date) -> dict:
    p = Plan(s)
    done = p.length - p.months_left(as_of)  # months before a cut-over count as done
    return {
        "id": s.id, "number": s.number, "name": s.name, "kind": s.kind, "specialization": s.specialization,
        "icon": ICONS.get(s.specialization, "box"), "party": _party(db.get(Party, s.party_id) if s.party_id else None),
        "asset_account": _acct(db.get(Account, s.asset_account_id)),
        "expense_account": _acct(db.get(Account, s.expense_account_id) if s.expense_account_id else None),
        "amount": s.amount_cents / 100, "start": s.start_date.isoformat(), "end": p.end_date.isoformat(),
        "months": p.length, "months_left": p.months_left(as_of), "remaining": p.remaining(as_of) / 100,
        "progress": round(done / p.length, 4) if p.length else 1, "disposed_on": _iso(s.disposed_on),
    }


def detail(db: Session, s: Schedule, as_of: date | None = None) -> dict:
    as_of = as_of or date.today()
    p = Plan(s)
    accts = {a.id: a for a in db.scalars(select(Account)).all()}
    party = db.get(Party, s.party_id) if s.party_id else None
    txn = db.get(Transaction, s.transaction_id) if s.transaction_id else None
    out = _row(db, s, as_of)
    notes = json.loads(s.notes or "{}")
    out.update({
        "transaction": _txn(db, txn),
        "contra_account": _acct(accts.get(s.contra_account_id)), "gain_loss_account": _acct(accts.get(s.gain_loss_account_id)),
        "cash_account": _acct(accts.get(s.cash_account_id)),
        "purchased_on": s.purchased_on.isoformat(), "salvage": s.salvage_cents / 100,
        "existing_depreciation": (s.existing_cents or 0) / 100, "cutover_date": _iso(s.cutover_date), "proceeds": s.proceeds_cents / 100, "notes": notes,
        "booked": p.booked / 100, "series": p.series(), "kind_label": KINDS[s.kind]["label"],
        "entries": [{"date": e["date"].isoformat(), "memo": e["memo"], "kind": e["kind"], "amount": e["amount"] / 100,
                     "account": _acct(accts.get(e["lines"][0][0] if e["kind"] == "periodic" else s.gain_loss_account_id)),
                     "party": _party(party)} for e in p.entries()],
        "events": events(s, p, accts, party),
        "activity": json.loads(s.activity or "[]"),
    })
    return out


def _money(c: int) -> str:
    return f"RM {abs(c) / 100:,.2f}" if c >= 0 else f"-RM {abs(c) / 100:,.2f}"


def _long(d: date) -> str:
    return f"{d:%B} {d.day}, {d.year}"


def events(s: Schedule, p: Plan, accts: dict, party: Party | None) -> list[dict]:
    """Kira' Schedule Events cards."""
    asset = accts.get(s.asset_account_id)
    notes = json.loads(s.notes or "{}")
    who = f" from {party.name}" if party else ""
    out = [{"key": "purchased", "title": "Purchased", "date": s.purchased_on.isoformat(),
            "text": f"{asset.name if asset else 'Item'} purchased{who} for {_money(s.amount_cents)}", "note": notes.get("purchased", "")}]
    if s.kind == "fixed_asset":
        out.append({"key": "service", "title": "Placed Into Service", "date": s.start_date.isoformat(),
                    "text": f"Item was placed into service and will depreciate for {p.length} months"
                    + (f", with {_money(p.existing)} already depreciated through {_long(p.cutover)}" if p.cutover else ""), "note": notes.get("service", "")})
    else:
        last = add_months(s.start_date, p.length) - timedelta(days=1)
        out.append({"key": "service", "title": "Activated", "date": s.start_date.isoformat(),
                    "text": f"Service period started for {_money(s.amount_cents)} and will continue until {_long(last)}", "note": notes.get("service", "")})
    if s.disposed_on:
        out.append({"key": "disposed", "title": "Disposed", "date": s.disposed_on.isoformat(),
                    "text": f"Item was disposed of for {_money(s.proceeds_cents)}", "note": notes.get("disposed", "")})
    return out


# ---- the API -------------------------------------------------------------------------------------------------------

class Draft(BaseModel):
    kind: str
    specialization: str = ""
    name: str = ""
    number: int | None = None
    transaction_id: int | None = None
    party_id: int | None = None
    asset_account_id: int | None = None
    expense_account_id: int | None = None
    contra_account_id: int | None = None
    amount: float = 0
    purchased_on: date
    start_date: date
    months: int = 12
    salvage: float = 0
    existing_depreciation: float = 0
    cutover_date: date | None = None
    disposed_on: date | None = None
    proceeds: float = 0
    gain_loss_account_id: int | None = None
    cash_account_id: int | None = None
    notes: dict = {}


def _cents(x: float) -> int:
    return int(round(float(x or 0) * 100))


def _apply(db: Session, s: Schedule, d: Draft) -> None:
    if d.kind not in KINDS:
        raise HTTPException(422, "Choose Fixed Asset or Prepaid Expense.")
    if not 1 <= int(d.months or 0) <= MAX_MONTHS:
        raise HTTPException(422, f"The length must be between 1 and {MAX_MONTHS} months.")
    amount = _cents(d.amount)
    if amount <= 0:
        raise HTTPException(422, "Enter the amount.")
    salvage = _cents(d.salvage) if d.kind == "fixed_asset" else 0
    if not 0 <= salvage < amount:
        raise HTTPException(422, "The salvage value must be less than the amount.")
    accts = {a.id: a for a in _accounts(db)}

    def need(aid: int | None, what: str, ok=lambda a: True) -> int:
        a = accts.get(aid or -1)
        if a is None or not ok(a):
            raise HTTPException(422, f"Choose the {what}.")
        return a.id

    s.kind = d.kind
    s.specialization = d.specialization[:60]
    s.name = (d.name or KINDS[d.kind]["label"]).strip()[:200]
    s.asset_account_id = need(d.asset_account_id, "asset category" if d.kind == "fixed_asset" else "prepaid category", lambda a: a.type == "asset")
    s.expense_account_id = need(d.expense_account_id, "depreciation expense category" if d.kind == "fixed_asset" else "expense category",
                                lambda a: a.type in ("expense", "revenue", "asset", "liability", "equity"))
    s.contra_account_id = need(d.contra_account_id, "accumulated depreciation category", lambda a: a.type == "asset") if d.kind == "fixed_asset" else s.asset_account_id
    s.amount_cents = amount
    s.salvage_cents = salvage
    existing = _cents(d.existing_depreciation)
    if existing and not d.cutover_date:
        raise HTTPException(422, "Say when the existing depreciation was booked up to.")
    if existing and not 0 < existing <= amount - salvage:
        raise HTTPException(422, "The existing depreciation can't be more than the amount less salvage.")
    if existing and d.cutover_date < d.start_date:
        raise HTTPException(422, "The existing depreciation runs from when it was placed into service.")
    s.existing_cents = existing
    s.cutover_date = d.cutover_date if existing else None
    s.purchased_on = d.purchased_on
    s.start_date = d.start_date
    if d.start_date < d.purchased_on:
        raise HTTPException(422, "It can't start before it was purchased.")
    s.months = int(d.months)
    s.party_id = d.party_id if d.party_id and db.get(Party, d.party_id) else None
    if d.kind == "fixed_asset" and d.disposed_on:
        if d.disposed_on < d.start_date:
            raise HTTPException(422, "It can't be disposed of before it was placed into service.")
        s.disposed_on = d.disposed_on
        s.proceeds_cents = max(_cents(d.proceeds), 0)
        s.gain_loss_account_id = need(d.gain_loss_account_id, "gain/loss category")
        s.cash_account_id = need(d.cash_account_id, "cash category", lambda a: a.type in ("asset", "liability")) if s.proceeds_cents else (d.cash_account_id if d.cash_account_id in accts else None)
    else:
        s.disposed_on, s.proceeds_cents, s.gain_loss_account_id, s.cash_account_id = None, 0, None, None
    s.notes = json.dumps({k: str(v)[:1000] for k, v in (d.notes or {}).items() if k in ("purchased", "service", "disposed") and v})


def _log(s: Schedule, who: str, what: str) -> None:
    log = json.loads(s.activity or "[]")
    log.append({"at": _now().isoformat(), "by": who, "what": what})
    s.activity = json.dumps(log[-200:])


def _parse_month(month: str | None) -> date:
    if month:
        try:
            y, m = (int(x) for x in month.split("-"))
            return month_end(date(y, m, 1))
        except ValueError:
            raise HTTPException(422, "Use YYYY-MM for the month.")
    return month_end(date.today())


SPANS = {"month": 1, "quarter": 3, "year": 12}


def _span_label(end: date, span: str) -> str:
    """Kira' card caption for a period: "Nov 2026", "Q4 2026", "2026"."""
    if span == "quarter":
        return f"Q{(end.month - 1) // 3 + 1} {end.year}"
    if span == "year":
        return str(end.year)
    return end.strftime("%b %Y")


@router.get("")
def list_schedules(request: Request, month: str | None = None, span: str = "month", q: str = "", db: Session = Depends(get_db)):
    """Kira' Schedules page for a period (month = its last month, span = month / quarter / year): the Fixed Assets
    and Prepaids cards (the period's total, how many schedules ran in it, and twelve bars of periods like it ending
    with this one) and the schedules grouped by category."""
    require_firm(request)
    if span not in SPANS:
        raise HTTPException(422, "Use month, quarter or year for the span.")
    n = SPANS[span]
    as_of = _parse_month(month)
    start = add_months(as_of.replace(day=1), -(n - 1))
    all_s = db.scalars(select(Schedule).order_by(Schedule.number)).all()
    # Twelve periods ending with this one; each bar is keyed by its last month.
    ends = [month_end(add_months(as_of.replace(day=1), -n * i)) for i in range(11, -1, -1)]
    bucket = {month_key(add_months(e.replace(day=1), -j)): month_key(e) for e in ends for j in range(n)}
    cards = {}
    for kind in KINDS:
        bars = {month_key(e): 0 for e in ends}
        counts = {month_key(e): 0 for e in ends}
        for s in all_s:
            if s.kind != kind:
                continue
            p = Plan(s)
            hit = set()
            for d, a in p.periodic:
                b = bucket.get(month_key(d))
                if b is not None:
                    bars[b] += a
                    hit.add(b)
            for b in hit:
                counts[b] += 1
        key = month_key(as_of)
        cards[kind] = {"label": KINDS[kind]["plural"], "period": _span_label(as_of, span), "total": bars[key] / 100, "count": counts[key],
                       "bars": [{"month": month_key(e), "label": _span_label(e, span), "total": bars[month_key(e)] / 100, "count": counts[month_key(e)]} for e in ends]}
    groups: dict[tuple, dict] = {}
    needle = q.strip().lower()
    for s in all_s:
        p = Plan(s)
        active = s.start_date <= as_of and (p.months_left(as_of) > 0 or any(month_key(d) >= month_key(start) for d, _ in p.periodic) or s.disposed_on and s.disposed_on >= start)
        if not active:
            continue
        row = _row(db, s, as_of)
        hay = " ".join(str(x or "") for x in (s.name, s.specialization, (row["party"] or {}).get("name"), (row["expense_account"] or {}).get("name"), f"#{s.number}")).lower()
        if needle and needle not in hay:
            continue
        key = (s.kind, s.asset_account_id)
        g = groups.setdefault(key, {"kind": s.kind, "kind_label": KINDS[s.kind]["label"], "account": row["asset_account"], "total": 0, "schedules": []})
        g["total"] += s.amount_cents / 100
        g["schedules"].append(row)
    out = sorted(groups.values(), key=lambda g: (list(KINDS).index(g["kind"]), (g["account"] or {}).get("code") or ""))
    for g in out:
        g["total"] = round(g["total"], 2)
        g["count"] = len(g["schedules"])
    return {"month": month_key(as_of), "cards": cards, "groups": out, "total_schedules": len(all_s)}


@router.get("/kinds")
def kinds(request: Request):
    require_firm(request)
    return {"kinds": [{"key": k, **v} for k, v in KINDS.items()],
            "fixed_asset": [{"name": n, "months": m, "icon": ICONS.get(n, "box")} for n, m, _ in FIXED_ASSET_TYPES],
            "prepaid_expense": [{"name": n, "months": m, "icon": ICONS.get(n, "box")} for n, m, _ in PREPAID_TYPES]}


@router.get("/transactions")
def source_transactions(request: Request, q: str = "", db: Session = Depends(get_db)):
    """New Schedule's list: suggested purchases (money out to a fixed-asset or prepaid category, not yet scheduled), or a lookup."""
    require_firm(request)
    used = {x for x in db.scalars(select(Schedule.transaction_id)).all() if x}
    stmt = select(Transaction).where(Transaction.amount_cents < 0).order_by(Transaction.date.desc(), Transaction.id.desc())
    needle = q.strip()
    if needle:
        like = f"%{needle}%"
        stmt = stmt.outerjoin(Party, Party.id == Transaction.party_id).where(or_(Transaction.description.ilike(like), Transaction.raw_description.ilike(like), Party.name.ilike(like)))
        rows = [t for t in db.scalars(stmt.limit(60)).all() if t.id not in used][:25]
        return {"suggested": False, "transactions": [{**_txn(db, t), "kind": kind_for(t.category)} for t in rows]}
    rows = []
    for t in db.scalars(stmt.limit(2000)).all():
        k = kind_for(t.category)
        if k and t.id not in used:
            rows.append({**_txn(db, t), "kind": k})
        if len(rows) >= 8:
            break
    return {"suggested": True, "transactions": rows}


@router.get("/defaults")
def draft_defaults(request: Request, kind: str, specialization: str = "", transaction_id: int | None = None, db: Session = Depends(get_db)):
    require_firm(request)
    if kind not in KINDS:
        raise HTTPException(422, "Choose Fixed Asset or Prepaid Expense.")
    txn = db.get(Transaction, transaction_id) if transaction_id else None
    if transaction_id and txn is None:
        raise HTTPException(404, "That transaction isn't in these books.")
    return defaults(db, txn, kind, specialization)


def _draft_schedule(db: Session, d: Draft) -> Schedule:
    s = Schedule(id=0, number=d.number or 0)
    _apply(db, s, d)
    return s


@router.post("/preview")
def preview(request: Request, d: Draft, db: Session = Depends(get_db)):
    """A draft's chart, events and scheduled transactions, without saving anything."""
    require_firm(request)
    s = _draft_schedule(db, d)
    s.transaction_id = d.transaction_id
    out = detail(db, s)
    out["id"] = None
    db.rollback()
    return out


@router.post("")
def create(request: Request, d: Draft, db: Session = Depends(get_db)):
    """Finalize & Close: save the schedule, file its purchase to the asset category, and post its entries."""
    require_firm(request)
    txn = db.get(Transaction, d.transaction_id) if d.transaction_id else None
    if d.transaction_id and txn is None:
        raise HTTPException(404, "That transaction isn't in these books.")
    if txn is not None and db.scalar(select(Schedule.id).where(Schedule.transaction_id == txn.id)):
        raise HTTPException(409, "That transaction already has a schedule.")
    number = (db.scalar(select(func.max(Schedule.number))) or 0) + 1
    s = Schedule(number=number, created_by=_who(request), transaction_id=txn.id if txn else None)
    _apply(db, s, d)
    if txn is not None and not s.party_id:
        s.party_id = txn.party_id
    db.add(s)
    db.flush()
    # Kira recategorises the source transaction to the schedule's category.
    if txn is not None and txn.category_account_id != s.asset_account_id and not json.loads(txn.splits or "[]"):
        txn.category_account_id = s.asset_account_id
        if txn.status == "needs_review":
            txn.status = "categorized"
        post_transaction(db, txn)
    sync_entries(db, s)
    _log(s, _who(request), "Created the schedule")
    db.commit()
    return detail(db, s)


def _get(db: Session, schedule_id: int) -> Schedule:
    s = db.get(Schedule, schedule_id)
    if s is None:
        raise HTTPException(404, "That schedule isn't in these books.")
    return s


@router.get("/{schedule_id}")
def read(request: Request, schedule_id: int, month: str | None = None, db: Session = Depends(get_db)):
    require_firm(request)
    return detail(db, _get(db, schedule_id), _parse_month(month) if month else None)


@router.put("/{schedule_id}")
def update(request: Request, schedule_id: int, d: Draft, db: Session = Depends(get_db)):
    require_firm(request)
    s = _get(db, schedule_id)
    before = (s.months, s.amount_cents, s.start_date, s.disposed_on, s.name)
    _apply(db, s, d)
    if d.number and d.number != s.number:
        if db.scalar(select(Schedule.id).where(Schedule.number == d.number, Schedule.id != s.id)):
            raise HTTPException(409, f"Schedule No. {d.number} is taken.")
        s.number = d.number
    s.updated_at = _now()
    sync_entries(db, s)
    after = (s.months, s.amount_cents, s.start_date, s.disposed_on, s.name)
    _log(s, _who(request), "Disposed of the asset" if s.disposed_on and not before[3] else "Edited the schedule" if before != after else "Saved the schedule")
    db.commit()
    return detail(db, s)


@router.delete("/{schedule_id}")
def delete(request: Request, schedule_id: int, db: Session = Depends(get_db)):
    """Delete a schedule and the entries it posted (refused if any of them is in a closed month)."""
    require_firm(request)
    s = _get(db, schedule_id)
    for je in db.scalars(select(JournalEntry).where(JournalEntry.source == "schedule", JournalEntry.ref_id == s.id)).all():
        db.delete(je)
    db.delete(s)
    db.commit()
    return {"deleted": schedule_id}


# ---- Import Schedules… ----------------------------------------------------------------------------------------------
# Kira: "Upload a fixed asset or prepaid expense schedule (XLSX or CSV)", with an optional cut-over date. Kira reads
# one schedule per row; headings are matched loosely. With a cut-over date, what the schedule would have booked up to
# then counts as already booked elsewhere (or the file's own accumulated depreciation, when it has that column).

HEADINGS = {
    "name": ("name", "description", "asset", "asset name", "item", "schedule"),
    "kind": ("type", "kind", "schedule type"),
    "specialization": ("asset type", "subtype", "class", "purchase type", "what was this purchase"),
    "asset": ("category", "asset category", "prepaid category", "account", "gl account", "asset account"),
    "amount": ("amount", "cost", "purchase amount", "original cost", "value"),
    "start": ("start", "start date", "in service", "placed in service", "in service date", "service date", "date", "purchase date"),
    "months": ("months", "length", "useful life", "useful life (months)", "life", "term", "term (months)", "useful life (years)", "life (years)"),
    "salvage": ("salvage", "salvage value", "residual", "residual value"),
    "existing": ("accumulated depreciation", "existing depreciation", "accumulated", "amortized to date", "depreciation to date"),
    "expense": ("expense category", "depreciation expense category", "expense account", "depreciation account"),
    "contra": ("accumulated depreciation category", "accumulated depreciation account", "contra account"),
    "party": ("vendor", "supplier", "party"),
}


def _parse_date(text: str) -> date | None:
    t = (text or "").strip()
    if not t:
        return None
    if re.fullmatch(r"\d{4,6}(\.0+)?", t) and 20000 < float(t) < 80000:  # an Excel serial day
        return date(1899, 12, 30) + timedelta(days=int(float(t)))
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%Y/%m/%d", "%d %b %Y", "%b %d, %Y", "%B %d, %Y", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(t, fmt).date()
        except ValueError:
            pass
    return None


def _parse_money(text: str) -> float | None:
    t = (text or "").replace(",", "").replace("$", "").replace("RM", "").strip()
    if t.startswith("(") and t.endswith(")"):
        t = "-" + t[1:-1]
    try:
        return float(t) if t else None
    except ValueError:
        return None


def _account_named(accts: list[Account], text: str, types: tuple[str, ...]) -> Account | None:
    t = (text or "").strip().lower()
    if not t:
        return None
    exact = next((a for a in accts if a.type in types and (a.code.lower() == t or a.name.lower() == t)), None)
    return exact or next((a for a in accts if a.type in types and t in f"{a.code} {a.name}".lower()), None)


def read_import(db: Session, filename: str, data: bytes, cutover: date | None) -> list[dict]:
    from .coa_import import read_table
    try:
        table = [r for r in read_table(filename, data) if any(c.strip() for c in r)]
    except Exception:
        raise HTTPException(422, "Kira couldn't read that file. Upload an XLSX or CSV.")
    if len(table) < 2:
        raise HTTPException(422, "The file needs a heading row and at least one schedule.")
    head = [h.strip().lower().rstrip(":") for h in table[0]]
    col: dict[str, int] = {}
    for key, names in HEADINGS.items():
        for i, h in enumerate(head):
            if h in names and i not in col.values():
                col[key] = i
                break
    if "amount" not in col or "start" not in col:
        raise HTTPException(422, "The file needs at least an Amount and a Start Date column.")
    in_years = "months" in col and "year" in head[col["months"]]
    accts = _accounts(db)
    out = []
    for n, row in enumerate(table[1:], start=2):
        def cell(k: str) -> str:
            return row[col[k]].strip() if k in col and col[k] < len(row) else ""
        errors = []
        kind_text = cell("kind").lower()
        asset = _account_named(accts, cell("asset"), ("asset",))
        if "prepaid" in kind_text:
            kind = "prepaid_expense"
        elif "fixed" in kind_text or "asset" in kind_text:
            kind = "fixed_asset"
        else:
            kind = kind_for(asset) or "fixed_asset"
        spec_text = cell("specialization")
        types = FIXED_ASSET_TYPES if kind == "fixed_asset" else PREPAID_TYPES
        spec = next((x for x, _, _ in types if x.lower() == spec_text.lower()), "Something Else…")
        base = defaults(db, None, kind, spec)
        amount = _parse_money(cell("amount"))
        start = _parse_date(cell("start"))
        months = _parse_money(cell("months"))
        if months and in_years:
            months *= 12
        if amount is None or amount <= 0:
            errors.append("No amount")
        if start is None:
            errors.append("No start date")
        expense = _account_named(accts, cell("expense"), ("expense", "revenue"))
        if expense is None and base["expense_account_id"]:
            expense = db.get(Account, base["expense_account_id"])
        if asset is None and base["asset_account_id"]:
            asset = db.get(Account, base["asset_account_id"])
        contra = (_account_named(accts, cell("contra"), ("asset",)) or contra_for(accts, asset)) if kind == "fixed_asset" else asset
        if asset is None:
            errors.append("Category not found")
        if expense is None:
            errors.append("Expense category not found")
        if kind == "fixed_asset" and contra is None:
            errors.append("No accumulated depreciation category")
        party = db.scalar(select(Party).where(func.lower(Party.name) == cell("party").lower())) if cell("party") else None
        out.append({
            "line": n, "errors": errors, "kind": kind, "kind_label": KINDS[kind]["label"], "specialization": spec,
            "name": (cell("name") or KINDS[kind]["label"])[:200], "amount": amount or 0,
            "start_date": start.isoformat() if start else None,
            "months": int(round(months)) if months and months > 0 else base["months"],
            "salvage": _parse_money(cell("salvage")) or 0,
            "asset_account": _acct(asset), "expense_account": _acct(expense), "contra_account": _acct(contra),
            "party": _party(party), "existing_from_file": _parse_money(cell("existing")),
            "cutover_date": cutover.isoformat() if cutover else None,
        })
    return out


class ImportBody(BaseModel):
    filename: str
    data_base64: str
    cutover_date: date | None = None
    commit: bool = False


@router.post("/import")
def import_schedules(request: Request, body: ImportBody, db: Session = Depends(get_db)):
    """Read the file and list what it would create; with commit, create every schedule that has no problems."""
    require_firm(request)
    import base64
    try:
        data = base64.b64decode(body.data_base64, validate=True)
    except Exception:
        raise HTTPException(422, "That file didn't upload properly.")
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "The file is over 10 MB.")
    rows = read_import(db, body.filename, data, body.cutover_date)
    created = []
    cut = body.cutover_date
    for r in rows:
        r["existing_depreciation"] = 0
        if r["errors"]:
            continue
        d = Draft(kind=r["kind"], specialization=r["specialization"], name=r["name"],
                  asset_account_id=(r["asset_account"] or {}).get("id"), expense_account_id=(r["expense_account"] or {}).get("id"),
                  contra_account_id=(r["contra_account"] or {}).get("id"), party_id=(r["party"] or {}).get("id"),
                  amount=r["amount"], purchased_on=r["start_date"], start_date=r["start_date"],
                  months=r["months"], salvage=r["salvage"] if r["kind"] == "fixed_asset" else 0)
        # What it would have booked up to the cut-over counts as booked elsewhere, unless the file says how much.
        if cut and cut >= date.fromisoformat(r["start_date"]):
            if r["existing_from_file"] is not None:
                existing = max(r["existing_from_file"], 0)
            else:
                probe = Schedule(id=0, number=0)
                try:
                    _apply(db, probe, d)
                except HTTPException as e:
                    r["errors"].append(str(e.detail))
                    continue
                existing = sum(a for w, a in Plan(probe).periodic if w <= month_end(cut)) / 100
            r["existing_depreciation"] = round(existing, 2)
            if existing:
                d.existing_depreciation, d.cutover_date = existing, cut
        probe = Schedule(id=0, number=0)
        try:
            _apply(db, probe, d)
        except HTTPException as e:
            r["errors"].append(str(e.detail))
            continue
        if body.commit:
            s = Schedule(number=(db.scalar(select(func.max(Schedule.number))) or 0) + 1, created_by=_who(request))
            _apply(db, s, d)
            db.add(s)
            db.flush()
            sync_entries(db, s)
            _log(s, _who(request), f"Imported the schedule from {body.filename[:120]}")
            created.append(s.id)
    if body.commit:
        db.commit()
    else:
        db.rollback()
    return {"rows": rows, "created": created}
