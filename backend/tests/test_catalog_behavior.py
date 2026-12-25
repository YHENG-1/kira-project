"""Products & Services and Discounts as Kira has them (recorded 2026-11-14 in the user's account)."""
from .gqlhelp import gql

ITEMS = '''{ catalog_items { id name group_name active sku sell_price variant_count purchases variants_mode revenue sales_count
  variants { name sku sell_price buy_price income_account_id expense_account_id } activity { text } } }'''
SAVE_ITEM = '''mutation($i: CatalogItemInput!, $id: Int) { save_catalog_item(input: $i, id: $id) { id name active sku sell_price
  variant_count purchases variants { name sell_price buy_price } activity { text } } }'''
GROUP = '''mutation($i: CatalogGroupInput!) { create_catalog_group(input: $i) { id name icon color item_count } }'''
SUMMARY = '''{ catalog_summary { revenue_period revenue active_count group_count total_count inactive_count top_sellers { name amount } } }'''
SAVE_DISC = '''mutation($i: CatalogDiscountInput!, $id: Int) { save_discount(input: $i, id: $id) { id name kind percent amount rate_label active category_name } }'''
DISCOUNTS = '''{ discounts { name kind rate_label active total_discounted uses } discount_summary { active_count total_count inactive_count top_discounts { name amount } } }'''


def test_the_old_demo_catalog_moves_into_the_database(client):
    items = gql(client, ITEMS).data["catalog_items"]
    names = {i["name"] for i in items}
    assert "Cloud Fleet Telemetry & AI API" in names and all(i["variant_count"] == 1 for i in items)
    assert all(i["activity"][0]["text"] == "Created item" for i in items)
    disc = gql(client, DISCOUNTS).data["discounts"]
    assert {d["rate_label"] for d in disc} >= {"15%", "-$1,500.00"}


def test_create_a_basic_item_then_deactivate_it(client):
    made = gql(client, SAVE_ITEM, {"i": {"name": "Kira Test Widget", "variants": [{"sku": "KTW-1", "sell_price": 250}]}})
    assert not made.errors, made.message
    item = made.data["save_catalog_item"]
    assert item["sku"] == "KTW-1" and item["sell_price"] == 250 and item["active"] is True
    off = gql(client, SAVE_ITEM, {"id": item["id"], "i": {"name": "Kira Test Widget", "active": False, "variants": [{"sku": "KTW-1", "sell_price": 250}]}})
    assert off.data["save_catalog_item"]["active"] is False
    assert [a["text"] for a in off.data["save_catalog_item"]["activity"]] == ["Created item", "Updated item"]
    s = gql(client, SUMMARY).data["catalog_summary"]
    assert s["inactive_count"] >= 1 and s["total_count"] == s["active_count"] + s["inactive_count"]


def test_items_need_a_unique_name_and_named_variants(client):
    assert "name" in gql(client, SAVE_ITEM, {"i": {"name": " "}}).message
    gql(client, SAVE_ITEM, {"i": {"name": "Kira Test Twin"}})
    assert "already exists" in gql(client, SAVE_ITEM, {"i": {"name": "kira test twin"}}).message
    assert "variant a name" in gql(client, SAVE_ITEM, {"i": {"name": "Kira Test Sizes", "variants_mode": True, "variants": [{"name": "S"}, {"name": ""}]}}).message


def test_variants_and_purchase_prices(client):
    r = gql(client, SAVE_ITEM, {"i": {"name": "Kira Test Shirt", "purchases": True, "variants_mode": True,
                                       "variants": [{"name": "Small", "sell_price": 20, "buy_price": 8}, {"name": "Large", "sell_price": 25, "buy_price": 9}]}})
    assert not r.errors, r.message
    item = r.data["save_catalog_item"]
    assert item["variant_count"] == 2 and [v["buy_price"] for v in item["variants"]] == [8, 9]
    # turning purchases off clears the buy side
    r2 = gql(client, SAVE_ITEM, {"id": item["id"], "i": {"name": "Kira Test Shirt", "purchases": False, "variants_mode": True,
                                                           "variants": [{"name": "Small", "sell_price": 20, "buy_price": 8}]}})
    assert r2.data["save_catalog_item"]["variants"] == [{"name": "Small", "sell_price": 20, "buy_price": 0}]


def test_groups(client):
    g = gql(client, GROUP, {"i": {"name": "Kira Test Group", "description": "x"}}).data["create_catalog_group"]
    assert g["icon"] == "package" and g["item_count"] == 0
    assert "already exists" in gql(client, GROUP, {"i": {"name": "kira test group"}}).message
    r = gql(client, SAVE_ITEM, {"i": {"name": "Kira Test Grouped", "group_id": g["id"]}})
    assert not r.errors


def test_revenue_comes_from_posted_invoices(client):
    gql(client, SAVE_ITEM, {"i": {"name": "Kira Test Sold Item", "variants": [{"sell_price": 40}]}})
    made = gql(client, '''mutation($i: InvoiceInput!) { create_invoice(input: $i) { id } }''',
               {"i": {"customer_name": "Kira Test Customer", "number": "KIRA-TEST-CAT-1", "status": "approved",
                      "lines": [{"item": "Kira Test Sold Item", "qty": 3, "unit_price": 40}]}})
    assert not made.errors, made.message
    item = next(i for i in gql(client, ITEMS).data["catalog_items"] if i["name"] == "Kira Test Sold Item")
    assert item["revenue"] == 120 and item["sales_count"] == 1
    tops = gql(client, SUMMARY).data["catalog_summary"]["top_sellers"]
    assert any(t["name"] == "Kira Test Sold Item" and t["amount"] == 120 for t in tops)


def test_discounts(client):
    pct = gql(client, SAVE_DISC, {"i": {"name": "Kira Test 10", "kind": "percentage", "percent": 10}})
    assert not pct.errors, pct.message
    assert pct.data["save_discount"]["rate_label"] == "10%" and pct.data["save_discount"]["category_name"]
    fixed = gql(client, SAVE_DISC, {"i": {"name": "Kira Test Early Bird", "kind": "fixed", "amount": 25}}).data["save_discount"]
    assert fixed["rate_label"] == "-$25.00"
    assert "100%" in gql(client, SAVE_DISC, {"i": {"name": "Kira Test Bad", "kind": "percentage", "percent": 150}}).message
    assert "already exists" in gql(client, SAVE_DISC, {"i": {"name": "kira test 10", "kind": "percentage", "percent": 5}}).message
    off = gql(client, SAVE_DISC, {"id": fixed["id"], "i": {"name": "Kira Test Early Bird", "kind": "fixed", "amount": 25, "active": False}})
    assert off.data["save_discount"]["active"] is False
    summary = gql(client, DISCOUNTS).data["discount_summary"]
    assert summary["inactive_count"] >= 1


def test_invoice_pickers_still_read_the_catalog(client):
    prods = client.get("/api/products-services").json()
    assert prods and {"name", "unitPrice", "category_id"} <= set(prods[0])
    made = client.post("/api/products-services", json={"name": "Kira Test Quick", "unitPrice": 99}).json()
    assert made["name"] == "Kira Test Quick" and made["unitPrice"] == 99
    discs = client.get("/api/discounts").json()
    assert discs and {"name", "discountType", "rate"} <= set(discs[0])


ATTACH = '''mutation($k: String!, $id: Int!, $f: String!, $b: String!) { attach_catalog_file(kind: $k, id: $id, filename: $f, file_base64: $b) { id filename size } }'''
REMOVE = '''mutation($k: String!, $id: Int!, $d: Int!) { remove_catalog_file(kind: $k, id: $id, document_id: $d) { id } }'''


def test_attachments_on_items_and_discounts(client):
    """Kira' Comments tab has an Attachments card (Browse or Drag & Drop) above the comments."""
    import base64

    item = gql(client, SAVE_ITEM, {"i": {"name": "Kira Test Attached", "variants": [{"sell_price": 5}]}}).data["save_catalog_item"]
    b64 = base64.b64encode(b"price list").decode()
    files = gql(client, ATTACH, {"k": "item", "id": item["id"], "f": r"C:\fake\Kira Test prices.txt", "b": b64})
    assert not files.errors, files.message
    [f] = files.data["attach_catalog_file"]
    assert f["filename"] == "Kira Test prices.txt" and f["size"] == 10
    got = gql(client, '''query($id: Int!) { catalog_item(id: $id) { attachments { id filename } activity { text } } }''', {"id": item["id"]}).data["catalog_item"]
    assert [a["filename"] for a in got["attachments"]] == ["Kira Test prices.txt"] and got["activity"][-1]["text"] == "Attached Kira Test prices.txt"
    assert client.get(f"/api/vault/{f['id']}/file").content == b"price list"
    assert "empty" in gql(client, ATTACH, {"k": "item", "id": item["id"], "f": "x.txt", "b": ""}).message
    assert "isn't attached" in gql(client, REMOVE, {"k": "discount", "id": 1, "d": f["id"]}).message
    assert gql(client, REMOVE, {"k": "item", "id": item["id"], "d": f["id"]}).data["remove_catalog_file"] == []

    disc = gql(client, SAVE_DISC, {"i": {"name": "Kira Test Attached Disc", "kind": "percentage", "percent": 5}}).data["save_discount"]
    d_files = gql(client, ATTACH, {"k": "discount", "id": disc["id"], "f": "terms.pdf", "b": b64}).data["attach_catalog_file"]
    assert [x["filename"] for x in d_files] == ["terms.pdf"]


def test_items_and_discounts_take_comment_threads(client):
    for kind in ("product", "discount"):
        r = client.get("/api/threads", params={"kind": kind, "object_id": "1"})
        assert r.status_code == 200, r.text
