"""Review checks, against what Kira' Developer Sandbox showed on 2026-11-12: the 22 checks with
their groups, defaults and default instructions; Unusual Spend's z-score rule; dismissing; and
instructions drafted into rules, previewed, saved and reset."""
from datetime import date

import pytest
from sqlalchemy import select

from backend.app import review_checks as rc
from backend.app.db import SessionLocal
from backend.app.ledger import post_transaction
from backend.app.models import Account, Party, PeriodLock, Transaction

from .conftest import TODAY
from .gqlhelp import gql


@pytest.fixture(autouse=True)
def _no_ai(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)


@pytest.fixture()
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.close()


def _bank(db):
    return db.scalars(select(Account).where(Account.subtype == "bank")).first()


def _spend(db, account, when, dollars_, party=None, text="Kira Test spend"):
    t = Transaction(date=when, raw_description=text, description=text, amount_cents=-round(dollars_ * 100),
                    source_account_id=_bank(db).id, category_account_id=account.id if account else None,
                    party_id=party.id if party else None, status="confirmed")
    db.add(t)
    db.flush()
    post_transaction(db, t)
    db.flush()
    return t


def test_the_checks_kira_lists():
    names = [c.name for c in rc.CHECKS]
    assert names == [
        "uncategorized", "low_confidence_category", "missing_vendor", "missing_customer", "missing_receipt", "missing_bill",
        "missing_department", "missing_location", "unusual_spend", "negative_asset_balance", "negative_liability_balance",
        "negative_revenue", "non_zero_clearing", "transaction_pii", "material_expense", "material_asset", "material_liability",
        "material_equity", "transaction_in_parent_category", "multiple_categories_vendors", "multiple_categories_customers",
        "equity_fluctuation",
    ]
    assert [c.name for c in rc.CHECKS if c.group == "Book"] == names[:8]
    assert {c.name for c in rc.CHECKS if c.enabled} == {
        "uncategorized", "low_confidence_category", "missing_vendor", "missing_customer", "unusual_spend",
        "transaction_in_parent_category", "multiple_categories_vendors",
    }
    # Kira' defaultInstruction for Missing Receipt, line for line.
    assert rc.default_text(rc.BY_NAME["missing_receipt"]) == (
        "- Flag expense transactions over **$75** with no attached receipt\n- Looking back over the last **3 months**"
    )
    assert rc.BY_NAME["unusual_spend"].description() == (
        "Flag expense categories that are 3 standard deviations more or less than usual monthly spend (most recent month: overages only)"
    )


def test_unusual_spend_is_a_z_score_against_earlier_months(db):
    for lock in db.scalars(select(PeriodLock)).all():  # the seeded books lock their early months
        db.delete(lock)
    acct = Account(code="6991", name="Kira Test Widgets", type="expense", subtype="opex")
    db.add(acct)
    db.flush()
    for month, amount in [(3, 1000), (4, 1010), (5, 990), (6, 1005), (7, 995), (8, 1000), (9, 5000), (10, 1000), (11, 100)]:
        _spend(db, acct, date(2026, month, 3), amount)
    found = [i for i in rc.run(db, TODAY, "unusual_spend") if i["category"]["id"] == acct.id]
    # September jumps; November falls but is the most recent month, where only overages count;
    # October is ordinary once September is part of its history.
    assert [i["category"]["month"] for i in found] == ["2026-09"]
    sep = found[0]
    assert sep["reason"] == "Significant increase month over month"
    assert sep["text"] == "There was a 400% increase in Kira Test Widgets spend from August 2026 to September 2026."
    assert sep["note"].startswith("Unusual spend in 2026-09: $5,000 above the $1,000 prior month (z=")
    assert sep["note"].endswith("n=6 months of history)")
    assert sep["category"]["change_pct"] == 400.0 and sep["category"]["amount"] == 5000


def test_missing_vendor_is_flagged_until_dismissed(db):
    acct = db.scalars(select(Account).where(Account.code == "6600")).first()
    t = _spend(db, acct, date(2026, 11, 2), 42.5, text="Kira Test no vendor")
    keys = [i["key"] for i in rc.items(db, TODAY, "Book") if i["check"] == "missing_vendor"]
    assert f"missing_vendor:t{t.id}" in keys
    item = next(i for i in rc.items(db, TODAY, "Book") if i["key"] == f"missing_vendor:t{t.id}")
    assert item["reason"] == "Expense transaction has no assigned vendor"
    assert item["transaction"]["amount"] == -42.5 and item["transaction"]["flow"] == "Pay Out"
    rc.dismiss(db, f"missing_vendor:t{t.id}")
    assert f"missing_vendor:t{t.id}" not in [i["key"] for i in rc.items(db, TODAY, "Book")]


def test_an_instruction_becomes_rules_a_preview_and_then_the_check(db):
    acct = db.scalars(select(Account).where(Account.code == "6600")).first()
    gusto = Party(name="Kira Test Gusto", kind="vendor")
    other = Party(name="Kira Test Paper Co", kind="vendor")
    db.add_all([gusto, other])
    db.flush()
    _spend(db, acct, date(2026, 11, 1), 900, gusto)
    kept = _spend(db, acct, date(2026, 11, 1), 800, other)
    small = _spend(db, acct, date(2026, 11, 1), 120, other)
    d = rc.draft(db, TODAY, "missing_receipt", "Only flag expense transactions over $500 with no attached receipt, and ignore Kira Test Gusto")
    assert d["blocked"] == [] and d["by"] == "kira"
    assert d["bullets"] == [
        "Looking back over the last **3 months**",
        "Exclude transactions from **@Kira Test Gusto**",
        "Flag expense transactions over **$500** that do not have an attached receipt",
        "Do not flag expense transactions of **$500** or less",
        "Do not flag expense transactions that already have an attached receipt",
    ]
    ids = {i["transaction"]["id"] for i in d["preview"]} | {i["transaction"]["id"] for i in rc.run(db, TODAY, "missing_receipt", d["params"])}
    assert kept.id in ids and small.id not in ids
    assert all(i["transaction"]["party"] != "Kira Test Gusto" for i in rc.run(db, TODAY, "missing_receipt", d["params"]))
    # Nothing changes until it is saved.
    assert rc.check_info(db, "missing_receipt")["custom"] is False
    info = rc.save_draft(db, "missing_receipt", d["id"])
    assert info["custom"] and info["version"] == 1 and info["bullets"] == d["bullets"]
    # After Save & Run the one-line summary replaces the description; Reset brings the default back.
    assert info["description"] == "Flag expense transactions over $500 with no attached receipt, excluding Kira Test Gusto."
    back = rc.reset(db, "missing_receipt")
    assert back["bullets"] == rc.default_bullets(rc.BY_NAME["missing_receipt"]) and not back["custom"]
    assert back["description"] == "Flag expense transactions over **$75** with no attached receipt"


def test_an_instruction_kira_cannot_apply_keeps_the_check_and_says_so(db):
    """Kira (2026-11-13) never refuses: "Please make the coffee taste better on Mondays" on Missing Receipt gave
    the usual rules plus "The request about improving coffee on Mondays could not be applied, so this check
    still only reviews missing receipts...", with Save & Run available."""
    d = rc.draft(db, TODAY, "missing_receipt", "Please make the coffee taste better on Mondays")
    assert d["blocked"] == []
    assert d["bullets"] == [
        "Looking back over the last **3 months**",
        "Flag expense transactions of **$75** or more when no receipt is attached.",
        "Allow expense transactions of **$75** or more when a receipt is attached.",
        "The request about making the coffee taste better on Mondays could not be applied, so this check still only "
        "reviews missing receipts for expense transactions of **$75** or more.",
    ]
    assert d["flagged_count"] > 0
    # The preview covers two years up to the end of this month, as Kira' dry run does.
    assert (d["start"], d["end"]) == ("2024-11-01", "2026-11-30")


def test_more_months_and_a_category_exclusion(db):
    d = rc.draft(db, TODAY, "unusual_spend", "Use 2 standard deviations, look back over the last 6 months and exclude Travel")
    assert d["params"]["threshold"] == 2 and d["params"]["months"] == 6 and d["params"]["exclude_categories"] == ["Travel"]
    assert d["bullets"][0] == "Looking back over the last **6 months**"
    assert "Exclude transactions in **@Travel**" in d["bullets"]


def test_pii_leaves_merchant_contacts_alone():
    assert rc._pii("ZOOM.US 888-799-9666 CA") is None
    assert rc._pii("GOOGLE *GSUITE CC@GOOGLE.COM") is None
    assert rc._pii("Refund to jane.doe@gmail.com") == "an email address"
    assert rc._pii("Call Jane 415-555-0182") == "a phone number"
    assert rc._pii("Card 4111 1111 1111 1111") == "a card number"


def test_turning_a_check_off_over_graphql(client):
    r = gql(client, "{ review_check_groups { name checks { name enabled bullets } } }")
    assert r.status == 200
    assert [g["name"] for g in r.data["review_check_groups"]] == ["Book", "Review"]
    assert len(r.data["review_check_groups"][0]["checks"]) == 8 and len(r.data["review_check_groups"][1]["checks"]) == 14
    r = gql(client, 'mutation { update_review_check(name: "uncategorized", enabled: false) { name enabled owner } }')
    assert r.data["update_review_check"] == {"name": "uncategorized", "enabled": False, "owner": "LegalEntity"}
    items = gql(client, '{ review_items(group: "Book") }').data["review_items"]
    assert all(i["check"] != "uncategorized" for i in items)
    r = gql(client, 'mutation { update_review_check(name: "nope", enabled: true) { name } }')
    assert r.status == 400 and r.message == "There is no such check."


def test_draft_and_save_over_graphql(client):
    d = gql(client, 'mutation { draft_review_check_instruction(name: "missing_receipt", instruction: "flag expenses over $1,000 from the last 2 months") { id blocked bullets flagged_count } }')
    assert d.status == 200, d.message
    draft = d.data["draft_review_check_instruction"]
    assert draft["blocked"] == [] and draft["bullets"][0] == "Looking back over the last **2 months**"
    assert "Flag expense transactions over **$1,000** that do not have an attached receipt" in draft["bullets"]
    s = gql(client, 'mutation($id: String!) { save_review_check_instruction(name: "missing_receipt", draft_id: $id) { version custom } }', {"id": draft["id"]})
    assert s.data["save_review_check_instruction"] == {"version": 1, "custom": True}
    again = gql(client, 'mutation($id: String!) { save_review_check_instruction(name: "missing_receipt", draft_id: $id) { version } }', {"id": draft["id"]})
    assert again.status == 400 and "expired" in again.message


def test_items_in_locked_months_are_not_flagged(db):
    """Kira' Enable dialog: "New and existing transactions in unlocked periods will be flagged"."""
    acct = db.scalars(select(Account).where(Account.code == "6600")).first()
    t = _spend(db, acct, date(2026, 10, 15), 61.0, text="Kira Test locked month")
    assert f"missing_vendor:t{t.id}" in [i["key"] for i in rc.items(db, TODAY, "Book")]
    db.add(PeriodLock(month="2026-10"))
    db.flush()
    assert f"missing_vendor:t{t.id}" not in [i["key"] for i in rc.items(db, TODAY, "Book")]


def test_bulk_dismiss_reassign_and_comments(db):
    from backend.app.models import User
    acct = db.scalars(select(Account).where(Account.code == "6600")).first()
    a = _spend(db, acct, date(2026, 11, 2), 11.0, text="Kira Test bulk one")
    b = _spend(db, acct, date(2026, 11, 2), 12.0, text="Kira Test bulk two")
    keys = [f"missing_vendor:t{a.id}", f"missing_vendor:t{b.id}"]
    user = User(email="kira-test-reviewer@example.test", name="Kira Test Reviewer", password_hash="x", role="member")
    db.add(user)
    db.flush()
    assert rc.assign(db, keys, user.id) == 2
    found = {i["key"]: i for i in rc.items(db, TODAY, "Book")}
    assert found[keys[0]]["assignee_id"] == user.id and found[keys[0]]["first_seen"]
    assert rc.dismiss_many(db, keys) == 2
    assert not set(keys) & {i["key"] for i in rc.items(db, TODAY, "Book")}
    # A transaction item's history starts with where it came from; other items keep their own comments.
    hist = rc.activity(db, keys[0])
    assert hist["transaction_id"] == a.id and hist["history"][0]["text"].startswith("Imported transaction from")
    rc.comment(db, "unusual_spend:a1:2026-10", "Test Admin", "Kira test: why so high?")
    assert rc.activity(db, "unusual_spend:a1:2026-10")["comments"][0]["text"] == "Kira test: why so high?"


def test_an_attached_receipt_clears_missing_receipt(db):
    """Kira' Attach documents: a receipt attached to the transaction stays with it, and Missing Receipt
    ("...with no attached receipt") no longer flags it."""
    from backend.app import vault
    acct = db.scalars(select(Account).where(Account.code == "6600")).first()
    t = _spend(db, acct, date(2026, 11, 3), 180.0, text="Kira Test receipt needed")
    key = f"missing_receipt:t{t.id}"
    assert key in [i["key"] for i in rc.run(db, TODAY, "missing_receipt")]
    doc = vault.attach(db, t.id, "kira-test-receipt.pdf", b"%PDF-1.4 kira test", "Test Admin")
    assert doc.transaction_id == t.id
    assert key not in [i["key"] for i in rc.run(db, TODAY, "missing_receipt")]
    hist = rc.activity(db, f"missing_vendor:t{t.id}")["history"]
    assert any(e["kind"] == "attached" and e["text"] == "Attached kira-test-receipt.pdf" for e in hist)


def test_include_dismissed_and_reopen_over_graphql(client):
    items = gql(client, '{ review_items(group: "Book") }').data["review_items"]
    assert items, "expected seeded review items"
    key = items[0]["key"]
    d = gql(client, "mutation($keys: [String!]!) { dismiss_review_items(keys: $keys) }", {"keys": [key]})
    assert d.status == 200 and d.data["dismiss_review_items"] == 1
    open_keys = {i["key"] for i in gql(client, '{ review_items(group: "Book") }').data["review_items"]}
    assert key not in open_keys
    with_done = gql(client, '{ review_items(group: "Book", include_dismissed: true) }').data["review_items"]
    match = next(i for i in with_done if i["key"] == key)
    assert match["dismissed_at"] is not None
    r = gql(client, "mutation($keys: [String!]!) { reopen_review_items(keys: $keys) }", {"keys": [key]})
    assert r.status == 200 and r.data["reopen_review_items"] == 1
    reopened = next(i for i in gql(client, '{ review_items(group: "Book") }').data["review_items"] if i["key"] == key)
    assert reopened.get("dismissed_at") is None


def test_blocked_draft_cannot_be_saved(db):
    d = rc.draft(db, TODAY, "missing_receipt", "flag expenses over $500")
    drafts = rc._read(db, rc.DRAFTS_KEY, {})
    drafts[d["id"]]["blocked"] = ["That instruction cannot be applied to this check."]
    rc._write(db, rc.DRAFTS_KEY, drafts)
    with pytest.raises(rc.CheckRefused, match="cannot be applied"):
        rc.save_draft(db, "missing_receipt", d["id"])
