"""Kira' Lock Period: one "locked through" date for the business; everything on or before it is locked (cascading),
Unlock All Periods clears it (and any month locked from the Checklist)."""
from datetime import date

from backend.app.db import session_for
from backend.app.ledger import post_entry
from backend.app.models import PeriodLock

from .test_firm_affiliation import firm  # noqa: F401  (fixture)
from .test_schedules import _seed


def test_lock_period_through_a_date_like_kira(firm):
    c, _firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    _seed(client)
    got = c.get("/api/books-lock", headers=h).json()
    assert got["business"] == "Kira Test Client" and got["locked_through"] is None and got["can_manage"] is True
    r = c.put("/api/books-lock", json={"locked_through": "2026-03-31"}, headers=h).json()
    assert r["locked_through"] == "2026-03-31"
    with session_for(client) as db:
        from sqlalchemy import select
        from backend.app.models import Account
        a, b = db.scalars(select(Account.id).limit(2)).all()
        # Anything dated on or before the date is refused — February too, not just March (it cascades).
        for when in (date(2026, 2, 10), date(2026, 3, 31)):
            try:
                post_entry(db, when, "Kira Test locked", "manual", [(a, 100, 0, None), (b, 0, 100, None)])
                db.flush()
                raise AssertionError("a locked date was changed")
            except Exception as e:
                assert "locked through March 31, 2026" in str(e)
                db.rollback()
        post_entry(db, date(2026, 4, 1), "Kira Test open", "manual", [(a, 100, 0, None), (b, 0, 100, None)])
        db.commit()
        db.add(PeriodLock(month="2026-06"))
        db.commit()
    months = {p["key"]: p["closed"] for p in c.get("/api/periods", headers=h).json()} if c.get("/api/periods", headers=h).status_code == 200 else {}
    if months:
        assert months.get("2026-03") is True and months.get("2026-04") is False
    # Unlock All Periods: the date and the Checklist's month locks.
    r = c.put("/api/books-lock", json={"unlock_all": True}, headers=h).json()
    assert r["locked_through"] is None
    with session_for(client) as db:
        assert db.query(PeriodLock).count() == 0


def test_lock_card_names_whoever_locked_most_recently(firm):
    """The ledger pill card's "Last Lock Date" shows the person (not the business) who made the most recent lock —
    from the Lock Period dialog or a month locked from the Checklist."""
    import json
    from datetime import datetime, timedelta

    c, _firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    _seed(client)
    c.put("/api/books-lock", json={"locked_through": "2026-01-31"}, headers=h)
    got = c.get("/api/books-lock", headers=h).json()
    assert got["locked_by"] == "Kira Firm"
    # A month locked from the Checklist later records the person too, and becomes the newest lock.
    q = "mutation { lock_periods(months: [\"2026-02\"], include_unfinished: true) { key } }"
    r = c.post("/api/graphql", content=json.dumps({"query": q}), headers={**h, "content-type": "application/json"}).json()
    assert "errors" not in r, r
    with session_for(client) as db:
        from sqlalchemy import select
        row = db.scalar(select(PeriodLock).where(PeriodLock.month == "2026-02"))
        assert row.locked_by == "Kira Firm"
        row.locked_by = "Kira Test Other Admin"  # someone else, later
        row.locked_at = datetime.utcnow() + timedelta(minutes=5)
        db.commit()
    assert c.get("/api/books-lock", headers=h).json()["locked_by"] == "Kira Test Other Admin"
    # Then the dialog again: its person is the newest.
    c.put("/api/books-lock", json={"locked_through": "2026-02-28"}, headers=h)
    with session_for(client) as db:
        from sqlalchemy import select
        row = db.scalar(select(PeriodLock).where(PeriodLock.month == "2026-02"))
        row.locked_at = datetime.utcnow() - timedelta(minutes=5)
        db.commit()
    assert c.get("/api/books-lock", headers=h).json()["locked_by"] == "Kira Firm"
