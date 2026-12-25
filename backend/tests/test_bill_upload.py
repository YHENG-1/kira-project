"""Upload Bill: a supplier's invoice read into a bill In Review, checked, and approved, as Kira
did with the test invoice KIRA-TEST-UP-1 on 2026-11-12."""
import base64
import io
import json
from datetime import date

import pytest
from reportlab.lib.pagesizes import LETTER
from reportlab.pdfgen import canvas
from sqlalchemy import select

from backend.app import aging, bill_upload
from backend.app.db import SessionLocal
from backend.app.models import Bill, Document, JournalEntry, Party

from .gqlhelp import gql

TODAY = date(2026, 11, 12)


def invoice_pdf(vendor="Kira Test Supplies Co.", number="KIRA-TEST-UP-1") -> bytes:
    """The same layout as the test invoice uploaded to Kira."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=LETTER)
    w, h = LETTER
    m = 58
    c.setFont("Helvetica-Bold", 20)
    c.drawString(m, h - m, vendor)
    c.setFont("Helvetica", 10)
    for i, t in enumerate(["100 Example Street", "Testville, TS 00000", "accounts@example.com"]):
        c.drawString(m, h - m - 18 - i * 13, t)
    c.setFont("Helvetica-Bold", 26)
    c.drawRightString(w - m, h - m, "INVOICE")
    c.setFont("Helvetica", 10)
    for i, (k, v) in enumerate([("Invoice #", number), ("Invoice Date", "Oct 1, 2026"), ("Due Date", "Oct 31, 2026"), ("Terms", "Net 30")]):
        c.drawRightString(w - m - 110, h - m - 24 - i * 14, k)
        c.drawRightString(w - m, h - m - 24 - i * 14, v)
    c.drawString(m, h - m - 110, "BILL TO")
    c.drawString(m, h - m - 125, "Yee Heng")
    y = h - m - 170
    c.setFont("Helvetica-Bold", 10)
    c.drawString(m + 8, y, "Description")
    c.drawRightString(w - m - 200, y, "Qty")
    c.drawRightString(w - m - 100, y, "Unit Price")
    c.drawRightString(w - m - 8, y, "Amount")
    c.setFont("Helvetica", 10)
    for desc, q, p in [("Office supplies (pens, notebooks)", 2, 45.0), ("Printer paper, 5 reams", 1, 32.5), ("Shipping", 1, 12.5)]:
        y -= 24
        c.drawString(m + 8, y, desc)
        c.drawRightString(w - m - 200, y, str(q))
        c.drawRightString(w - m - 100, y, f"${p:,.2f}")
        c.drawRightString(w - m - 8, y, f"${q * p:,.2f}")
    for label, value in (("Subtotal", 135.0), ("Tax", 0.0), ("Total Due", 135.0)):
        y -= 20
        c.drawRightString(w - m - 100, y, label)
        c.drawRightString(w - m - 8, y, f"${value:,.2f}")
    c.drawString(m, m, "TEST DOCUMENT for software testing only.")
    c.save()
    return buf.getvalue()


@pytest.fixture()
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.close()


def test_the_invoice_is_read_into_a_bill_in_review(db):
    bill = bill_upload.upload(db, "KIRA-TEST-UP-1.pdf", invoice_pdf(), "Test Admin", TODAY)
    d = bill_upload.detail(db, bill, TODAY)
    assert d["status"] == "review" and d["source"] == "upload"
    assert (d["vendor"], d["vendor_email"], d["number"]) == ("Kira Test Supplies Co.", "accounts@example.com", "KIRA-TEST-UP-1")
    assert (d["bill_date"], d["due_date"], d["amount"], d["days_overdue"]) == ("2026-10-01", "2026-10-31", 135.0, 12)
    assert [(l["description"], l["qty"], l["price"]) for l in d["lines"]] == [
        ("Office supplies (pens, notebooks)", 2.0, 45.0),
        ("Printer paper, 5 reams", 1.0, 32.5),
        ("Shipping", 1.0, 12.5),
    ]
    assert len({l["account_id"] for l in d["lines"]}) == 1  # one category for every line, as Kira picks
    assert d["lines"][0]["account_name"] == "Office Supplies"  # as Kira picked for this invoice
    assert set(d["read_fields"]) == {"vendor", "number", "bill_date", "due_date", "lines", "total"}
    assert d["vendor_new"] and db.get(Document, d["document_id"]).kind == "bill"
    # Not in the books yet: no entry, not owed in AP Aging.
    assert bill.journal_entry_id is None
    assert "Kira Test Supplies Co." not in [p["name"] for p in aging.aging(db, "ap", TODAY)["parties"]]


def test_a_new_vendor_must_be_completed_before_approving(db):
    bill = bill_upload.upload(db, "KIRA-TEST-UP-1.pdf", invoice_pdf(), "Test Admin", TODAY)
    with pytest.raises(bill_upload.BillRefused, match="Complete the vendor profile before approving."):
        bill_upload.approve(db, bill.id)
    with pytest.raises(bill_upload.BillRefused, match="Choose Business or Individual"):
        bill_upload.complete_vendor(db, bill.id, "Kira Test Supplies Co.", "", "")
    bill_upload.complete_vendor(db, bill.id, "Kira Test Supplies Co.", "business", "accounts@example.com")
    bill_upload.approve(db, bill.id)
    assert bill.status == "open"
    entry = db.get(JournalEntry, bill.journal_entry_id)
    assert entry.date == date(2026, 10, 1)
    assert sum(l.debit_cents for l in entry.lines) == sum(l.credit_cents for l in entry.lines) == 13500
    # Now owed, 12 days past due: 1-30 Days.
    r = aging.aging(db, "ap", TODAY)
    supplier = next(p for p in r["parties"] if p["name"] == "Kira Test Supplies Co.")
    assert supplier["totals"] == [0, 135.0, 0, 0, 0]
    with pytest.raises(bill_upload.BillRefused, match="already been approved"):
        bill_upload.approve(db, bill.id)


def test_corrections_while_in_review(db):
    bill = bill_upload.upload(db, "KIRA-TEST-UP-1.pdf", invoice_pdf(), "Test Admin", TODAY)
    bill_upload.update(db, bill.id, {"number": "KIRA-TEST-UP-1A"})
    d = bill_upload.detail(db, bill, TODAY)
    assert d["number"] == "KIRA-TEST-UP-1A" and "number" not in d["read_fields"] and "vendor" in d["read_fields"]
    # Items that don't add up to the bill amount stop approval.
    bill_upload.complete_vendor(db, bill.id, "Kira Test Supplies Co.", "business", "")
    bill_upload.update(db, bill.id, {"lines": [{"description": "Office supplies", "qty": 1, "price": 100, "account_id": d["lines"][0]["account_id"]}]})
    with pytest.raises(bill_upload.BillRefused, match="The items add up to \\$100.00, not the bill amount of \\$135.00"):
        bill_upload.approve(db, bill.id)
    with pytest.raises(bill_upload.BillRefused, match="due date can't be before"):
        bill_upload.update(db, bill.id, {"due_date": "2026-09-01"})


def test_a_known_vendor_is_not_new_and_keeps_its_category(db):
    first = bill_upload.upload(db, "a.pdf", invoice_pdf(), "Test Admin", TODAY)
    bill_upload.complete_vendor(db, first.id, "Kira Test Supplies Co.", "business", "")
    chosen = bill_upload.detail(db, first, TODAY)["lines"][0]["account_id"]
    bill_upload.approve(db, first.id)
    second = bill_upload.upload(db, "b.pdf", invoice_pdf(number="KIRA-TEST-UP-2"), "Test Admin", TODAY)
    d = bill_upload.detail(db, second, TODAY)
    assert not d["vendor_new"] and d["lines"][0]["account_id"] == chosen


def test_drafts_can_be_deleted_and_are_not_paid(db, client):
    bill = bill_upload.upload(db, "KIRA-TEST-UP-1.pdf", invoice_pdf(), "Test Admin", TODAY)
    db.commit()
    res = gql(client, "mutation($id: Int!) { pay_bill(id: $id) { status } }", {"id": bill.id})
    assert res.status == 400
    bill_upload.delete_draft(db, bill.id)
    db.commit()
    assert db.get(Bill, bill.id) is None


def test_over_graphql(client):
    q = "mutation($f: String!, $b: String!) { upload_bill(filename: $f, file_base64: $b) { id status vendor number amount vendor_new read_fields lines { description qty price account_name } } }"
    res = gql(client, q, {"f": "KIRA-TEST-UP-1.pdf", "b": base64.b64encode(invoice_pdf()).decode()})
    assert not res.errors, res.message
    up = res.data["upload_bill"]
    assert up["status"] == "review" and up["amount"] == 135.0 and up["vendor_new"] and len(up["lines"]) == 3
    listed = gql(client, "{ bills { id status source read } }").data["bills"]
    assert {"id": up["id"], "status": "review", "source": "upload", "read": True} in listed
    res = gql(client, "mutation($id: Int!) { approve_bill(id: $id) { status } }", {"id": up["id"]})
    assert res.status == 400 and "Complete the vendor profile before approving." in res.message
    gql(client, 'mutation($id: Int!) { complete_bill_vendor(id: $id, name: "Kira Test Supplies Co.", kind: "business") { vendor_new } }', {"id": up["id"]})
    assert gql(client, "mutation($id: Int!) { approve_bill(id: $id) { status } }", {"id": up["id"]}).data["approve_bill"]["status"] == "open"
    bad = gql(client, q, {"f": "notes.txt", "b": base64.b64encode(b"hello").decode()})
    assert bad.status == 400 and "PDF, PNG or JPG" in bad.message


def test_bill_approval_workflow(db, client):
    q = "mutation($f: String!, $b: String!) { upload_bill(filename: $f, file_base64: $b) { id status } }"
    up = gql(client, q, {"f": "KIRA-TEST-UP-2.pdf", "b": base64.b64encode(invoice_pdf(number="KIRA-TEST-UP-2")).decode()}).data["upload_bill"]
    gql(client, 'mutation($id: Int!) { complete_bill_vendor(id: $id, name: "Kira Test Supplies Co.", kind: "business") { vendor_new } }', {"id": up["id"]})

    submitted = gql(client, "mutation($id: Int!) { submit_bill_for_approval(id: $id) { status } }", {"id": up["id"]})
    assert not submitted.errors and submitted.data["submit_bill_for_approval"]["status"] == "pending_approval"
    assert "Kira Test Supplies Co." not in [p["name"] for p in aging.aging(db, "ap", TODAY)["parties"]]

    unpaid = gql(client, "mutation($id: Int!) { pay_bill(id: $id) { status } }", {"id": up["id"]})
    assert unpaid.status == 400

    returned = gql(client, "mutation($id: Int!) { return_bill_to_review(id: $id) { status } }", {"id": up["id"]})
    assert not returned.errors and returned.data["return_bill_to_review"]["status"] == "review"

    gql(client, "mutation($id: Int!) { submit_bill_for_approval(id: $id) { status } }", {"id": up["id"]})
    approved = gql(client, "mutation($id: Int!) { approve_bill(id: $id) { status } }", {"id": up["id"]})
    assert not approved.errors and approved.data["approve_bill"]["status"] == "open"
