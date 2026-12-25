"""Changing many transactions in one request, and filing one to the account it came from.
Both as recorded in Kira: a bulk change is a single mutation carrying every update, and
"Proceed Anyway" on a Category Conflict really books the transaction to its own account."""
from .gqlhelp import gql

BULK = "mutation($u: [TransactionBulkUpdateInput!]!) { update_transactions(updates: $u) { updated propagated_count } }"
ONE = "mutation($id: Int!, $i: TransactionUpdateInput!) { update_transaction(id: $id, input: $i) { transaction { id status flags category { id code } } } }"
IMPORT = 'mutation($csv: String!) { import_transactions_csv(csv_text: $csv, source_account_code: "1000") { items { id } } }'
CHART = (
    'query($m: String!) { metric_chart(metric: $m, start: "2026-11-01", end: "2026-11-30") { value components { key total '
    "lines { transaction_id entry_id account_id editable amount other_account_ids } } } }"
)


def codes(client):
    return {a["code"]: a["id"] for a in gql(client, "{ categories { id code } }").data["categories"]}


def imported(client, rows):
    csv = "date,description,amount\n" + "".join(f"2026-11-04,{d},{a}\n" for d, a in rows)
    res = gql(client, IMPORT, {"csv": csv})
    assert not res.errors, res.message
    return [t["id"] for t in res.data["import_transactions_csv"]["items"]]


def listed(client):
    q = '{ transactions(start: "2026-11-04", end: "2026-11-04", limit: 500) { items { id status category { code } party { name } } } }'
    return {t["id"]: t for t in gql(client, q).data["transactions"]["items"]}


def test_many_transactions_change_in_one_request(client):
    accounts = codes(client)
    ids = imported(client, [(f"KIRA TEST BULK {n}", -1.01) for n in range(40)])
    res = gql(client, BULK, {"u": [{"id": i, "category_account_id": accounts["6400"], "party_name": "Kira Test Bulk Party", "confirm": True} for i in ids]})
    assert not res.errors, res.message
    assert res.data["update_transactions"]["updated"] == 40
    now = listed(client)
    assert all(now[i]["category"]["code"] == "6400" and now[i]["status"] == "confirmed" and now[i]["party"]["name"] == "Kira Test Bulk Party" for i in ids)


def test_a_bulk_change_is_all_or_nothing_and_takes_two_hundred(client):
    accounts = codes(client)
    ids = imported(client, [("KIRA TEST BULK A", -2.02), ("KIRA TEST BULK B", -2.02)])
    before = listed(client)
    bad = gql(client, BULK, {"u": [{"id": ids[0], "category_account_id": accounts["6400"]}, {"id": 99999999, "category_account_id": accounts["6400"]}]})
    assert bad.status == 404
    assert listed(client)[ids[0]]["category"] == before[ids[0]]["category"]
    # Filing to the account a transaction came from is refused in a bulk change too, unless allowed.
    refused = gql(client, BULK, {"u": [{"id": ids[0], "category_account_id": accounts["6400"]}, {"id": ids[1], "category_account_id": accounts["1000"]}]})
    assert refused.status == 400 and listed(client)[ids[0]]["category"] == before[ids[0]]["category"]
    too_many = gql(client, BULK, {"u": [{"id": ids[0], "memo": "x"}] * 201})
    assert too_many.status == 400 and "200" in too_many.message


def test_a_transaction_can_be_filed_to_the_account_it_came_from_when_that_is_chosen(client):
    accounts = codes(client)
    (txn,) = imported(client, [("KIRA TEST SAME ACCOUNT", -10)])
    cash_before = gql(client, CHART, {"m": "TotalCash"}).data["metric_chart"]["value"]
    refused = gql(client, ONE, {"id": txn, "i": {"category_account_id": accounts["1000"]}})
    assert refused.status == 400 and "can't also be filed" in refused.message
    done = gql(client, ONE, {"id": txn, "i": {"category_account_id": accounts["1000"], "allow_same_account": True}})
    assert not done.errors, done.message
    t = done.data["update_transaction"]["transaction"]
    assert (t["category"]["code"], t["status"]) == ("1000", "confirmed") and "same_account" in t["flags"]
    # Both sides are on the bank account, so the money never left it.
    cash = gql(client, CHART, {"m": "TotalCash"}).data["metric_chart"]
    assert cash["value"] == round(cash_before + 10, 2)
    lines = [l for p in cash["components"] for l in p["lines"] if l["transaction_id"] == txn]
    assert sorted(l["amount"] for l in lines) == [-10, 10] and {l["account_id"] for l in lines} == {accounts["1000"]}
    # The side that was the category can still be changed, and changing it undoes the choice.
    assert [l["amount"] for l in lines if l["editable"]] == [10]
    spend = gql(client, CHART, {"m": "NetBurn"}).data["metric_chart"]["components"][0]
    assert not any(l["transaction_id"] == txn for l in spend["lines"])
    back = gql(client, ONE, {"id": txn, "i": {"category_account_id": accounts["6400"]}})
    t = back.data["update_transaction"]["transaction"]
    assert t["category"]["code"] == "6400" and "same_account" not in t["flags"]
    assert gql(client, CHART, {"m": "TotalCash"}).data["metric_chart"]["value"] == cash_before


def test_bank_transactions_and_hand_made_lines_change_in_the_same_request(client):
    """Recorded in Kira: one UpdateTransactionFields request carried a pay-out and a journal entry."""
    accounts = codes(client)
    (txn,) = imported(client, [("KIRA TEST MIXED", -3.03)])
    entry = 'mutation($l: [JournalLineInput!]!) { create_journal_entry(input: {date: "2026-11-04", kind: "journal", memo: "Kira test mixed", lines: $l}) { id } }'
    made = gql(client, entry, {"l": [{"account_id": accounts["6500"], "debit": 20}, {"account_id": accounts["2100"], "credit": 20}]})
    assert not made.errors, made.message
    read = "query($id: Int!) { journal_entry(id: $id) { lines { id account_id debit } } }"
    lines = gql(client, read, {"id": made.data["create_journal_entry"]["id"]}).data["journal_entry"]["lines"]
    line = next(l["id"] for l in lines if l["debit"])

    # All or nothing across both kinds: a line that isn't there leaves the bank transaction alone.
    before = listed(client)[txn]["category"]
    bad = gql(client, BULK, {"u": [{"id": txn, "category_account_id": accounts["6400"]}, {"line_id": 99999999, "category_account_id": accounts["6400"]}]})
    assert bad.status == 404 and listed(client)[txn]["category"] == before
    # Each change names one or the other, and a line only takes what a line has.
    assert gql(client, BULK, {"u": [{"id": txn, "line_id": line, "category_account_id": accounts["6400"]}]}).status == 400
    assert gql(client, BULK, {"u": [{"category_account_id": accounts["6400"]}]}).status == 400
    assert gql(client, BULK, {"u": [{"line_id": line, "memo": "x"}]}).status == 400

    both = [{"id": txn, "category_account_id": accounts["6400"], "confirm": True}, {"line_id": line, "category_account_id": accounts["6400"], "party_name": "Kira Test Mixed Party"}]
    done = gql(client, BULK, {"u": both})
    assert not done.errors, done.message
    assert done.data["update_transactions"]["updated"] == 2
    assert listed(client)[txn]["category"]["code"] == "6400"
    lines = gql(client, read, {"id": made.data["create_journal_entry"]["id"]}).data["journal_entry"]["lines"]
    assert next(l["account_id"] for l in lines if l["id"] == line) == accounts["6400"]
