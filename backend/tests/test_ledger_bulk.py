"""Ledger bulk actions: matching duplicates, and asking a teammate about a transaction."""
from .gqlhelp import books, gql
from .test_transactions import a_transaction


def test_two_records_of_the_same_amount_match_into_one(client):
    a = a_transaction(client)
    res = books.create_transaction(client, json={"raw_description": "KIRA TEST MATCH", "amount": -a["amount"], "source_account_code": "1000"})
    assert res.status_code == 200, res.text
    b = res.json().get("transaction", res.json())
    matched = books.match(client, a['id'], json={"other_id": b["id"]})
    assert matched.status_code == 200, matched.text
    assert books.transaction(client, b['id']).status_code == 404
    kept = books.transaction(client, a['id']).json()
    assert any(e["kind"] == "matched" for e in kept["history"])


def test_matching_needs_two_transactions_with_the_same_amount(client):
    a = a_transaction(client)
    res = books.create_transaction(client, json={"raw_description": "KIRA TEST OTHER", "amount": -(abs(a["amount"]) + 1), "source_account_code": "1000"})
    b = res.json().get("transaction", res.json())
    assert books.match(client, a['id'], json={"other_id": b["id"]}).status_code == 400
    assert books.match(client, a['id'], json={"other_id": a["id"]}).status_code == 400


def test_a_comment_can_ask_a_teammate(client):
    team = books.team(client).json()
    assert team and {"id", "name"} <= set(team[0])
    t = a_transaction(client)
    res = books.comment(client, t['id'], json={"text": "What was this expense for?", "assignee_id": team[0]["id"]})
    assert res.status_code == 200, res.text
    comments = books.transaction(client, t['id']).json()["comments"]
    assert comments[-1]["assignee"] == team[0]["name"]
    assert books.comment(client, t['id'], json={"text": "x", "assignee_id": 99999}).status_code == 404


def test_unmatch_brings_the_duplicate_back(client):
    a = a_transaction(client)
    res = books.create_transaction(client, json={"raw_description": "KIRA TEST UNMATCH", "amount": -a["amount"], "source_account_code": "1000"})
    b = res.json().get("transaction", res.json())
    assert books.match(client, a['id'], json={"other_id": b["id"]}).status_code == 200
    assert books.transaction(client, a['id']).json()["matched_count"] == 1
    res = books.unmatch(client, a['id'])
    assert res.status_code == 200, res.text
    back = books.transaction(client, res.json()['restored'][0]).json()
    assert back["raw_description"] == "KIRA TEST UNMATCH" and back["amount"] == -a["amount"]
    assert back["journal_entry_id"]
    assert books.transaction(client, a['id']).json()["matched_count"] == 0
    assert books.unmatch(client, a['id']).status_code == 400


def test_matching_fills_what_the_kept_one_is_missing_and_unmatch_puts_it_back(client):
    a = a_transaction(client)
    assert books.update_transaction(client, a['id'], json={"memo": "Kira test memo", "confirm": False}).status_code == 200
    res = books.create_transaction(client, json={"raw_description": "KIRA TEST BLANK", "amount": a["amount"], "source_account_code": "1000"})
    b = res.json().get("transaction", res.json())
    assert not books.transaction(client, b['id']).json()["memo"]
    assert books.match(client, b['id'], json={"other_id": a["id"]}).status_code == 200
    assert books.transaction(client, b['id']).json()["memo"] == "Kira test memo"
    assert books.unmatch(client, b['id']).status_code == 200
    assert books.transaction(client, b['id']).json()["memo"] == ""


IMPORT = "mutation($csv: String!, $code: String!) { import_transactions_csv(csv_text: $csv, source_account_code: $code) { items { id amount } } }"
MATCH = "mutation($id: Int!, $other: Int!) { match_transactions(id: $id, other_id: $other) { kept removed } }"


def imported(client, description, amount, code="1000"):
    res = gql(client, IMPORT, {"csv": f"date,description,amount\n2026-11-03,{description},{amount}\n", "code": code})
    assert not res.errors, res.message
    return res.data["import_transactions_csv"]["items"][0]["id"]


def by_hand(client, description, amount):
    res = books.create_transaction(client, json={"raw_description": description, "amount": amount, "source_account_code": "1000"})
    assert res.status_code == 200, res.text
    return res.json().get("transaction", res.json())["id"]


def test_two_records_from_the_same_feed_cannot_be_matched(client):
    """Kira: "Transactions with the same source account can not be matched to one another."
    The same account's feed never reports one movement twice, so these are two movements."""
    a, b = imported(client, "KIRA TEST FEED A", -41.5), imported(client, "KIRA TEST FEED B", -41.5)
    refused = gql(client, MATCH, {"id": a, "other": b})
    assert refused.status == 400 and "same source account" in refused.message
    # From another account's feed it is one transfer seen from both ends, which is what matching is for.
    c = imported(client, "KIRA TEST FEED C", 41.5, code="1010")
    assert not gql(client, MATCH, {"id": a, "other": c}).errors
    # What is matched in still counts: a now holds a record from 1010's feed.
    d = imported(client, "KIRA TEST FEED D", 41.5, code="1010")
    assert gql(client, MATCH, {"id": a, "other": d}).status == 400


def test_more_than_two_records_match_into_one(client):
    """Kira matches any number at once; here each further one joins the first."""
    kept = imported(client, "KIRA TEST TRIPLE", -7)
    others = [by_hand(client, "KIRA TEST TRIPLE BY HAND", -7), by_hand(client, "KIRA TEST TRIPLE AGAIN", -7)]
    for other in others:
        res = gql(client, MATCH, {"id": kept, "other": other})
        assert not res.errors, res.message
    assert all(books.transaction(client, other).status_code == 404 for other in others)
    restored = gql(client, "mutation($id: Int!) { unmatch_transaction(id: $id) { restored } }", {"id": kept})
    assert not restored.errors and len(restored.data["unmatch_transaction"]["restored"]) == 2
