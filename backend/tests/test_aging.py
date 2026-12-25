"""AR and AP Aging, against the test bills entered in Kira on 2026-11-12 (Kira' "as of" day was
November 11): $200, $300, $400, $500 due 14, 44, 74 and 119 days earlier, and a $100 bill dated
the 12th that Kira left out."""
from datetime import date

import pytest
from sqlalchemy import select

from backend.app import aging
from backend.app.db import SessionLocal
from backend.app.models import Account, Bill, Invoice, Party

from .gqlhelp import gql

AS_OF = date(2026, 11, 11)


@pytest.fixture()
def books():
    db = SessionLocal()
    expense = db.scalars(select(Account).where(Account.type == "expense")).first()
    revenue = db.scalars(select(Account).where(Account.type == "revenue")).first()
    acme = Party(name="Kira Test Acme Cloud", kind="vendor", color="#7597e8")
    vendor_b = Party(name="Kira Test Vendor B", kind="vendor", color="#a48a5e")
    db.add_all([acme, vendor_b])
    db.flush()
    # Clear the seeded documents so only these count.
    for doc in db.scalars(select(Bill)).all() + db.scalars(select(Invoice)).all():
        db.delete(doc)
    db.flush()

    def bill(party, number, billed, due, dollars_):
        db.add(Bill(number=number, party_id=party.id, bill_date=billed, due_date=due, amount_cents=dollars_ * 100, expense_account_id=expense.id))

    bill(vendor_b, "KIRA-TEST-AP-1", date(2026, 11, 12), date(2026, 12, 12), 100)
    bill(acme, "KIRA-TEST-AP-2", date(2026, 9, 28), date(2026, 10, 28), 200)
    bill(vendor_b, "KIRA-TEST-AP-3", date(2026, 8, 29), date(2026, 9, 28), 300)
    bill(acme, "KIRA-TEST-AP-4", date(2026, 7, 30), date(2026, 8, 29), 400)
    bill(vendor_b, "KIRA-TEST-AP-5", date(2026, 6, 15), date(2026, 7, 15), 500)
    db.flush()
    yield db, acme, vendor_b, revenue
    db.rollback()
    db.close()


def test_buckets_as_kira_counted_them(books):
    db, *_ = books
    r = aging.aging(db, "ap", AS_OF)
    assert [b["name"] for b in r["buckets"]] == ["Current", "1-30 Days", "31-60 Days", "61-90 Days", "Older"]
    assert [b["amount"] for b in r["buckets"]] == [0, 200, 300, 400, 500]  # the bill dated the 12th is left out
    assert r["total"] == 1400 and r["shares"] == [0, 14, 21, 29, 36]
    # The next day it counts, as Current.
    assert aging.aging(db, "ap", date(2026, 11, 12))["buckets"][0]["amount"] == 100


def test_the_detail_by_vendor_in_name_order(books):
    db, acme, vendor_b, _revenue = books
    r = aging.aging(db, "ap", AS_OF)
    assert [p["name"] for p in r["parties"]] == ["Kira Test Acme Cloud", "Kira Test Vendor B"]
    first = r["parties"][0]
    assert [(row["number"], row["date"], row["due_date"], row["bucket"], row["amount"]) for row in first["rows"]] == [
        ("KIRA-TEST-AP-4", "2026-07-30", "2026-08-29", 3, 400),
        ("KIRA-TEST-AP-2", "2026-09-28", "2026-10-28", 1, 200),
    ]
    assert first["totals"] == [0, 200, 0, 400, 0] and first["total"] == 600
    assert r["parties"][1]["totals"] == [0, 0, 300, 0, 500] and r["parties"][1]["total"] == 800


def test_bucket_edges():
    assert [aging.bucket(d) for d in (-5, 0, 1, 30, 31, 60, 61, 90, 91)] == [0, 0, 1, 1, 2, 2, 3, 3, 4]


def test_paid_documents_drop_out_once_paid(books):
    db, acme, _vb, revenue = books
    inv = Invoice(number="KIRA-TEST-AR-1", party_id=acme.id, issue_date=date(2026, 9, 1), due_date=date(2026, 10, 1), amount_cents=25000, revenue_account_id=revenue.id, status="paid", paid_date=date(2026, 11, 5))
    db.add(inv)
    db.flush()
    assert aging.aging(db, "ar", AS_OF)["total"] == 0
    # Before it was paid it was 31-60 days overdue.
    assert aging.aging(db, "ar", date(2026, 11, 1))["buckets"][2]["amount"] == 250


def test_over_graphql(client):
    q = "query($k: String!, $d: Date!) { aging(kind: $k, as_of: $d) { kind as_of total shares buckets { name amount } parties { name total rows { number bucket } } } }"
    res = gql(client, q, {"k": "ar", "d": "2026-11-05"})
    assert not res.errors, res.message
    assert len(res.data["aging"]["buckets"]) == 5
    assert gql(client, q, {"k": "xx", "d": "2026-11-05"}).status == 400
