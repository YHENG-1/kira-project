"""Locks must hold on every write path. Run from the project root:

    python -m pytest backend/tests -q

Uses its own temporary database, never backend/kira.db.
"""
from .gqlhelp import books, cats
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from backend.app.db import SessionLocal, engine
from backend.app.main import app
from backend.app.models import JournalEntry, JournalLine, PeriodLock, Transaction

from .conftest import ADMIN, sign_in

LOCKED = "2026-09"
OPEN = "2026-10"
CURRENT = "2026-11"


def period(c, key):
    return next(p for p in books.periods(c).json() if p["key"] == key)


def first_txn(month, **filters):
    with SessionLocal() as db:
        q = select(Transaction).where(func.strftime("%Y-%m", Transaction.date) == month)
        for name, value in filters.items():
            q = q.where(getattr(Transaction, name) == value)
        return db.scalars(q.order_by(Transaction.id)).first()


def ledger_fingerprint():
    with SessionLocal() as db:
        return (
            db.scalar(select(func.count(JournalEntry.id))),
            db.scalar(select(func.count(JournalLine.id))),
            db.scalar(select(func.sum(JournalLine.debit_cents))),
            db.scalar(select(func.count(Transaction.id))),
        )


def test_finished_clear_months_start_locked(client):
    assert period(client, LOCKED)["closed"] is True
    october = period(client, OPEN)
    assert october["closed"] is False and october["open_items"] > 0
    assert period(client, CURRENT)["ended"] is False


@pytest.mark.parametrize(
    "body",
    [
        {"category_account_id": None, "memo": "edited", "confirm": False},
        {"description": "renamed", "confirm": False},
    ],
)
def test_editing_a_locked_transaction_is_refused(client, body):
    txn = first_txn(LOCKED)
    before = ledger_fingerprint()
    res = books.update_transaction(client, txn.id, json=body)
    assert res.status_code == 409
    assert "September 2026 is locked" in res.json()["detail"]
    assert ledger_fingerprint() == before
    after = first_txn(LOCKED)
    assert (after.memo, after.description) == (txn.memo, txn.description)


def test_recategorizing_a_locked_transaction_is_refused(client):
    txn = first_txn(LOCKED)
    other = cats.accounts(client).json()
    target = next(a for a in other if a["id"] != txn.category_account_id and a["type"] == "expense")
    before = ledger_fingerprint()
    res = books.update_transaction(client, txn.id, json={"category_account_id": target["id"], "confirm": True})
    assert res.status_code == 409
    assert ledger_fingerprint() == before
    assert first_txn(LOCKED).category_account_id == txn.category_account_id
    assert books.rules(client).json() == []


def test_new_records_dated_in_a_locked_month_are_refused(client):
    before = ledger_fingerprint()
    accounts = cats.accounts(client).json()
    responses = [
        books.create_transaction(client, json={"date": "2026-09-15", "raw_description": "X", "amount": -5}),
        books.create_invoice(client, json={"customer_name": "Acme", "amount": 10, "issue_date": "2026-09-15"}),
        books.create_journal(
            client,
            json={
                "date": "2026-09-15",
                "memo": "backdated",
                "lines": [
                    {"account_id": accounts[0]["id"], "debit": 5},
                    {"account_id": accounts[1]["id"], "credit": 5},
                ],
            },
        ),
    ]
    assert [r.status_code for r in responses] == [409, 409, 409]
    assert ledger_fingerprint() == before


def test_writes_dated_today_fail_when_today_is_locked(client):
    # Paying, billing and syncing all post on the books' latest date.
    with SessionLocal() as db:
        db.add(PeriodLock(month=CURRENT))
        db.commit()
    before = ledger_fingerprint()
    invoice = next(i for i in books.invoices(client).json() if i["status"] != "paid")
    bill = next(b for b in books.bills(client).json() if b["status"] != "paid")
    responses = [
        books.pay_invoice(client, invoice['id']),
        books.pay_bill(client, bill['id']),
        books.create_bill(client, json={"vendor_name": "V", "number": "1", "amount": 5}),
        books.simulate_feed(client, "count=1"),
    ]
    assert [r.status_code for r in responses] == [409, 409, 409, 409]
    assert ledger_fingerprint() == before
    # The failed payments must not have stuck.
    assert next(i for i in books.invoices(client).json() if i["id"] == invoice["id"])["status"] != "paid"
    assert next(b for b in books.bills(client).json() if b["id"] == bill["id"])["status"] != "paid"


def test_csv_import_skips_locked_rows_and_keeps_the_rest(client):
    csv_text = "date,description,amount\n2026-09-15,LOCKED ROW,-5\n2026-11-02,OPEN ROW,-5\n"
    res = books.import_csv(client, json={"csv_text": csv_text})
    assert res.status_code == 200
    assert res.json()["imported"] == 1 and res.json()["skipped_locked"] == 1


def test_batch_approve_skips_locked_months(client):
    # Locked directly: the API rightly refuses while October has open items.
    with SessionLocal() as db:
        db.add(PeriodLock(month=OPEN))
        db.commit()
    res = books.confirm(client, json={})
    assert res.status_code == 200
    assert res.json()["skipped_locked"] > 0 and res.json()["confirmed"] > 0
    assert first_txn(OPEN, status="categorized") is not None


def test_ai_propagation_leaves_locked_months_alone(client):
    pending_oct = first_txn(OPEN, status="categorized")
    with SessionLocal() as db:
        twin = Transaction(
            date=date(2026, 11, 1),
            raw_description=pending_oct.raw_description,
            description=pending_oct.description,
            amount_cents=pending_oct.amount_cents,
            source_account_id=pending_oct.source_account_id,
            party_id=pending_oct.party_id,
            category_account_id=pending_oct.category_account_id,
            status="needs_review",
        )
        db.add(twin)
        db.add(PeriodLock(month=OPEN))
        db.commit()
        twin_id = twin.id
    accounts = cats.accounts(client).json()
    target = next(a for a in accounts if a["id"] != pending_oct.category_account_id and a["type"] == "expense")
    res = books.update_transaction(client, twin_id, json={"category_account_id": target["id"], "confirm": True})
    assert res.status_code == 200
    with SessionLocal() as db:
        unchanged = db.get(Transaction, pending_oct.id)
        assert unchanged.category_account_id == pending_oct.category_account_id
        assert unchanged.status == "categorized"


def test_locking_is_refused_with_open_items_or_before_month_end(client):
    assert books.lock_periods(client, json={"months": [OPEN]}).status_code == 409
    assert "to review" in books.lock_periods(client, json={"months": [OPEN]}).json()["detail"]
    assert "isn't over yet" in books.lock_periods(client, json={"months": [CURRENT]}).json()["detail"]
    assert period(client, OPEN)["closed"] is False


def test_a_mixed_lock_request_is_all_or_nothing(client):
    books.reopen_periods(client, json={"months": [LOCKED]})
    res = books.lock_periods(client, json={"months": [LOCKED, OPEN]})
    assert res.status_code == 409
    assert period(client, LOCKED)["closed"] is False


def test_malformed_months_are_rejected(client):
    for bad in ["2026-13", "2026-9", "Sep", ""]:
        assert books.lock_periods(client, json={"months": [bad]}).status_code == 422


def test_reopen_allows_edits_and_relock_blocks_them_again(client):
    txn = first_txn(LOCKED)
    body = {"memo": "after reopen", "confirm": False}
    assert books.reopen_periods(client, json={"months": [LOCKED]}).status_code == 200
    assert books.update_transaction(client, txn.id, json=body).status_code == 200
    assert books.lock_periods(client, json={"months": [LOCKED]}).status_code == 200
    assert books.update_transaction(client, txn.id, json={"memo": "again", "confirm": False}).status_code == 409


def test_a_locked_month_with_a_new_open_item_cannot_relock(client):
    books.reopen_periods(client, json={"months": [LOCKED]})
    assert books.create_transaction(client, json={"date": "2026-09-15", "raw_description": "NEW", "amount": -5}).status_code == 200
    assert books.lock_periods(client, json={"months": [LOCKED]}).status_code == 409


def test_locks_survive_a_restart_and_a_reopen_stays_reopened(client):
    books.reopen_periods(client, json={"months": [LOCKED]})
    locked_before = {p["key"] for p in books.periods(client).json() if p["closed"]}
    with TestClient(app) as restarted:
        sign_in(restarted, ADMIN["email"])
        locked_after = {p["key"] for p in books.periods(restarted).json() if p["closed"]}
    assert locked_after == locked_before
    assert LOCKED not in locked_after


def test_books_from_before_locks_are_upgraded_once(client):
    PeriodLock.__table__.drop(bind=engine)
    with TestClient(app) as upgraded:
        sign_in(upgraded, ADMIN["email"])
        assert period(upgraded, LOCKED)["closed"] is True
        assert period(upgraded, OPEN)["closed"] is False
