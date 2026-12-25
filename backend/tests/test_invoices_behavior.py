"""Invoices, as Kira behaves (recorded in the Developer Sandbox on 2026-11-14): invoices sent outside
Kira carry the "Manual Send" chip; Send by email is recorded as such; Mark as Paid takes an internal memo;
the activity log starts with "Manually created the invoice"; the invoice has a PDF to download."""
from .gqlhelp import gql

CREATE = '''mutation($i: InvoiceInput!) { create_invoice(input: $i) { id number } }'''
SEND = '''mutation($id: Int!, $d: String!, $r: [String!]) { send_invoice(id: $id, delivery: $d, recipients: $r) { id status delivery activity { kind text } } }'''
PAY = '''mutation($id: Int!, $m: String!) { pay_invoice(id: $id, memo: $m) { status } }'''
ONE = '''query($id: Int!) { invoice(id: $id) { id status delivery activity { kind text } } }'''


def _draft(client, number):
    r = gql(client, CREATE, {"i": {"customer_name": "Kira Test Customer", "number": number, "amount": 120.0, "status": "draft"}})
    assert not r.errors, r.message
    one = gql(client, ONE, {"id": r.data["create_invoice"]["id"]})
    assert not one.errors, one.message
    return one.data["invoice"]


def test_created_then_sent_manually_reads_manual_send(client):
    inv = _draft(client, "KIRA-TEST-INV-1")
    assert inv["activity"][0]["text"] == "Manually created the invoice"
    assert inv["delivery"] == ""
    sent = gql(client, SEND, {"id": inv["id"], "d": "manual", "r": None}).data["send_invoice"]
    assert sent["status"] in ("sent", "overdue") and sent["delivery"] == "manual"
    assert sent["activity"][-1]["text"] == "Marked the invoice as sent manually"


def test_sent_by_email_is_recorded(client):
    inv = _draft(client, "KIRA-TEST-INV-2")
    sent = gql(client, SEND, {"id": inv["id"], "d": "email", "r": ["ap@example.test"]}).data["send_invoice"]
    assert sent["delivery"] == "email"
    assert sent["activity"][-1]["text"] == "Sent the invoice by email to ap@example.test"


def test_mark_as_paid_keeps_the_internal_memo(client):
    inv = _draft(client, "KIRA-TEST-INV-3")
    gql(client, SEND, {"id": inv["id"], "d": "manual", "r": None})
    paid = gql(client, PAY, {"id": inv["id"], "m": "Kira test check #1234"})
    assert not paid.errors, paid.message
    after = gql(client, ONE, {"id": inv["id"]}).data["invoice"]
    assert after["status"] == "paid"
    assert after["activity"][-1]["text"].startswith("Marked as paid on ") and after["activity"][-1]["text"].endswith("(Kira test check #1234)")


def test_the_invoice_pdf(client):
    inv = _draft(client, "KIRA-TEST-INV-4")
    r = client.get(f"/api/invoices/{inv['id']}/pdf")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf" and r.content.startswith(b"%PDF")
    assert client.get("/api/invoices/999999/pdf").status_code == 404


def test_send_again_on_a_sent_invoice(client):
    """Kira keeps "Send Invoice…" on a sent invoice; sending again records it without re-posting."""
    inv = _draft(client, "KIRA-TEST-INV-5")
    gql(client, SEND, {"id": inv["id"], "d": "manual", "r": None})
    again = gql(client, SEND, {"id": inv["id"], "d": "email", "r": ["ap@example.test"]})
    assert not again.errors, again.message
    out = again.data["send_invoice"]
    assert out["delivery"] == "email" and out["status"] in ("sent", "overdue")
    assert [a["kind"] for a in out["activity"]].count("sent") == 2
