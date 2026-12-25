"""Accounting period locks.

A locked month is enforced by a guard on every database flush, not by checks in
individual endpoints. Any change that would alter the books of a locked month,
from any code path, raises PeriodLockedError and nothing is saved.
"""
from datetime import date, datetime, timezone
from itertools import chain

from sqlalchemy import event, func, inspect, select
from sqlalchemy.orm import Session

from .db import LegalEntitySession
from .models import JournalEntry, JournalLine, PeriodLock, Setting, Transaction
from .reconcile import long_label as _long_label
from .reconcile import unreconciled_counts

OPEN_STATUSES = ("needs_review", "categorized")


class PeriodLockedError(Exception):
    """A change would alter the books of a locked month (or on/before the lock date). `when` is the earliest date hit."""

    def __init__(self, message: str, when: date | None = None):
        super().__init__(message)
        self.when = when


# Set for one request when an approver confirmed a change in a locked period (Kira' "…AndApprove"), or while an
# approved proposal is replayed: the lock guard lets it through.
from contextvars import ContextVar  # noqa: E402

lock_override: ContextVar[bool] = ContextVar("kira_lock_override", default=False)


class PeriodLockRefused(Exception):
    """A month can't be locked in its current state."""


def today() -> date:
    return date.today()


def month_key(d: date) -> str:
    return d.strftime("%Y-%m")


def _first_of(key: str) -> date:
    return datetime.strptime(key, "%Y-%m").date()


def _next_month(d: date) -> date:
    return date(d.year + 1, 1, 1) if d.month == 12 else date(d.year, d.month + 1, 1)


# Kira' Lock Period: one "locked through" date for the business; everything on or before it is locked (it cascades:
# no open month can sit before a locked one). Kept beside the month-by-month locks of Checklist → Locked Periods.
LOCK_KEY = "books_locked_through"


def books_lock(db: Session) -> dict:
    """{"date": "YYYY-MM-DD" | None, "by": name, "by_email": email, "at": ISO time} — Kira' "Last Lock Date"."""
    import json
    row = db.get(Setting, LOCK_KEY)
    raw = None
    if row is not None and row.value and row.value != "null":
        try:
            raw = json.loads(row.value)
        except ValueError:
            raw = None
    if isinstance(raw, str):  # the first format: just the date
        raw = {"date": raw}
    return raw if isinstance(raw, dict) and raw.get("date") else {"date": None}


def books_locked_through(db: Session) -> date | None:
    try:
        d = books_lock(db).get("date")
        return date.fromisoformat(d) if d else None
    except ValueError:
        return None


def set_books_locked_through(db: Session, when: date | None, by: str = "", by_email: str = "") -> None:
    import json
    row = db.get(Setting, LOCK_KEY) or Setting(key=LOCK_KEY)
    row.value = json.dumps({"date": when.isoformat(), "by": by, "by_email": by_email, "at": datetime.now(timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds")}) if when else "null"
    db.add(row)


def long_date(d: date) -> str:
    return f"{d:%B} {d.day}, {d.year}"


def locked_months(db: Session) -> set[str]:
    return set(db.scalars(select(PeriodLock.month)))


def is_locked(db: Session, d: date) -> bool:
    if db.get(PeriodLock, month_key(d)) is not None:
        return True
    through = books_locked_through(db)
    return bool(through and d <= through)


def _open_items_by_month(db: Session) -> dict[str, int]:
    rows = db.execute(
        select(Transaction.date, func.count())
        .where(Transaction.status.in_(OPEN_STATUSES))
        .group_by(Transaction.date)
    )
    counts: dict[str, int] = {}
    for d, n in rows:
        counts[month_key(d)] = counts.get(month_key(d), 0) + n
    return counts


def list_periods(db: Session) -> list[dict]:
    """Every month from the first entry in the books through the current one."""
    first, last = db.execute(select(func.min(JournalEntry.date), func.max(JournalEntry.date))).one()
    if not first:
        return []
    now = today()
    locks = locked_months(db)
    through = books_locked_through(db)
    open_items = _open_items_by_month(db)
    out = []
    cur = first.replace(day=1)
    # A quarter or year locked early can include months still to come.
    end = max([last, now, *(_first_of(k) for k in locks)])
    keys = []
    while cur <= end:
        keys.append(month_key(cur))
        cur = _next_month(cur)
    unreconciled = unreconciled_counts(db, keys)
    for key in keys:
        start = _first_of(key)
        last_day = date.fromordinal(_next_month(start).toordinal() - 1)
        out.append({
            "key": key,
            "label": start.strftime("%b '%y"),
            "start": start.isoformat(),
            "end": last_day.isoformat(),
            "closed": key in locks or bool(through and last_day <= through),
            "ended": last_day < now,
            "open_items": open_items.get(key, 0),
            "unreconciled": unreconciled[key] if start <= now else 0,
        })
    return out


def lock_months(db: Session, months: list[str], include_unfinished: bool = False, by: str = "", by_email: str = "") -> None:
    """Lock months with nothing left to review or reconcile. All or nothing.

    A month still in progress needs include_unfinished, because locking it blocks
    new entries dated in that month, such as the bank feed.
    """
    now = today()
    open_items = _open_items_by_month(db)
    unreconciled = unreconciled_counts(db, list(months))
    for key in months:
        start = _first_of(key)
        if _next_month(start) > now and not include_unfinished:
            raise PeriodLockRefused(
                f"{_long_label(key)} isn't over yet. Locking it blocks new entries dated that month, "
                "including the bank feed, so confirm you want to lock it early."
            )
        if open_items.get(key):
            n = open_items[key]
            raise PeriodLockRefused(
                f"{_long_label(key)} still has {n} transaction{'s' if n != 1 else ''} to review."
            )
        # Nothing to reconcile in a month that hasn't started.
        if start <= now and unreconciled[key]:
            n = unreconciled[key]
            raise PeriodLockRefused(
                f"{_long_label(key)} still has {n} account{'s' if n != 1 else ''} to reconcile."
            )
    existing = locked_months(db)
    for key in set(months) - existing:
        db.add(PeriodLock(month=key, locked_by=by, locked_by_email=by_email))


def reopen_months(db: Session, months: list[str]) -> None:
    for key in months:
        lock = db.get(PeriodLock, key)
        if lock:
            db.delete(lock)


def lock_finished_months(db: Session) -> None:
    """Starting state for a set of books: lock each finished month with nothing to review."""
    open_items = _open_items_by_month(db)
    existing = locked_months(db)
    for p in list_periods(db):
        if p["ended"] and not open_items.get(p["key"]) and p["key"] not in existing:
            db.add(PeriodLock(month=p["key"]))


def _dates_touched(session: Session):
    """Dates of the ledger records this flush would add, change or remove."""
    for obj in chain(session.new, session.deleted, session.dirty):
        if isinstance(obj, (Transaction, JournalEntry)):
            if obj in session.dirty and not session.is_modified(obj):
                continue
            if obj.date:
                yield obj.date
            # A record moved out of a locked month changes that month too.
            yield from inspect(obj).attrs.date.history.deleted or ()
        elif isinstance(obj, JournalLine):
            entry = obj.entry or (session.get(JournalEntry, obj.entry_id) if obj.entry_id else None)
            if entry and entry.date:
                yield entry.date


@event.listens_for(LegalEntitySession, "before_flush")
def _refuse_changes_to_locked_months(session: Session, _context, _instances):
    if lock_override.get():
        return
    dates = list(_dates_touched(session))
    months = {month_key(d) for d in dates}
    if not months:
        return
    with session.no_autoflush:
        through = books_locked_through(session)
    if through and any(d <= through for d in dates):
        raise PeriodLockedError(f"The books are locked through {long_date(through)}. Unlock the period to change it.", min(d for d in dates if d <= through))
    blocked = months & set(session.scalars(select(PeriodLock.month)))
    if blocked:
        label = _long_label(min(blocked))
        raise PeriodLockedError(f"{label} is locked. Reopen the period to change it.", min(d for d in dates if month_key(d) in blocked))


def actor_name(request) -> tuple[str, str]:
    """Who is acting: the signed-in person's name and email (their identity), else the books user's name."""
    ident = getattr(getattr(request, "state", None), "identity", None)
    user = getattr(getattr(request, "state", None), "user", None)
    name = " ".join(x for x in (getattr(ident, "first_name", "") or "", getattr(ident, "last_name", "") or "") if x) if ident else ""
    return (name or getattr(ident, "email", "") or getattr(user, "name", "") or ""), (getattr(ident, "email", "") or "")

