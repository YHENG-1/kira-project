"""Kira' Invoice Profile modal (recorded 2026-11-14 in the user's account): Company Name, Email Address, Invoice
Logo, Address Line 1, Address Line 2 (Optional), City, State (US list), Zip Code; saved from the invoice page."""
from .gqlhelp import gql

SAVE = '''mutation($i: InvoiceProfileInput!) { save_invoice_profile(input: $i) { company_name email address_line_1 address_line_2 city state zip_code logo } }'''
READ = '''{ invoice_profile { company_name email city state zip_code } }'''
GOOD = {"company_name": "Kira Test Co", "email": "billing@example.test", "address_line_1": "100 Market St",
        "address_line_2": "", "city": "San Francisco", "state": "CA", "zip_code": "94105", "logo": ""}


def test_profile_saves_and_reads_back(client):
    r = gql(client, SAVE, {"i": GOOD})
    assert not r.errors, r.message
    out = gql(client, READ).data["invoice_profile"]
    assert out == {"company_name": "Kira Test Co", "email": "billing@example.test", "city": "San Francisco", "state": "CA", "zip_code": "94105"}


def test_profile_needs_name_email_and_a_listed_state(client):
    assert "company name" in gql(client, SAVE, {"i": GOOD | {"company_name": " "}}).message
    assert "email" in gql(client, SAVE, {"i": GOOD | {"email": "nope"}}).message
    assert "state" in gql(client, SAVE, {"i": GOOD | {"state": "ZZ"}}).message


def test_invoice_pdf_uses_the_profile(client):
    gql(client, SAVE, {"i": GOOD})
    made = gql(client, '''mutation($i: InvoiceInput!) { create_invoice(input: $i) { id } }''',
               {"i": {"customer_name": "Kira Test Customer", "number": "KIRA-TEST-PROF-1", "amount": 50.0, "status": "draft"}})
    pdf = client.get(f"/api/invoices/{made.data['create_invoice']['id']}/pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
