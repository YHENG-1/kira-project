"""Kira' bill page (recorded 2026-11-14): Activity Log, Void Bill…, comments, the Vendor panel."""
from .gqlhelp import gql

DETAIL = '''query($id: Int!) { bill(id: $id) { status activity { kind text } vendor_month_label vendor_series { label amount }
  vendor_recent { number } journal_lines { account_name debit credit } void_date void_reason } }'''
VOID = '''mutation($id: Int!, $m: String!) { void_bill(id: $id, memo: $m) { status void_reason activity { text } journal_lines { debit } } }'''
PAY = '''mutation($id: Int!, $m: String!) { pay_bill(id: $id, memo: $m) { status } }'''


def _open_bill(client, number):
    r = gql(client, '''mutation($i: BillInput!) { create_bill(input: $i) { id } }''',
            {"i": {"vendor_name": "Kira Test Vendor", "number": number, "amount": 200.0}})
    assert not r.errors, r.message
    return r.data["create_bill"]["id"]


def test_activity_and_vendor_panel(client):
    bid = _open_bill(client, "KIRA-TEST-B1")
    _open_bill(client, "KIRA-TEST-B2")
    d = gql(client, DETAIL, {"id": bid}).data["bill"]
    assert [a["text"] for a in d["activity"]][:1] == ["Bill created"]
    assert len(d["vendor_series"]) == 10 and d["vendor_month_label"]
    assert any(r["number"] == "KIRA-TEST-B2" for r in d["vendor_recent"])
    assert sum(j["debit"] for j in d["journal_lines"]) == sum(j["credit"] for j in d["journal_lines"]) == 200


def test_void_takes_the_bill_out_of_the_books(client):
    bid = _open_bill(client, "KIRA-TEST-B3")
    out = gql(client, VOID, {"id": bid, "m": "Kira test duplicate"})
    assert not out.errors, out.message
    v = out.data["void_bill"]
    assert v["status"] == "voided" and v["void_reason"] == "Kira test duplicate" and v["journal_lines"] == []
    assert v["activity"][-1]["text"] == "Voided the bill (Kira test duplicate)"
    assert "already void" in gql(client, VOID, {"id": bid, "m": ""}).message
    assert "can't be paid" in gql(client, PAY, {"id": bid, "m": ""}).message


def test_paid_bills_cannot_be_voided_and_payment_is_logged(client):
    bid = _open_bill(client, "KIRA-TEST-B4")
    assert not gql(client, PAY, {"id": bid, "m": "Kira test check 9"}).errors
    d = gql(client, DETAIL, {"id": bid}).data["bill"]
    assert d["activity"][-1]["text"].startswith("Marked as paid on ") and d["activity"][-1]["text"].endswith("(Kira test check 9)")
    assert "hasn't been paid" in gql(client, VOID, {"id": bid, "m": ""}).message


def test_comments(client):
    bid = _open_bill(client, "KIRA-TEST-B5")
    r = gql(client, '''mutation($id: Int!) { comment_on_bill(id: $id, text: "Kira test note") { activity { kind text } } }''', {"id": bid})
    assert r.data["comment_on_bill"]["activity"][-1] == {"kind": "comment", "text": "Kira test note"}
