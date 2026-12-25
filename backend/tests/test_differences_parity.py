"""Backend tests for the differences.txt parity additions:
- GET /api/parties/overview (vendors & customers sidebar + activity rows + aging + period counts)
- reverseTransaction GraphQL mutation (opposite sign + balanced journal entry)
- duplicateTransaction preserving department_id & location_id
"""
import json
from datetime import date

from sqlalchemy import select

from backend.app import periods
from backend.app.db import SessionLocal
from backend.app.models import Account, Dimension, JournalEntry, Transaction


def test_parties_overview_vendors_and_customers(client):
    r_v = client.get("/api/parties/overview?kind=vendor&start=2026-10-01&end=2026-10-31")
    assert r_v.status_code == 200, r_v.text
    dv = r_v.json()
    assert dv["kind"] == "vendor"
    assert dv["start"] == "2026-10-01"
    assert dv["end"] == "2026-10-31"
    assert isinstance(dv["parties"], list)
    assert isinstance(dv["top_parties"], list)
    assert isinstance(dv["by_category"], list)
    assert isinstance(dv["period_counts"], dict)
    assert set(dv["aging"].keys()) >= {"total", "buckets"}
    assert len(dv["aging"]["buckets"]) == 5
    # Active count matches parties with period transactions
    assert dv["active_count"] == sum(1 for row in dv["parties"] if row["period_count"] > 0)
    assert dv["total_period_amount"] >= 0

    r_c = client.get("/api/parties/overview?kind=customer&start=2026-10-01&end=2026-10-31")
    assert r_c.status_code == 200, r_c.text
    dc = r_c.json()
    assert dc["kind"] == "customer"
    assert len(dc["aging"]["buckets"]) == 5
    assert dc["active_count"] == sum(1 for row in dc["parties"] if row["period_count"] > 0)

    # All-time mode (no start/end)
    r_all = client.get("/api/parties/overview?kind=vendor")
    assert r_all.status_code == 200
    assert r_all.json()["start"] is None


def test_reverse_and_duplicate_transaction_preserve_dimensions(client):
    # Create a department & location and tag an existing transaction
    with SessionLocal() as db:
        dept = Dimension(kind="department", name="Engineering")
        loc = Dimension(kind="location", name="SF HQ")
        db.add_all([dept, loc])
        db.flush()
        txn = db.scalar(
            select(Transaction)
            .where(Transaction.category_account_id.is_not(None))
            .order_by(Transaction.date.desc(), Transaction.id.desc())
            .limit(1)
        )
        assert txn is not None
        txn.department_id = dept.id
        txn.location_id = loc.id
        orig_id = txn.id
        orig_cents = txn.amount_cents
        dept_id, loc_id = dept.id, loc.id
        db.commit()

    # Duplicate preserves department_id & location_id
    dup_q = "mutation DuplicateTransaction($id: Int!) { duplicate_transaction(id: $id) { id } }"
    r_dup = client.post(
        "/api/graphql",
        content=json.dumps({"query": dup_q, "variables": {"id": orig_id}}),
        headers={"content-type": "application/json"},
    )
    assert r_dup.status_code == 200, r_dup.text
    body_dup = r_dup.json()
    assert "errors" not in body_dup, body_dup
    dup_id = body_dup["data"]["duplicate_transaction"]["id"]
    with SessionLocal() as db:
        dup = db.get(Transaction, dup_id)
        assert dup is not None
        assert dup.amount_cents == orig_cents
        assert dup.department_id == dept_id
        assert dup.location_id == loc_id

    # Reverse creates opposite-sign txn with balanced journal entry & preserves dimensions
    rev_q = "mutation ReverseTransaction($id: Int!) { reverse_transaction(id: $id) { id } }"
    r_rev = client.post(
        "/api/graphql",
        content=json.dumps({"query": rev_q, "variables": {"id": orig_id}}),
        headers={"content-type": "application/json"},
    )
    assert r_rev.status_code == 200, r_rev.text
    body_rev = r_rev.json()
    assert "errors" not in body_rev, body_rev
    rev_id = body_rev["data"]["reverse_transaction"]["id"]
    with SessionLocal() as db:
        rev = db.get(Transaction, rev_id)
        assert rev is not None
        assert rev.amount_cents == -orig_cents
        assert rev.department_id == dept_id
        assert rev.location_id == loc_id
        assert rev.date == periods.today()
        assert rev.journal_entry_id is not None
        je = db.get(JournalEntry, rev.journal_entry_id)
        assert je is not None
        total_dr = sum(l.debit_cents for l in je.lines)
        total_cr = sum(l.credit_cents for l in je.lines)
        assert total_dr == total_cr == abs(orig_cents)


def test_parties_overview_activity_fields(client):
    """Customers → Activity: net money flow, 12-month trend ending with the period, transactions per month for the
    timeline pills, the Multiple Categories / Uncategorized counts and the positive category totals."""
    r = client.get("/api/parties/overview?kind=customer&start=2026-08-01&end=2026-10-31")
    assert r.status_code == 200, r.text
    d = r.json()
    assert isinstance(d["month_transaction_counts"], dict)
    assert d["uncategorized_count"] == sum(1 for row in d["parties"] if row["uncategorized"])
    assert d["multiple_categories_count"] == sum(1 for row in d["parties"] if row["multiple_categories"])
    for row in d["parties"]:
        keys = [m["key"] for m in row["trend"]]
        assert len(keys) == 12 and keys[-1] == "2026-10" and keys[0] == "2025-11"
        if row["period_count"] == 0:
            assert row["period_net"] == 0
    assert all(c["amount"] > 0 for c in d["category_totals"])
    if d["first_transaction_date"]:
        assert d["first_transaction_date"] <= d["last_transaction_date"]
