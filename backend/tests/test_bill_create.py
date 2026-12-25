"""Kira' Create Bill (/bill/draft, recorded 2026-11-26): a bill typed in by hand is saved In Review,
then approved like any other; the Bills board lists voided bills with their void date."""
from .gqlhelp import gql

CREATE = '''mutation($i: BillCreateInput!) { create_bill_draft(input: $i) { id status source number vendor vendor_new amount items_amount
  memo reference due_date lines { description qty price account_id } activity { kind text } approver { id } } }'''


def test_create_bill_saves_in_review_and_approves(client):
    r = gql(client, CREATE, {"i": {
        "vendor_name": "Kira Test Create Vendor", "vendor_kind": "business", "vendor_email": "kira-test@example.com",
        "number": "KIRA-TEST-C1", "reference": "PO 7", "memo": "Kira test memo", "bill_date": "2026-11-02", "due_date": "2026-12-02",
        "lines": [{"description": "Kira test item A", "qty": 2, "price": 10.5}, {"description": "Kira test item B", "qty": 1, "price": 4}],
    }})
    assert not r.errors, r.message
    b = r.data["create_bill_draft"]
    assert b["status"] == "review" and b["source"] == "manual" and not b["vendor_new"]
    assert b["number"] == "KIRA-TEST-C1" and b["vendor"] == "Kira Test Create Vendor" and b["reference"] == "PO 7"
    assert b["amount"] == b["items_amount"] == 25.0 and len(b["lines"]) == 2 and all(l["account_id"] for l in b["lines"])
    assert [a["text"] for a in b["activity"]] == ["Bill created"]
    ok = gql(client, '''mutation($id: Int!) { approve_bill(id: $id) { status } }''', {"id": b["id"]})
    assert not ok.errors, ok.message
    assert ok.data["approve_bill"]["status"] == "open"


def test_create_bill_needs_valid_dates_and_lists_void_date(client):
    bad = gql(client, CREATE, {"i": {"vendor_name": "Kira Test Create Vendor", "bill_date": "2026-11-10", "due_date": "2026-11-01"}})
    assert bad.errors and "due date" in bad.message
    r = gql(client, CREATE, {"i": {"vendor_name": "Kira Test Create Vendor", "approver_set": True, "approver_id": None,
                                  "lines": [{"description": "Kira test", "qty": 1, "price": 30}]}})
    bid = r.data["create_bill_draft"]["id"]
    assert r.data["create_bill_draft"]["approver"] is None
    assert not gql(client, '''mutation($id: Int!) { approve_bill(id: $id) { status } }''', {"id": bid}).errors
    assert not gql(client, '''mutation($id: Int!) { void_bill(id: $id, memo: "") { status } }''', {"id": bid}).errors
    rows = gql(client, '''{ bills { id status void_date days_overdue } }''').data["bills"]
    row = next(x for x in rows if x["id"] == bid)
    assert row["status"] == "voided" and row["void_date"] and row["days_overdue"] == 0
