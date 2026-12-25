"""Kira' bill collaboration (recorded 2026-11-14 in the user's account): the per-bill Approver picker,
Add document, comments with "Assign to someone…", and catalog ids on invoice lines."""
import base64

from .conftest import ADMIN, MEMBER
from .gqlhelp import gql
from .test_bill_upload import invoice_pdf

UPLOAD = "mutation($f: String!, $b: String!) { upload_bill(filename: $f, file_base64: $b) { id status approver { id name } } }"
SET = "mutation($id: Int!, $u: Int) { set_bill_approver(id: $id, user_id: $u) { approver { id name email } activity { kind text } } }"
ADD = "mutation($id: Int!, $f: String!, $b: String!) { add_bill_document(id: $id, filename: $f, file_base64: $b) { documents { id name pages } activity { text } } }"
COMMENT = "mutation($id: Int!, $t: String!, $a: Int) { comment_on_bill(id: $id, text: $t, assignee_id: $a) { activity { kind text assignee } } }"


def _review_bill(client, number="KIRA-TEST-CO-1"):
    r = gql(client, UPLOAD, {"f": f"{number}.pdf", "b": base64.b64encode(invoice_pdf(number=number)).decode()})
    assert not r.errors, r.message
    return r.data["upload_bill"]


def _team(client):
    return gql(client, "{ team { id name email } }").data["team"]


def test_team_lists_emails_for_the_picker(client, member):
    team = _team(client)
    assert len(team) >= 2 and all(p["email"] for p in team)


def test_approver_defaults_to_settings_then_can_be_changed(client, member):
    team = _team(client)
    me_id = next(p["id"] for p in team if p["email"] == ADMIN["email"])
    assert not gql(client, "mutation($u: Int) { update_settings(input: {bill_approver_id: $u}) { bill_approver { id } } }", {"u": me_id}).errors
    bill = _review_bill(client)
    assert bill["approver"]["id"] == me_id
    other = next(p for p in team if p["id"] != me_id)
    d = gql(client, SET, {"id": bill["id"], "u": other["id"]}).data["set_bill_approver"]
    assert d["approver"]["id"] == other["id"] and d["approver"]["email"] == other["email"]
    assert d["activity"][-1] == {"kind": "approver", "text": f"Set the approver to {other['name']}"}
    none = gql(client, SET, {"id": bill["id"], "u": None}).data["set_bill_approver"]
    assert none["approver"] is None and none["activity"][-1]["text"] == "Removed the approver"
    assert "wasn't found" in gql(client, SET, {"id": bill["id"], "u": 99999}).message


def test_approver_is_fixed_once_approved(client):
    bill = _review_bill(client, "KIRA-TEST-CO-2")
    gql(client, "mutation($id: Int!) { complete_bill_vendor(id: $id, name: \"Kira Test Supplies Co.\", kind: \"business\") { id } }", {"id": bill["id"]})
    assert not gql(client, "mutation($id: Int!) { approve_bill(id: $id) { status } }", {"id": bill["id"]}).errors
    assert "already been approved" in gql(client, SET, {"id": bill["id"], "u": None}).message


def test_add_document_keeps_every_file_with_the_bill(client):
    bill = _review_bill(client, "KIRA-TEST-CO-3")
    out = gql(client, ADD, {"id": bill["id"], "f": "KIRA-TEST-receipt.pdf", "b": base64.b64encode(invoice_pdf(number="KIRA-TEST-R")).decode()})
    assert not out.errors, out.message
    docs = out.data["add_bill_document"]["documents"]
    assert [d["name"] for d in docs] == ["KIRA-TEST-CO-3.pdf", "KIRA-TEST-receipt.pdf"] and docs[1]["pages"] >= 1
    assert out.data["add_bill_document"]["activity"][-1]["text"] == "Attached KIRA-TEST-receipt.pdf"
    assert client.get(f"/api/vault/{docs[1]['id']}/file").status_code == 200
    bad = gql(client, ADD, {"id": bill["id"], "f": "notes.txt", "b": base64.b64encode(b"hello").decode()})
    assert "PDF, PNG or JPG" in bad.message
    # deleting the bill leaves its documents in the Vault
    assert not gql(client, "mutation($id: Int!) { delete_bill_draft(id: $id) }", {"id": bill["id"]}).errors
    assert client.get(f"/api/vault/{docs[1]['id']}/file").status_code == 200


def test_comment_can_be_assigned(client, member):
    bill = _review_bill(client, "KIRA-TEST-CO-4")
    other = next(p for p in _team(client) if p["email"] == MEMBER["email"])
    r = gql(client, COMMENT, {"id": bill["id"], "t": "Kira test: please check the total", "a": other["id"]})
    assert not r.errors, r.message
    assert r.data["comment_on_bill"]["activity"][-1] == {"kind": "comment", "text": "Kira test: please check the total", "assignee": other["name"]}
    plain = gql(client, COMMENT, {"id": bill["id"], "t": "Kira test note", "a": None}).data["comment_on_bill"]["activity"][-1]
    assert plain["assignee"] == ""
    assert "wasn't found" in gql(client, COMMENT, {"id": bill["id"], "t": "x", "a": 99999}).message


def test_item_revenue_follows_the_catalog_id_not_the_name(client):
    save = '''mutation($i: CatalogItemInput!) { save_catalog_item(input: $i) { id } }'''
    item_id = gql(client, save, {"i": {"name": "Kira Test Picked Item", "variants": [{"sell_price": 50}]}}).data["save_catalog_item"]["id"]
    made = gql(client, '''mutation($i: InvoiceInput!) { create_invoice(input: $i) { id } }''',
               {"i": {"customer_name": "Kira Test Customer", "number": "KIRA-TEST-CAT-ID", "status": "approved",
                      "lines": [{"item": "Renamed on the invoice", "product_id": item_id, "qty": 2, "unit_price": 50}]}})
    assert not made.errors, made.message
    inv = gql(client, "query($id: Int!) { invoice(id: $id) { lines { item product_id } } }", {"id": made.data["create_invoice"]["id"]})
    assert inv.data["invoice"]["lines"][0]["product_id"] == item_id
    item = next(i for i in gql(client, "{ catalog_items { id revenue sales_count } }").data["catalog_items"] if i["id"] == item_id)
    assert item["revenue"] == 100 and item["sales_count"] == 1
    bad = gql(client, '''mutation($i: InvoiceInput!) { create_invoice(input: $i) { id } }''',
              {"i": {"customer_name": "Kira Test Customer", "lines": [{"item": "x", "product_id": 99999, "qty": 1, "unit_price": 5}]}})
    assert bad.errors and "Products & Services" in bad.message
