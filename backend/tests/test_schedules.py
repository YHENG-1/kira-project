"""Kira' Schedules (firm only): a fixed asset depreciated and a prepaid expense recognised in equal month-end amounts,
the last taking the rounding; the list page's cards and groups; editing re-posts only what changes; disposal; delete."""
from datetime import date

from sqlalchemy import select

from backend.app.db import session_for
from backend.app.models import Account, JournalEntry, Party, Transaction

from .test_firm_affiliation import firm  # noqa: F401  (fixture)
from .test_onboarding_behavior import PROFILE


def _account(db, name, type_, subtype, detail=""):
    a = db.scalar(select(Account).where(Account.name == name, Account.type == type_))
    if a is None:
        code = str(90000 + db.query(Account).count())
        a = Account(code=code, name=name, type=type_, subtype=subtype, detail=detail)
        db.add(a)
        db.flush()
    return a


def _seed(client):
    with session_for(client) as db:
        bank = _account(db, "Kira Test Bank", "asset", "bank")
        comp = _account(db, "Computer Assets", "asset", "fixed", "fixed_assets")
        _account(db, "Accumulated Depreciation - Computer Assets", "asset", "fixed", "fixed_assets")
        _account(db, "Fixed Assets Depreciation", "expense", "other", "depreciation_amortization")
        pre = _account(db, "Prepaid Insurance", "asset", "current", "prepaid_expenses")
        _account(db, "Insurance", "expense", "opex", "general_operations")
        _account(db, "Kira Test Gain/Loss on Disposal", "revenue", "other")
        vendor = Party(name="Kira Test Computer Shop", kind="vendor") if hasattr(Party, "kind") else Party(name="Kira Test Computer Shop")
        db.add(vendor)
        db.flush()
        laptop = Transaction(date=date(2025, 12, 23), raw_description="KIRA TEST LAPTOP", description="Kira Test Laptop", amount_cents=-268717,
                             source_account_id=bank.id, category_account_id=comp.id, party_id=vendor.id, status="categorized")
        policy = Transaction(date=date(2026, 7, 19), raw_description="KIRA TEST INSURANCE", description="Kira Test Insurance", amount_cents=-104650,
                             source_account_id=bank.id, category_account_id=None, status="needs_review")
        db.add_all([laptop, policy])
        db.commit()
        return laptop.id, policy.id, pre.id


def test_schedules_like_kira(firm):
    c, _firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    laptop, policy, prepaid_id = _seed(client)
    # New Schedule suggests purchases filed to a fixed-asset or prepaid category; a lookup finds the rest.
    sug = c.get("/api/schedules/transactions", headers=h).json()
    assert sug["suggested"] and [t["id"] for t in sug["transactions"]] == [laptop]
    assert sug["transactions"][0]["kind"] == "fixed_asset"
    found = c.get("/api/schedules/transactions", params={"q": "insurance"}, headers=h).json()
    assert [t["id"] for t in found["transactions"]] == [policy]

    # A computer: 60 months from the purchase, Fixed Assets Depreciation / Accumulated Depreciation - Computer Assets.
    d = c.get("/api/schedules/defaults", params={"kind": "fixed_asset", "specialization": "Computer", "transaction_id": laptop}, headers=h).json()
    assert d["months"] == 60 and d["amount"] == 2687.17 and d["name"] == "Fixed Asset"
    pv = c.post("/api/schedules/preview", json={**d, "name": "Kira Test Laptop"}, headers=h).json()
    assert len(pv["entries"]) == 60 and pv["entries"][0] == {**pv["entries"][0], "date": "2025-12-31", "amount": 44.79}
    assert pv["entries"][-1]["date"] == "2030-11-30" and pv["entries"][-1]["amount"] == 44.56  # takes the rounding
    assert [e["title"] for e in pv["events"]] == ["Purchased", "Placed Into Service"]
    assert pv["events"][1]["text"] == "Item was placed into service and will depreciate for 60 months"
    assert c.get("/api/schedules", headers=h).json()["groups"] == []  # a preview saves nothing
    s = c.post("/api/schedules", json={**d, "name": "Kira Test Laptop"}, headers=h).json()
    assert s["number"] == 1 and s["remaining"] < 2687.17
    with session_for(client) as db:
        assert db.query(JournalEntry).filter(JournalEntry.source == "schedule", JournalEntry.ref_id == s["id"]).count() == 60

    # A prepaid policy: 12 months; the uncategorised purchase is filed to the prepaid category.
    d2 = c.get("/api/schedules/defaults", params={"kind": "prepaid_expense", "specialization": "Insurance", "transaction_id": policy}, headers=h).json()
    assert d2["months"] == 12 and d2["expense_account_id"]
    p = c.post("/api/schedules", json={**d2, "asset_account_id": prepaid_id, "name": "Kira Test Policy"}, headers=h).json()
    amounts = [e["amount"] for e in p["entries"]]
    assert amounts == [87.21] * 11 + [87.19] and p["entries"][0]["date"] == "2026-07-31" and p["entries"][-1]["date"] == "2027-06-30"
    assert p["events"][1]["title"] == "Activated" and p["events"][1]["text"].endswith("will continue until July 18, 2027")
    with session_for(client) as db:
        t = db.get(Transaction, policy)
        assert t.category_account_id == prepaid_id and t.status == "categorized"
    assert c.post("/api/schedules", json={**d2, "asset_account_id": prepaid_id}, headers=h).status_code == 409  # one per purchase

    # The list for November 2026: the month's totals and the schedules grouped by category.
    page = c.get("/api/schedules", params={"month": "2026-11"}, headers=h).json()
    assert page["cards"]["fixed_asset"]["total"] == 44.79 and page["cards"]["prepaid_expense"]["total"] == 87.21
    assert len(page["cards"]["fixed_asset"]["bars"]) == 12
    assert [(g["kind_label"], g["account"]["name"], g["count"]) for g in page["groups"]] == [("Fixed Asset", "Computer Assets", 1), ("Prepaid Expense", "Prepaid Insurance", 1)]
    row = page["groups"][0]["schedules"][0]
    assert row["months_left"] == 48 and row["remaining"] == round(2687.17 - 12 * 44.79, 2)
    assert c.get("/api/schedules", params={"month": "2026-11", "q": "policy"}, headers=h).json()["groups"][0]["kind"] == "prepaid_expense"
    # A quarter (Kira: /schedules/2026/quarter/4): the cards total the three months, captioned "Q4 2026", with twelve
    # quarterly bars ending with this one (each bar carries its own caption and count for the hover).
    qp = c.get("/api/schedules", params={"month": "2026-12", "span": "quarter"}, headers=h).json()
    fa = qp["cards"]["fixed_asset"]
    assert fa["period"] == "Q4 2026" and fa["total"] == round(3 * 44.79, 2) and fa["count"] == 1
    assert len(fa["bars"]) == 12 and fa["bars"][-1]["label"] == "Q4 2026" and fa["bars"][-2]["label"] == "Q3 2026"
    assert fa["bars"][-5] == {"month": "2025-12", "label": "Q4 2025", "total": 44.79, "count": 1}  # bought in December
    assert qp["cards"]["prepaid_expense"]["total"] == round(3 * 87.21, 2)
    assert page["cards"]["fixed_asset"]["period"] == "Nov 2026"
    assert c.get("/api/schedules", params={"span": "week"}, headers=h).status_code == 422

    # Shortening the life re-posts; disposing stops depreciation and books the disposal against the gain/loss category.
    full = c.get(f"/api/schedules/{s['id']}", headers=h).json()
    body = {**d, "name": "Kira Test Laptop", "months": 36}
    assert len(c.put(f"/api/schedules/{s['id']}", json=body, headers=h).json()["entries"]) == 36
    with session_for(client) as db:
        gl = db.scalar(select(Account).where(Account.name == "Kira Test Gain/Loss on Disposal")).id
        cash = db.scalar(select(Account).where(Account.name == "Kira Test Bank")).id
    gone = c.put(f"/api/schedules/{s['id']}", json={**body, "disposed_on": "2026-03-15", "proceeds": 2000, "gain_loss_account_id": gl, "cash_account_id": cash}, headers=h).json()
    periodic = [e for e in gone["entries"] if e["kind"] == "periodic"]
    assert [e["date"] for e in periodic] == ["2025-12-31", "2026-01-31", "2026-02-28"]
    assert gone["entries"][-1]["kind"] == "disposal" and gone["events"][-1]["title"] == "Disposed" and gone["remaining"] == 0
    with session_for(client) as db:
        je = db.scalar(select(JournalEntry).where(JournalEntry.source == "schedule", JournalEntry.ref_id == s["id"], JournalEntry.date == date(2026, 3, 15)))
        lines = {l.account_id: (l.debit_cents, l.credit_cents) for l in je.lines}
        acc = round(sum(e["amount"] for e in periodic) * 100)
        gain = 200000 + acc - 268717
        assert lines[cash] == (200000, 0) and lines[gl] == ((0, gain) if gain >= 0 else (-gain, 0))
        assert sum(d for d, _ in lines.values()) == sum(c_ for _, c_ in lines.values())
    assert full["transaction"]["id"] == laptop and full["party"]["name"] == "Kira Test Computer Shop"

    # Deleting takes its entries with it.
    assert c.delete(f"/api/schedules/{p['id']}", headers=h).json() == {"deleted": p["id"]}
    with session_for(client) as db:
        assert db.query(JournalEntry).filter(JournalEntry.source == "schedule", JournalEntry.ref_id == p["id"]).count() == 0


def test_schedules_are_only_for_businesses_with_a_firm(firm):
    c, _firm_slug, _client = firm
    own = c.post("/api/onboard/company", json={**PROFILE, "company_name": "Kira Test Own Business"})
    assert own.status_code == 200, own.text
    r = c.get("/api/schedules", headers={"x-kira-legal-entity": own.json()["slug"]})
    assert r.status_code == 404 and "accounting firm" in r.json()["detail"]


def test_existing_depreciation_and_import_like_kira(firm):
    import base64
    c, _firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    laptop, _policy, _pre = _seed(client)
    d = c.get("/api/schedules/defaults", params={"kind": "fixed_asset", "specialization": "Computer", "transaction_id": laptop}, headers=h).json()
    # $2,687.17 over 60 months from Dec 2025; $500 was already booked elsewhere through Mar 2026: Kira posts the other
    # $2,187.17 over the 56 months from April.
    pv = c.post("/api/schedules/preview", json={**d, "existing_depreciation": 500, "cutover_date": "2026-03-31"}, headers=h).json()
    assert pv["entries"][0]["date"] == "2026-04-30" and len(pv["entries"]) == 56
    assert round(sum(e["amount"] for e in pv["entries"]), 2) == 2187.17
    assert "already depreciated through March 31, 2026" in pv["events"][1]["text"]
    assert c.post("/api/schedules/preview", json={**d, "existing_depreciation": 500}, headers=h).status_code == 422

    # Import: one row per schedule; with a cut-over, what it would have booked by then counts as booked elsewhere.
    csv = ("Name,Type,Asset Type,Category,Amount,Start Date,Useful Life,Vendor\n"
           "Kira Test Printer,Fixed Asset,Printer,Computer Assets,1200,2026-01-15,24,Kira Test Computer Shop\n"
           "Kira Test Rent,Prepaid Expense,Rent,Prepaid Insurance,6000,2026-06-01,12,\n"
           "Kira Test Broken,Fixed Asset,,Computer Assets,,2026-01-01,12,\n")
    body = {"filename": "kira-test-schedules.csv", "data_base64": base64.b64encode(csv.encode()).decode(), "cutover_date": "2026-06-30"}
    dry = c.post("/api/schedules/import", json=body, headers=h).json()
    assert dry["created"] == [] and [r["errors"] for r in dry["rows"]] == [[], [], ["No amount"]]
    assert dry["rows"][0]["existing_depreciation"] == 300.0  # Jan–Jun at $50
    assert dry["rows"][1]["kind"] == "prepaid_expense" and dry["rows"][1]["existing_depreciation"] == 500.0
    assert c.get("/api/schedules", headers=h).json()["total_schedules"] == 0
    done = c.post("/api/schedules/import", json={**body, "commit": True}, headers=h).json()
    assert len(done["created"]) == 2
    printer = c.get(f"/api/schedules/{done['created'][0]}", headers=h).json()
    assert printer["entries"][0]["date"] == "2026-07-31" and len(printer["entries"]) == 18 and printer["party"]["name"] == "Kira Test Computer Shop"
    assert printer["amount"] == 1200.0


def test_category_trend_like_kira(firm):
    c, _firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    laptop, _p, _q = _seed(client)
    from backend.app.ledger import post_transaction
    with session_for(client) as db:
        post_transaction(db, db.get(Transaction, laptop))
        db.commit()
        comp = db.scalar(select(Account).where(Account.name == "Computer Assets")).id
    t = c.get("/api/category-trend", params={"account_id": comp, "end": "2026-11"}, headers=h).json()
    assert t["kind"] == "balance" and len(t["points"]) == 12 and t["points"][-1]["month"] == "2026-11"
    assert t["points"][0]["value"] == 2687.17  # bought Dec 2025, still on the books
    g = c.get("/api/category-trend", params={"group": "opex", "end": "2026-11"}, headers=h).json()
    assert g["kind"] == "activity" and len(g["points"]) == 12
