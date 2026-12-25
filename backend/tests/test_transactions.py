"""The full transaction page: viewing, editing, copying and deleting."""
from .gqlhelp import books, cats
import pytest

from backend.app.db import SessionLocal
from backend.app.models import JournalEntry

from .conftest import ADMIN

OPEN_START, OPEN_END = "2026-10-01", "2026-10-31"
LOCKED_DAY = "2026-09-15"


def a_transaction(c, start=OPEN_START, end=OPEN_END):
    items = books.transactions(c, f"start={start}&end={end}&limit=500").json()["items"]
    return next(t for t in items if t["party"])


def test_detail_has_what_the_panel_shows(client):
    t = books.transaction(client, a_transaction(client)['id']).json()
    assert {"similar", "party_chart", "history", "comments", "reference"} <= set(t)
    assert len(t["party_chart"]["months"]) == 12
    assert all(s["id"] != t["id"] for s in t["similar"])


def test_every_field_can_be_edited_and_the_books_follow(client):
    t = a_transaction(client)
    other_party = next(p for p in books.parties(client).json() if p["id"] != t["party"]["id"])
    res = books.update_transaction(client, t['id'], json={
        "party_id": other_party["id"],
        "reference": "REF-1",
        "memo": "Checked",
        "date": "2026-10-20",
        "amount": -123.45,
        "raw_description": "Edited line",
    })
    assert res.status_code == 200, res.text
    d = books.transaction(client, t['id']).json()
    assert d["party"]["id"] == other_party["id"] and d["description"] == other_party["name"]
    assert (d["reference"], d["memo"], d["date"], d["amount"], d["raw_description"]) == (
        "REF-1", "Checked", "2026-10-20", -123.45, "Edited line",
    )
    assert d["journal_entry"]["date"] == "2026-10-20"
    assert sum(line["debit"] for line in d["journal_entry"]["lines"]) == 123.45
    assert {line.get("credit") for line in d["journal_entry"]["lines"]} == {0, 123.45}
    edit = d["history"][-1]
    assert edit["kind"] == "edited" and edit["by"] == ADMIN["name"] and "amount" in edit["text"]


def test_edits_post_even_without_confirming(client):
    t = a_transaction(client)
    books.update_transaction(client, t['id'], json={"amount": -7.5, "confirm": False})
    d = books.transaction(client, t['id']).json()
    assert sum(line["debit"] for line in d["journal_entry"]["lines"]) == 7.5


def test_a_new_party_can_be_created_from_the_picker(client):
    t = a_transaction(client)
    books.update_transaction(client, t['id'], json={"party_name": "Brand New Vendor"})
    d = books.transaction(client, t['id']).json()
    assert d["party"]["name"] == "Brand New Vendor" and d["description"] == "Brand New Vendor"


def test_nothing_changed_records_no_edit(client):
    t = books.transaction(client, a_transaction(client)['id']).json()
    books.update_transaction(client, t['id'], json={"memo": t["memo"], "date": t["date"], "amount": t["amount"]})
    assert books.transaction(client, t['id']).json()["history"] == []


@pytest.mark.parametrize("body, status", [
    ({"amount": 0}, 400),
    ({"raw_description": "   "}, 400),
    ({"source_account_id": 999999}, 400),
    ({"party_id": 999999}, 404),
])
def test_bad_edits_are_refused(client, body, status):
    assert books.update_transaction(client, a_transaction(client)['id'], json=body).status_code == status


def test_a_source_must_be_a_bank_or_card(client):
    expense = next(a for a in cats.accounts(client).json() if a["name"] == "Professional Services")
    res = books.update_transaction(client, a_transaction(client)['id'], json={"source_account_id": expense["id"]})
    assert res.status_code == 400


def test_locked_months_refuse_edits_moves_copies_and_deletes(client):
    locked = a_transaction(client, "2026-09-01", "2026-09-30")
    assert books.update_transaction(client, locked['id'], json={"memo": "changed"}).status_code == 409
    assert books.update_transaction(client, locked['id'], json={"date": "2026-10-05"}).status_code == 409
    assert books.delete_transaction(client, locked['id']).status_code == 409
    assert books.duplicate_transaction(client, locked['id']).status_code == 409
    open_one = a_transaction(client)
    assert books.update_transaction(client, open_one['id'], json={"date": LOCKED_DAY}).status_code == 409
    assert books.transaction(client, open_one['id']).json()["date"] == open_one["date"]


def test_a_transaction_can_be_copied(client):
    t = a_transaction(client)
    copy_id = books.duplicate_transaction(client, t['id']).json()["id"]
    copy = books.transaction(client, copy_id).json()
    assert copy_id != t["id"] and copy["amount"] == t["amount"] and copy["status"] == "needs_review"
    assert copy["journal_entry"] is not None and "Copied" in copy["history"][0]["text"]


def test_a_transaction_can_be_deleted_with_its_journal_entry(client):
    t = a_transaction(client)
    entry = books.transaction(client, t['id']).json()["journal_entry"]["id"]
    assert books.delete_transaction(client, t['id']).status_code == 200
    assert books.transaction(client, t['id']).status_code == 404
    with SessionLocal() as db:
        assert db.get(JournalEntry, entry) is None


def test_comments_are_kept_apart_and_work_on_locked_months(client):
    locked = a_transaction(client, "2026-09-01", "2026-09-30")
    assert books.comment(client, locked['id'], json={"text": "  "}).status_code == 400
    assert books.comment(client, locked['id'], json={"text": "Audit note"}).status_code == 200
    d = books.transaction(client, locked['id']).json()
    assert [(c["text"], c["by"]) for c in d["comments"]] == [("Audit note", ADMIN["name"])]
    assert d["history"] == []


def test_transaction_changes_need_a_login(anonymous):
    assert books.delete_transaction(anonymous, 1).status_code == 401
    assert books.duplicate_transaction(anonymous, 1).status_code == 401
