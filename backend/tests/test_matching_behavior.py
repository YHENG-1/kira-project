"""Duplicates, as measured in Kira' Developer Sandbox on 2026-11-12 (see app/matching.py): one
movement of one bank/card account reported by two sources is merged when the amounts are exact and
the dates are at most 7 days apart; repeats from one source are two payments; the merged one keeps
the more authoritative category and the earlier date."""
from sqlalchemy import select

from backend.app.db import SessionLocal
from backend.app.models import Account

from .gqlhelp import books, gql

IMPORT = "mutation($csv: String!, $code: String!) { import_transactions_csv(csv_text: $csv, source_account_code: $code) { items { id amount } } }"
MATCH = "mutation($id: Int!, $other: Int!) { match_transactions(id: $id, other_id: $other) { kept removed } }"


def imported(client, day, description, amount, code="1000"):
    res = gql(client, IMPORT, {"csv": f"date,description,amount\n{day},{description},{amount}\n", "code": code})
    assert not res.errors, res.message
    return res.data["import_transactions_csv"]["items"][0]["id"]


def by_hand(client, day, description, amount, code="1000"):
    res = books.create_transaction(client, json={"date": day, "raw_description": description, "amount": amount, "source_account_code": code})
    assert res.status_code == 200, res.text
    return res.json().get("transaction", res.json())["id"]


def account_id(code):
    with SessionLocal() as db:
        return db.scalar(select(Account.id).where(Account.code == code))


def txn(client, i):
    r = books.transaction(client, i)
    return r.json() if r.status_code == 200 else None


def test_repeats_from_one_feed_are_two_payments_not_duplicates(client):
    a = imported(client, "2026-11-03", "KIRA TEST COFFEE ONE", -4.5)
    b = imported(client, "2026-11-03", "KIRA TEST COFFEE ONE", -4.5)
    assert a != b and txn(client, a) and txn(client, b)
    assert "duplicate" not in txn(client, b)["flags"]


def test_a_hand_entry_of_a_feed_movement_is_flagged_within_seven_days_only(client):
    imported(client, "2026-11-02", "KIRA TEST INVOICE PAYMENT", -321.17)
    near = by_hand(client, "2026-10-27", "Kira test paid by hand", -321.17)  # 6 days earlier
    far = by_hand(client, "2026-10-25", "Kira test paid by hand", -321.18)  # a cent different
    assert "duplicate" in txn(client, near)["flags"] and txn(client, near)["status"] == "needs_review"
    assert "duplicate" not in txn(client, far)["flags"]
    away = by_hand(client, "2026-10-24", "Kira test paid by hand too", -321.17)  # 9 days earlier
    assert "duplicate" not in txn(client, away)["flags"]


def test_a_transfer_seen_from_both_feeds_is_merged_on_arrival(client):
    treasury = account_id("1010")
    out = imported(client, "2026-10-28", "KIRA TEST MOVE TO TREASURY", -2500)
    assert books.update_transaction(client, out, json={"category_account_id": treasury}).status_code == 200
    # Treasury's feed reports the same movement five days later, worded its own way.
    arrived = imported(client, "2026-11-02", "KIRA TEST INCOMING FROM CHECKING", 2500, code="1010")
    assert arrived == out
    kept = txn(client, out)
    assert kept["matched_count"] == 1 and kept["date"] == "2026-10-28"
    assert any(e["kind"] == "matched" and "automatically" in e.get("text", "") for e in kept["history"])
    # Eight days apart it is a different movement.
    out2 = imported(client, "2026-10-20", "KIRA TEST MOVE TO TREASURY AGAIN", -2600)
    books.update_transaction(client, out2, json={"category_account_id": treasury})
    later = imported(client, "2026-10-28", "KIRA TEST INCOMING FROM CHECKING AGAIN", 2600, code="1010")
    assert later != out2 and txn(client, later)


def test_the_merged_one_keeps_the_stronger_category_and_the_earlier_date(client):
    supplies, travel = account_id("6600"), account_id("6400")
    ai = imported(client, "2026-11-04", "KIRA TEST CONFERENCE", -88.8)
    assert books.update_transaction(client, ai, json={"category_account_id": supplies, "confirm": False}).status_code == 200
    with SessionLocal() as db:  # make it read as the AI's choice, not yours
        from backend.app.models import Transaction
        t = db.get(Transaction, ai)
        t.ai_source, t.status = "vector", "categorized"
        db.commit()
    yours = by_hand(client, "2026-11-01", "Kira test summit tickets", -88.8)
    assert books.update_transaction(client, yours, json={"category_account_id": travel}).status_code == 200
    res = gql(client, MATCH, {"id": ai, "other": yours})
    assert not res.errors, res.message
    kept = txn(client, ai)
    assert kept["category"]["id"] == travel and kept["date"] == "2026-11-01"
    # Unmatch puts the AI's category and the later date back.
    back = gql(client, "mutation($id: Int!) { unmatch_transaction(id: $id) { restored } }", {"id": ai})
    assert not back.errors, back.message
    again = txn(client, ai)
    assert again["category"]["id"] == supplies and again["date"] == "2026-11-04"


def test_a_csv_row_merges_into_the_same_accounts_feed_but_not_into_another_import(client):
    """Kira, 2026-11-12: a CSV row was merged into the same bank account's feed record; a second
    import of the same row was not merged with the first import's."""
    from datetime import date

    from backend.app.ai import categorizer
    from backend.app.ledger import account_by_code

    with SessionLocal() as db:  # a record from the bank feed
        fed = categorizer.ingest(db, date(2026, 11, 2), "KIRA TEST FEED PAYMENT 5150", -5150, account_by_code(db, "1000").id, use_llm=False)
        db.commit()
        fed_id = fed.id
    row = imported(client, "2026-11-04", "Kira test csv payment", -51.5)
    assert row == fed_id and txn(client, fed_id)["matched_count"] == 1
    first = imported(client, "2026-11-04", "KIRA TEST CSV TWICE", -12.34)
    second = imported(client, "2026-11-04", "KIRA TEST CSV TWICE", -12.34)
    assert first != second and txn(client, first) and txn(client, second)
    assert "duplicate" not in txn(client, second)["flags"]
