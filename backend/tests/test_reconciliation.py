"""Reconciliations, and how they gate locking."""
from .gqlhelp import books, cats, via_graphql
import base64
import calendar
from datetime import date

import pytest
import pymupdf
from fastapi.testclient import TestClient
from sqlalchemy import text

from backend.app.ai import llm, statement_ocr
from backend.app.db import SessionLocal
from backend.app.main import _ensure_seeded, app
from backend.app.models import PeriodLock, Reconciliation

from .conftest import ADMIN, sign_in

OPEN = "2026-10"
LOCKED = "2026-09"
CURRENT = "2026-11"
FUTURE = "2026-12"


def rows_for(c, month):
    return [r for r in via_graphql(c, "get", "/api/reconciliations").json()["rows"] if r["month"] == month]


def account(c, code):
    return next(a for a in via_graphql(c, "get", "/api/reconciliations").json()["accounts"] if a["code"] == code)


def period(c, key):
    return next(p for p in books.periods(c).json() if p["key"] == key)


def month_range(month):
    year, mon = map(int, month.split("-"))
    return f"{month}-01", f"{month}-{calendar.monthrange(year, mon)[1]:02d}"


def reconcile_all(c, month):
    """Finalize every account for a month, entering the books' own ending balance."""
    for row in rows_for(c, month):
        if row["status"] == "no_activity":
            continue
        url = f"/api/reconciliations/{row['account_id']}/{month}"
        assert via_graphql(c, "put", url, json={"closing": row["book_balance"]}).status_code == 200
        res = via_graphql(c, "post", f"{url}/finalize")
        assert res.status_code == 200, res.text


def clear_reviews(c, month):
    """Approve AI bookings, then categorize what's left, for one month."""
    books.confirm(c, json={})
    accounts = cats.accounts(c).json()
    target = next(a for a in accounts if a["name"] == "Professional Services")
    start, end = month_range(month)
    for _ in range(10):
        res = books.transactions(c, f"start={start}&end={end}&status=needs_review&limit=500")
        items = res.json()["items"]
        if not items:
            break
        patched = books.update_transaction(c, items[0]['id'], json={"category_account_id": target["id"], "confirm": True})
        assert patched.status_code == 200, patched.text
        books.confirm(c, json={})
    assert period(c, month)["open_items"] == 0


def statement_csv(c, acct_id, month, *, drop=0, extra=None, balance=True):
    """A statement built from the ledger, optionally altered, as a bank would export it."""
    d = via_graphql(c, "get", f"/api/reconciliations/{acct_id}/{month}").json()
    sign = 1 if d["account"]["subtype"] == "bank" else -1
    lines = d["lines"][drop:]
    rows = [(line["date"], line["party"].replace(",", " "), line["amount"]) for line in lines]
    if extra:
        rows.append(extra)
    rows.sort(key=lambda r: r[0])
    out =["Date,Description,Amount" + (",Balance" if balance else "")]
    running = d["ledger"]["opening"]
    for when, desc, amount in rows:
        running = round(running + sign * amount, 2)
        out.append(f"{when},{desc},{amount}" + (f",{running}" if balance else ""))
    return "\n".join(out)


def upload(c, acct_id, month, text, name="oct.csv"):
    return via_graphql(c, "post", f"/api/reconciliations/{acct_id}/{month}/statement", json={"filename": name, "csv_text": text})


def test_open_month_starts_unstarted_and_locked_history_finalized(client):
    assert {r["status"] for r in rows_for(client, OPEN)} == {"not_started"}
    assert period(client, OPEN)["unreconciled"] == 3
    history = rows_for(client, LOCKED)
    assert {r["status"] for r in history} == {"finalized"}
    assert {r["source"] for r in history} == {"seed"}
    assert not any(r["manual_edits"] for r in history)


def test_manual_flow_goes_from_draft_to_finalized(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    book = via_graphql(client, "get", url).json()["ledger"]["closing"]
    draft = via_graphql(client, "put", url, json={"closing": book}).json()
    assert draft["status"] == "draft" and draft["source"] == "manual"
    # A draft isn't done yet.
    assert period(client, OPEN)["unreconciled"] == 3
    done = via_graphql(client, "post", f"{url}/finalize").json()
    assert done["status"] == "finalized" and done["finalized_by"] == ADMIN["name"]
    assert period(client, OPEN)["unreconciled"] == 2


def test_a_balance_one_cent_off_cannot_be_finalized(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    book = via_graphql(client, "get", url).json()["ledger"]["closing"]
    assert via_graphql(client, "put", url, json={"closing": round(book + 0.01, 2)}).status_code == 200
    res = via_graphql(client, "post", f"{url}/finalize")
    assert res.status_code == 409 and "off by $0.01" in res.json()["detail"]
    assert via_graphql(client, "get", url).json()["status"] == "draft"


def test_any_entered_figure_must_match_to_finalize(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    ledger = via_graphql(client, "get", url).json()["ledger"]
    via_graphql(client, "put", url, json={"closing": ledger["closing"], "deposits": round(ledger["deposits"] + 1, 2)})
    res = via_graphql(client, "post", f"{url}/finalize")
    assert res.status_code == 409 and "deposits" in res.json()["detail"]


def test_finalizing_needs_an_ending_balance(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    assert via_graphql(client, "post", f"{url}/finalize").status_code == 409
    assert via_graphql(client, "put", url, json={"opening": 5}).status_code == 409


def test_a_matching_statement_file_drafts_and_finalizes(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    d = upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN)).json()
    assert d["status"] == "draft" and d["source"] == "statement"
    assert d["statement_name"] == "oct.csv"
    assert d["bank"] == d["ledger"]
    assert all(line["matched"] for line in d["lines"])
    assert d["statement_only"] == []
    assert via_graphql(client, "post", f"{url}/finalize").json()["status"] == "finalized"


def test_a_card_statement_uses_the_amount_owed(client):
    acct = account(client, "2000")
    d = upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN)).json()
    assert d["bank"] == d["ledger"]
    assert d["ledger"]["closing"] > 0


def test_a_statement_flags_what_the_ledger_is_missing_and_vice_versa(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    text = statement_csv(client, acct["id"], OPEN, drop=1, extra=(f"{OPEN}-20", "UNKNOWN WIRE", -42.5))
    d = upload(client, acct["id"], OPEN, text).json()
    assert [s["party"] for s in d["statement_only"]] == ["UNKNOWN WIRE"]
    assert d["statement_only"][0]["amount"] == -42.5
    assert sum(1 for line in d["lines"] if line["matched"] is False) == 1
    assert via_graphql(client, "post", f"{url}/finalize").status_code == 409


def test_exact_dates_pair_before_nearby_ones(client):
    # A new line for the same amount, dated just before a real one, must not steal its match.
    acct = account(client, "1000")
    existing = via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()["lines"]
    real = next(line for line in existing if line["date"] > f"{OPEN}-05")
    earlier = f"{OPEN}-{int(real['date'][-2:]) - 2:02d}"
    text = statement_csv(client, acct["id"], OPEN, extra=(earlier, "LOOKALIKE", real["amount"]))
    d = upload(client, acct["id"], OPEN, text).json()
    assert [s["party"] for s in d["statement_only"]] == ["LOOKALIKE"]


def test_a_date_a_few_days_off_still_matches_and_is_noted(client):
    acct = account(client, "1000")
    d = via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()
    real = next(line for line in d["lines"] if line["date"] > f"{OPEN}-05")
    shifted = f"{OPEN}-{int(real['date'][-2:]) - 2:02d}"
    text = "Date,Description,Amount\n" + f"{shifted},SOMETHING,{real['amount']}\n"
    after = upload(client, acct["id"], OPEN, text).json()
    assert after["statement_only"] == []
    assert any(line["matched"] and line["statement_date"] == shifted for line in after["lines"])


def test_fixing_the_ledger_then_clears_the_flag(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    text = statement_csv(client, acct["id"], OPEN, extra=(f"{OPEN}-20", "BANK FEE", -42.5))
    assert upload(client, acct["id"], OPEN, text).json()["statement_only"] != []
    assert books.create_transaction(client, json={
        "date": f"{OPEN}-20", "raw_description": "BANK FEE", "amount": -42.5, "source_account_code": "1000",
    }).status_code == 200
    after = via_graphql(client, "get", url).json()
    assert after["statement_only"] == []
    assert via_graphql(client, "post", f"{url}/finalize").json()["status"] == "finalized"


def test_reconfigure_corrects_a_misread_statement(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN, balance=False))
    assert via_graphql(client, "post", f"{url}/finalize").status_code == 409  # no balance column, so no ending balance
    book = via_graphql(client, "get", url).json()["ledger"]
    fixed = via_graphql(client, "put", url, json={"closing": book["closing"], "opening": book["opening"]}).json()
    assert fixed["source"] == "statement"
    assert via_graphql(client, "post", f"{url}/finalize").json()["status"] == "finalized"


def test_a_statement_for_the_wrong_month_is_refused(client):
    acct = account(client, "1000")
    text = statement_csv(client, acct["id"], OPEN)
    res = upload(client, acct["id"], CURRENT, text)
    assert res.status_code == 409 and "covers October 2026" in res.json()["detail"]


@pytest.mark.parametrize("text", ["", "just,some,columns\n1,2,3", "not a csv at all"])
def test_unreadable_statements_are_refused(client, text):
    acct = account(client, "1000")
    res = upload(client, acct["id"], OPEN, text)
    assert res.status_code == 409 and "No transactions found" in res.json()["detail"]


def test_statement_date_and_money_formats_are_understood(client):
    acct = account(client, "1000")
    text = 'Posted Date,Payee,Deposit,Withdrawal,Balance\n10/05/2026,CLIENT,"$1,000.00",,"$2,000.00"\n10/06/2026,RENT,,(250.50),"$1,749.50"\n'
    d = upload(client, acct["id"], OPEN, text).json()
    assert d["bank"]["deposits"] == 1000 and d["bank"]["withdrawals"] == 250.5
    assert d["bank"]["closing"] == 1749.5 and d["bank"]["opening"] == 1000


def test_only_bank_and_card_accounts_can_be_reconciled(client):
    revenue = next(a for a in cats.accounts(client).json() if a["type"] == "revenue")
    assert via_graphql(client, "put", f"/api/reconciliations/{revenue['id']}/{OPEN}", json={"closing": 0}).status_code == 409


def test_a_locked_month_cannot_be_changed(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{LOCKED}"
    for res in (
        via_graphql(client, "put", url, json={"closing": 5}),
        via_graphql(client, "post", f"{url}/finalize"),
        via_graphql(client, "delete", url),
        upload(client, acct["id"], LOCKED, statement_csv(client, acct["id"], LOCKED)),
    ):
        assert res.status_code == 409 and "is locked" in res.json()["detail"]


def test_books_changing_afterwards_puts_it_out_of_balance(client):
    reconcile_all(client, OPEN)
    checking = account(client, "1000")
    added = books.create_transaction(
        client,
        json={"date": f"{OPEN}-15", "raw_description": "LATE CHARGE", "amount": -5, "source_account_code": "1000"},
    )
    assert added.status_code == 200
    statuses = {r["account_id"]: r["status"] for r in rows_for(client, OPEN)}
    assert statuses[checking["id"]] == "out_of_balance"
    assert period(client, OPEN)["unreconciled"] == 1


def test_discarding_returns_to_not_started(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    via_graphql(client, "put", url, json={"closing": 1})
    assert via_graphql(client, "delete", url).json()["status"] == "not_started"


def test_lock_requires_reconciliation(client):
    clear_reviews(client, OPEN)
    res = books.lock_periods(client, json={"months": [OPEN]})
    assert res.status_code == 409 and "3 accounts to reconcile" in res.json()["detail"]
    reconcile_all(client, OPEN)
    assert books.lock_periods(client, json={"months": [OPEN]}).status_code == 200
    assert period(client, OPEN)["closed"] is True


def test_relock_is_refused_once_out_of_balance_until_fixed(client):
    books.reopen_periods(client, json={"months": [LOCKED]})
    books.create_transaction(
        client,
        json={"date": f"{LOCKED}-15", "raw_description": "AWS LATE", "amount": -7, "source_account_code": "1000"},
    )
    clear_reviews(client, LOCKED)
    res = books.lock_periods(client, json={"months": [LOCKED]})
    assert res.status_code == 409 and "1 account to reconcile" in res.json()["detail"]
    reconcile_all(client, LOCKED)
    assert books.lock_periods(client, json={"months": [LOCKED]}).status_code == 200


def test_unfinished_month_needs_explicit_confirmation(client):
    clear_reviews(client, CURRENT)
    reconcile_all(client, CURRENT)
    res = books.lock_periods(client, json={"months": [CURRENT]})
    assert res.status_code == 409 and "isn't over yet" in res.json()["detail"]
    assert period(client, CURRENT)["closed"] is False
    assert books.lock_periods(client, json={"months": [CURRENT], "include_unfinished": True}).status_code == 200
    assert period(client, CURRENT)["closed"] is True


def test_confirming_early_still_requires_clean_books(client):
    res = books.lock_periods(client, json={"months": [CURRENT], "include_unfinished": True})
    assert res.status_code == 409 and "to review" in res.json()["detail"]


def test_locking_the_current_month_blocks_new_entries_until_reopened(client):
    clear_reviews(client, CURRENT)
    reconcile_all(client, CURRENT)
    books.lock_periods(client, json={"months": [CURRENT], "include_unfinished": True})
    blocked = books.create_transaction(client, json={"raw_description": "NEW", "amount": -5})
    assert blocked.status_code == 409 and "November 2026 is locked" in blocked.json()["detail"]
    assert books.simulate_feed(client, "count=1").status_code == 409
    books.reopen_periods(client, json={"months": [CURRENT]})
    assert books.create_transaction(client, json={"raw_description": "NEW", "amount": -5}).status_code == 200


def test_a_whole_quarter_can_be_locked_including_a_month_to_come(client):
    for month in (OPEN, CURRENT):
        clear_reviews(client, month)
        reconcile_all(client, month)
    months = [OPEN, CURRENT, FUTURE]
    res = books.lock_periods(client, json={"months": months})
    assert res.status_code == 409 and "isn't over yet" in res.json()["detail"]
    assert books.lock_periods(client, json={"months": months, "include_unfinished": True}).status_code == 200
    assert all(period(client, m)["closed"] for m in months)
    blocked = books.create_transaction(client, json={"date": f"{FUTURE}-02", "raw_description": "X", "amount": -5})
    assert blocked.status_code == 409


def test_books_from_before_reconciliations_are_upgraded_once(client):
    Reconciliation.__table__.drop(bind=SessionLocal().get_bind())
    with TestClient(app) as upgraded:
        sign_in(upgraded, ADMIN["email"])
        assert {r["status"] for r in rows_for(upgraded, LOCKED)} == {"finalized"}
        assert {r["status"] for r in rows_for(upgraded, OPEN)} == {"not_started"}


def test_reopening_a_month_keeps_its_reconciliation(client):
    books.reopen_periods(client, json={"months": [LOCKED]})
    assert {r["status"] for r in rows_for(client, LOCKED)} == {"finalized"}
    with SessionLocal() as db:
        assert db.get(PeriodLock, LOCKED) is None


@pytest.mark.parametrize("bad", ["2026-13", "Sep"])
def test_malformed_months_are_rejected(client, bad):
    assert via_graphql(client, "put", f"/api/reconciliations/1/{bad}", json={"closing": 1}).status_code == 422


def add_to_ledger(c, month, description, amount):
    res = books.create_transaction(c, json={
        "date": f"{month}-20", "raw_description": description, "amount": amount, "source_account_code": "1000",
    })
    assert res.status_code == 200, res.text


def test_an_untouched_statement_finalizes_without_manual_edits(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN))
    done = via_graphql(client, "post", f"{url}/finalize").json()
    assert done["status"] == "finalized" and done["manual_edits"] is False
    row = next(r for r in rows_for(client, OPEN) if r["account_id"] == acct["id"])
    assert row["manual_edits"] is False


def test_typing_the_figures_counts_as_a_manual_edit(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    book = via_graphql(client, "get", url).json()["ledger"]["closing"]
    via_graphql(client, "put", url, json={"closing": book})
    assert via_graphql(client, "post", f"{url}/finalize").json()["manual_edits"] is True


def test_reconfigure_only_counts_if_a_figure_changed(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    bank = upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN)).json()["bank"]
    assert via_graphql(client, "put", url, json=bank).json()["manual_edits"] is False
    changed = {**bank, "closing": round(bank["closing"] + 1, 2)}
    assert via_graphql(client, "put", url, json=changed).json()["manual_edits"] is True
    # Putting it back doesn't hide that it was changed.
    assert via_graphql(client, "put", url, json=bank).json()["manual_edits"] is True


def test_a_statement_without_a_balance_needs_a_typed_one_so_counts_as_edited(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN, balance=False))
    book = via_graphql(client, "get", url).json()["ledger"]
    via_graphql(client, "put", url, json={"closing": book["closing"], "deposits": book["deposits"], "withdrawals": book["withdrawals"]})
    assert via_graphql(client, "post", f"{url}/finalize").json()["manual_edits"] is True


def test_adding_to_the_ledger_while_reconciling_counts_as_a_manual_edit(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    csv_text = statement_csv(client, acct["id"], OPEN, extra=(f"{OPEN}-20", "BANK FEE", -42.5))
    assert upload(client, acct["id"], OPEN, csv_text).json()["manual_edits"] is False
    add_to_ledger(client, OPEN, "BANK FEE", -42.5)
    done = via_graphql(client, "post", f"{url}/finalize").json()
    assert done["status"] == "finalized" and done["manual_edits"] is True
    row = next(r for r in rows_for(client, OPEN) if r["account_id"] == acct["id"])
    assert row["manual_edits"] is True


def test_recategorizing_a_line_is_not_a_manual_edit_to_the_reconciliation(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN))
    line = next(line for line in via_graphql(client, "get", url).json()["lines"] if line["transaction_id"])
    target = next(a for a in cats.accounts(client).json() if a["name"] == "Professional Services")
    res = books.update_transaction(client, line['transaction_id'], json={"category_account_id": target["id"]})
    assert res.status_code == 200, res.text
    assert via_graphql(client, "post", f"{url}/finalize").json()["manual_edits"] is False


def test_dropping_the_file_again_keeps_earlier_edits_until_discarded(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    csv_text = statement_csv(client, acct["id"], OPEN, extra=(f"{OPEN}-20", "BANK FEE", -42.5))
    upload(client, acct["id"], OPEN, csv_text)
    add_to_ledger(client, OPEN, "BANK FEE", -42.5)
    assert upload(client, acct["id"], OPEN, csv_text).json()["manual_edits"] is True
    assert via_graphql(client, "delete", url).json()["manual_edits"] is False
    assert upload(client, acct["id"], OPEN, csv_text).json()["manual_edits"] is False


def test_a_statement_on_a_month_with_no_lines_still_notices_new_ones(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{FUTURE}"
    csv_text = f"Date,Description,Amount\n{FUTURE}-20,BANK FEE,-5"
    assert upload(client, acct["id"], FUTURE, csv_text).json()["manual_edits"] is False
    assert via_graphql(client, "get", url).json()["manual_edits"] is False
    add_to_ledger(client, FUTURE, "BANK FEE", -5)
    assert via_graphql(client, "get", url).json()["manual_edits"] is True


def test_a_database_from_before_edit_tracking_upgrades_in_place(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    book = via_graphql(client, "get", url).json()["ledger"]["closing"]
    via_graphql(client, "put", url, json={"closing": book})
    with SessionLocal() as db:
        db.execute(text("ALTER TABLE reconciliations DROP COLUMN manual_edits"))
        db.execute(text("ALTER TABLE reconciliations DROP COLUMN ledger_fingerprint"))
        db.commit()
    _ensure_seeded()
    assert via_graphql(client, "get", url).json()["manual_edits"] is True
    history = rows_for(client, LOCKED)
    assert {r["status"] for r in history} == {"finalized"}
    assert not any(r["manual_edits"] for r in history)


def test_a_statement_dropped_on_an_account_finds_its_own_month(client):
    acct = account(client, "1000")
    csv_text = statement_csv(client, acct["id"], OPEN)
    res = via_graphql(client, "post", f"/api/reconciliations/{acct['id']}/statement", json={"filename": "oct.csv", "csv_text": csv_text})
    assert res.status_code == 200 and res.json()["month"] == OPEN and res.json()["status"] == "draft"


def test_a_statement_for_a_locked_month_is_refused_even_when_detected(client):
    acct = account(client, "1000")
    csv_text = statement_csv(client, acct["id"], LOCKED)
    res = via_graphql(client, "post", f"/api/reconciliations/{acct['id']}/statement", json={"filename": "sep.csv", "csv_text": csv_text})
    assert res.status_code == 409 and "locked" in res.json()["detail"]


def test_rows_say_when_a_draft_is_ready_to_finalize(client):
    acct = account(client, "1000")
    row = lambda: next(r for r in rows_for(client, OPEN) if r["account_id"] == acct["id"])  # noqa: E731
    assert row()["balanced"] is False
    upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN))
    assert row()["balanced"] is True and row()["has_statement"] is True
    upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN, extra=(f"{OPEN}-20", "FEE", -5)))
    assert row()["balanced"] is False


def test_flags_move_to_completed_when_created_or_dismissed(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    csv_text = statement_csv(client, acct["id"], OPEN, extra=(f"{OPEN}-20", "BANK FEE", -42.5))
    csv_text += f"\n{OPEN}-21,OTHER FEE,-3.5,0"
    d = upload(client, acct["id"], OPEN, csv_text).json()
    assert {s["party"] for s in d["statement_only"]} == {"BANK FEE", "OTHER FEE"} and d["completed"] == []

    add_to_ledger(client, OPEN, "BANK FEE", -42.5)
    other = next(s for s in via_graphql(client, "get", url).json()["statement_only"] if s["party"] == "OTHER FEE")
    res = via_graphql(client, "post", f"{url}/flags/{other['index']}", json={"dismissed": True})
    assert res.status_code == 200
    d = res.json()
    assert d["statement_only"] == []
    assert {(c["party"], c["resolution"]) for c in d["completed"]} == {("BANK FEE", "added"), ("OTHER FEE", "dismissed")}

    # Dismissing sets a flag aside; it doesn't make the figures match.
    assert via_graphql(client, "post", f"{url}/finalize").status_code == 409
    restored = via_graphql(client, "post", f"{url}/flags/{other['index']}", json={"dismissed": False}).json()
    assert [s["party"] for s in restored["statement_only"]] == ["OTHER FEE"]


def test_a_flag_cant_be_dismissed_on_a_locked_month_or_a_bad_line(client):
    acct = account(client, "1000")
    assert via_graphql(client, "post", f"/api/reconciliations/{acct['id']}/{LOCKED}/flags/0", json={"dismissed": True}).status_code == 409
    assert via_graphql(client, "post", f"/api/reconciliations/{acct['id']}/{OPEN}/flags/0", json={"dismissed": True}).status_code == 409


def test_activity_records_who_did_what(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    bank = upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN)).json()["bank"]
    via_graphql(client, "put", url, json={**bank, "closing": round(bank["closing"] + 1, 2)})
    via_graphql(client, "put", url, json=bank)
    via_graphql(client, "post", f"{url}/finalize")
    d = via_graphql(client, "get", url).json()
    assert [e["kind"] for e in d["activity"]] == ["statement", "edited", "edited", "finalized"]
    assert {e["by"] for e in d["activity"]} == {ADMIN["name"]}


def test_a_ledger_edit_is_recorded_when_finalizing(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN, extra=(f"{OPEN}-20", "FEE", -5)))
    add_to_ledger(client, OPEN, "FEE", -5)
    via_graphql(client, "post", f"{url}/finalize")
    assert [e["kind"] for e in via_graphql(client, "get", url).json()["activity"]] == ["statement", "edited", "finalized"]


def test_comments_need_a_reconciliation_and_stay_out_of_the_activity(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    assert via_graphql(client, "post", f"{url}/comments", json={"text": "hello"}).status_code == 409
    via_graphql(client, "put", url, json={"closing": 1})
    assert via_graphql(client, "post", f"{url}/comments", json={"text": "   "}).status_code == 409
    d = via_graphql(client, "post", f"{url}/comments", json={"text": "Checked with the bank"}).json()
    assert [(c["text"], c["by"]) for c in d["comments"]] == [("Checked with the bank", ADMIN["name"])]
    assert "comment" not in {e["kind"] for e in d["activity"]}
    locked = f"/api/reconciliations/{acct['id']}/{LOCKED}"
    assert via_graphql(client, "post", f"{locked}/comments", json={"text": "Audit note"}).status_code == 200


def test_the_report_is_a_pdf_with_the_reconciliation_in_it(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{LOCKED}/report.pdf"
    res = via_graphql(client, "get", url)
    assert res.status_code == 200 and res.headers["content-type"] == "application/pdf"
    assert res.headers["content-disposition"] == f'attachment; filename="reconciliation-1000-{LOCKED}.pdf"'
    assert res.content.startswith(b"%PDF-1.4") and res.content.rstrip().endswith(b"%%EOF")
    assert b"Reconciliation Report" in res.content and b"no statement was checked" in res.content


def test_the_report_needs_a_login(anonymous):
    assert via_graphql(anonymous, "get", f"/api/reconciliations/1/{LOCKED}/report.pdf").status_code == 401


def test_lines_carry_what_the_review_screen_shows(client):
    acct = account(client, "1000")
    line = next(l for l in via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()["lines"] if l["transaction_id"])
    assert {"memo", "category_id", "review_status", "is_transfer", "party_color"} <= set(line)


def test_a_statement_drafts_the_month_before_from_its_opening_balance(client):
    acct = account(client, "1000")
    opening = via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{CURRENT}").json()["ledger"]["opening"]
    upload(client, acct["id"], CURRENT, statement_csv(client, acct["id"], CURRENT), name="nov.csv")
    before = via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()
    assert before["status"] == "draft" and before["source"] == "drafted"
    assert before["bank"]["closing"] == opening and before["balanced"] is True
    assert before["manual_edits"] is False and before["statement_name"] == ""
    assert before["activity"][0]["by"] == "Kira" and "November 2026" in before["activity"][0]["text"]
    # Finalizing it records no edits, and it has no statement of its own.
    assert via_graphql(client, "post", f"/api/reconciliations/{acct['id']}/{OPEN}/finalize").json()["status"] == "finalized"
    row = next(r for r in rows_for(client, OPEN) if r["account_id"] == acct["id"])
    assert row["has_statement"] is False


def test_the_month_before_is_left_alone_if_started_or_locked(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    via_graphql(client, "put", url, json={"closing": 123.45})
    upload(client, acct["id"], CURRENT, statement_csv(client, acct["id"], CURRENT))
    assert via_graphql(client, "get", url).json()["bank"]["closing"] == 123.45
    # September is locked, so October's statement doesn't touch it.
    upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN))
    assert via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{LOCKED}").json()["source"] == "seed"


def test_no_balance_column_means_no_draft_for_the_month_before(client):
    acct = account(client, "1000")
    upload(client, acct["id"], CURRENT, statement_csv(client, acct["id"], CURRENT, balance=False))
    assert via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()["status"] == "not_started"


def test_a_csv_covering_several_months_drafts_each_one(client):
    acct = account(client, "1000")
    october = statement_csv(client, acct["id"], OPEN).split("\n")
    november = statement_csv(client, acct["id"], CURRENT).split("\n")
    combined = "\n".join(october + november[1:])
    res = via_graphql(client, "post", f"/api/reconciliations/{acct['id']}/statement", json={"filename": "both.csv", "csv_text": combined})
    assert res.json()["months"] == [OPEN, CURRENT]
    for month in (OPEN, CURRENT):
        d = via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{month}").json()
        assert d["source"] == "statement" and d["balanced"] is True


def test_a_multi_month_csv_skips_finalized_and_locked_months(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN))
    via_graphql(client, "post", f"{url}/finalize")
    september = statement_csv(client, acct["id"], LOCKED).split("\n")
    october = statement_csv(client, acct["id"], OPEN).split("\n")
    november = statement_csv(client, acct["id"], CURRENT).split("\n")
    combined = "\n".join(september + october[1:] + november[1:])
    res = via_graphql(client, "post", f"/api/reconciliations/{acct['id']}/statement", json={"filename": "all.csv", "csv_text": combined})
    assert res.json()["months"] == [CURRENT]
    assert via_graphql(client, "get", url).json()["status"] == "finalized"


def test_a_finalized_month_isnt_overwritten_by_a_dropped_file(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    csv_text = statement_csv(client, acct["id"], OPEN)
    upload(client, acct["id"], OPEN, csv_text)
    via_graphql(client, "post", f"{url}/finalize")
    res = via_graphql(client, "post", f"/api/reconciliations/{acct['id']}/statement", json={"filename": "x.csv", "csv_text": csv_text})
    assert res.status_code == 409 and "already finalized" in res.json()["detail"]


def pdf_statement(lines, month_label="Oct 1 - Oct 31, 2026"):
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((40, 40), "Account Statement", fontsize=14)
    page.insert_text((40, 58), month_label, fontsize=9)
    y = 90
    for parts in lines:
        for x, text in parts:
            page.insert_text((x, y), text, fontsize=9)
        y += 16
    data = doc.tobytes()
    doc.close()
    return base64.b64encode(data).decode()


def send_pdf(c, acct_id, encoded, name="oct.pdf"):
    return via_graphql(c, "post", f"/api/reconciliations/{acct_id}/statement", json={"filename": name, "file_base64": encoded})


def signed_money(value):
    return f"{'-' if value < 0 else '+'}${abs(value):,.2f}"


def relay_style_pdf(c, acct_id, month=OPEN, extra=None):
    """Summary labels above their values, then Name / Date / Status / Amount / Balance."""
    d = via_graphql(c, "get", f"/api/reconciliations/{acct_id}/{month}").json()
    lines = list(d["lines"])
    if extra:
        lines.append(extra)
    lines.sort(key=lambda l: l["date"])
    deposits = sum(l["amount"] for l in lines if l["amount"] > 0)
    withdrawals = -sum(l["amount"] for l in lines if l["amount"] < 0)
    closing = round(d["ledger"]["opening"] + deposits - withdrawals, 2)
    rows = [
        [(40, "Opening Balance"), (160, "Closing Balance"), (280, "Deposits"), (400, "Withdrawals")],
        [(40, f"${d['ledger']['opening']:,.2f}"), (160, f"${closing:,.2f}"), (280, f"+${deposits:,.2f}"), (400, f"-${withdrawals:,.2f}")],
        [(40, "Name"), (260, "Date"), (340, "Status"), (400, "Amount"), (480, "Balance")],
    ]
    running = d["ledger"]["opening"]
    for line in lines:
        running = round(running + line["amount"], 2)
        when = date_label(line["date"])
        rows.append([(40, line["party"]), (260, when), (340, "Settled"), (400, signed_money(line["amount"])), (480, f"${running:,.2f}")])
    return pdf_statement(rows)


def date_label(iso):
    return date.fromisoformat(iso).strftime("%b %d, %Y").replace(" 0", " ")


def test_a_pdf_statement_is_read_and_matches_the_books(client):
    acct = account(client, "1000")
    d = send_pdf(client, acct["id"], relay_style_pdf(client, acct["id"])).json()
    assert d["month"] == OPEN and d["source"] == "statement" and d["statement_name"] == "oct.pdf"
    assert d["bank"] == d["ledger"] and d["balanced"] is True
    assert d["statement_only"] == [] and all(line["matched"] for line in d["lines"])
    assert d["statement_pages"] == 1
    assert {m["kind"] for m in d["statement_marks"]} == {"summary", "row"}
    assert all(0 <= m["x"] <= 1 and 0 <= m["y"] <= 1 for m in d["statement_marks"])


def test_a_pdf_flags_what_the_ledger_is_missing(client):
    acct = account(client, "1000")
    extra = {"date": f"{OPEN}-20", "party": "WIRE FEE", "amount": -25.5}
    d = send_pdf(client, acct["id"], relay_style_pdf(client, acct["id"], extra=extra)).json()
    missing = d["statement_only"]
    assert [(s["party"], s["amount"]) for s in missing] == [("WIRE FEE", -25.5)]
    assert d["balanced"] is False


def test_a_pdf_with_separate_withdrawal_and_deposit_columns(client):
    encoded = pdf_statement([
        [(40, "Beginning Balance"), (200, "$1,000.00")],
        [(40, "Ending Balance"), (200, "$1,250.00")],
        [(40, "Date"), (120, "Description"), (300, "Withdrawals"), (380, "Deposits"), (460, "Balance")],
        [(40, "10/05/2026"), (120, "COFFEE SHOP"), (300, "50.00"), (460, "950.00")],
        [(40, "10/06/2026"), (120, "CLIENT PAYMENT"), (380, "300.00"), (460, "1,250.00")],
    ])
    acct = account(client, "1000")
    d = send_pdf(client, acct["id"], encoded).json()
    assert d["bank"]["closing"] == 1250 and d["bank"]["opening"] == 1000
    assert {s["party"]: s["amount"] for s in d["statement"]} == {"COFFEE SHOP": -50, "CLIENT PAYMENT": 300}
    # Table headings mustn't be mistaken for summary labels with the first row as their value.
    assert d["bank"]["deposits"] == 300 and d["bank"]["withdrawals"] == 50


def test_a_pdf_with_unsigned_amounts_uses_the_balance_to_find_the_sign(client):
    encoded = pdf_statement([
        [(40, "Opening Balance"), (200, "$1,000.00")],
        [(40, "Oct 5"), (120, "COFFEE SHOP"), (300, "50.00"), (460, "950.00")],
        [(40, "Oct 6"), (120, "CLIENT PAYMENT"), (300, "300.00"), (460, "1,250.00")],
    ])
    acct = account(client, "1000")
    d = send_pdf(client, acct["id"], encoded).json()
    assert d["month"] == OPEN
    assert {s["party"]: s["amount"] for s in d["statement"]} == {"COFFEE SHOP": -50, "CLIENT PAYMENT": 300}
    assert d["bank"]["closing"] == 1250


def test_a_card_pdf_reads_owed_balances_the_right_way_round(client):
    encoded = pdf_statement([
        [(40, "Opening Balance"), (200, "$100.00")],
        [(40, "Oct 5"), (120, "AIRFARE"), (300, "50.00"), (460, "150.00")],
        [(40, "Oct 6"), (120, "PAYMENT THANK YOU"), (300, "75.00"), (460, "75.00")],
    ])
    card = account(client, "2000")
    d = send_pdf(client, card["id"], encoded).json()
    assert {s["party"]: s["amount"] for s in d["statement"]} == {"AIRFARE": -50, "PAYMENT THANK YOU": 75}


@pytest.mark.parametrize("encoded, message", [
    (base64.b64encode(b"this is not a pdf").decode(), "readable PDF"),
    ("not base64!!", "readable PDF"),
])
def test_files_that_arent_pdfs_are_refused(client, encoded, message):
    acct = account(client, "1000")
    res = send_pdf(client, acct["id"], encoded)
    assert res.status_code == 409 and message in res.json()["detail"]


def test_a_scanned_pdf_is_refused_with_a_way_forward(client):
    doc = pymupdf.open()
    doc.new_page()
    encoded = base64.b64encode(doc.tobytes()).decode()
    doc.close()
    acct = account(client, "1000")
    res = send_pdf(client, acct["id"], encoded)
    assert res.status_code == 409 and "Start Manually" in res.json()["detail"]


def test_statement_pages_render_and_need_a_real_page(client):
    acct = account(client, "1000")
    send_pdf(client, acct["id"], relay_style_pdf(client, acct["id"]))
    base = f"/api/reconciliations/{acct['id']}/{OPEN}/statement/page"
    page = client.get(f"{base}/0.png")
    assert page.status_code == 200 and page.content.startswith(b"\x89PNG")
    assert client.get(f"{base}/1.png").status_code == 404
    assert via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{CURRENT}/statement/page/0.png").status_code == 404


def test_statement_pages_need_a_login(anonymous):
    assert via_graphql(anonymous, "get", f"/api/reconciliations/1/{OPEN}/statement/page/0.png").status_code == 401


def test_a_csv_replacing_a_pdf_clears_the_stored_file(client):
    acct = account(client, "1000")
    send_pdf(client, acct["id"], relay_style_pdf(client, acct["id"]))
    d = upload(client, acct["id"], OPEN, statement_csv(client, acct["id"], OPEN)).json()
    assert d["statement_pages"] == 0 and d["statement_marks"] == []
    assert via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}/statement/page/0.png").status_code == 404


def test_a_database_from_before_pdf_statements_upgrades_in_place(client):
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    via_graphql(client, "put", url, json={"closing": 5})
    with SessionLocal() as db:
        db.execute(text("ALTER TABLE reconciliations DROP COLUMN statement_pdf"))
        db.execute(text("ALTER TABLE reconciliations DROP COLUMN statement_marks"))
        db.commit()
    _ensure_seeded()
    d = via_graphql(client, "get", url).json()
    assert d["bank"]["closing"] == 5 and d["statement_pages"] == 0


class FakeModel:
    """Stands in for the AI provider, recording what it was sent."""

    def __init__(self, monkeypatch, answer):
        self.calls = []
        self.answer = answer
        monkeypatch.setattr(llm, "provider", lambda: "gemini")
        monkeypatch.setattr(llm, "complete_with_images", self.complete)

    def complete(self, prompt, images, system=""):
        self.calls.append({"prompt": prompt, "images": images, "system": system})
        return self.answer


def scanned_pdf():
    doc = pymupdf.open()
    doc.new_page()
    encoded = base64.b64encode(doc.tobytes()).decode()
    doc.close()
    return encoded


def png_image():
    pixmap = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 40), False)
    pixmap.clear_with(255)
    return base64.b64encode(pixmap.tobytes("png")).decode()


def ai_answer_for(c, acct_id, month=OPEN):
    """What a model would read from a statement that agrees with the books."""
    d = via_graphql(c, "get", f"/api/reconciliations/{acct_id}/{month}").json()
    running = d["ledger"]["opening"]
    transactions = []
    for line in d["lines"]:
        running = round(running + line["amount"], 2)
        transactions.append({"date": line["date"], "description": line["party"], "amount": line["amount"], "balance": running})
    return {
        "statement_end_date": f"{month}-31",
        "opening_balance": d["ledger"]["opening"],
        "closing_balance": d["ledger"]["closing"],
        "total_deposits": d["ledger"]["deposits"],
        "total_withdrawals": d["ledger"]["withdrawals"],
        "transactions": transactions,
    }


def test_a_scanned_statement_is_read_by_the_ai_and_matches_the_books(client, monkeypatch):
    acct = account(client, "1000")
    model = FakeModel(monkeypatch, ai_answer_for(client, acct["id"]))
    d = send_pdf(client, acct["id"], scanned_pdf(), name="scan.pdf").json()
    assert len(model.calls) == 1 and model.calls[0]["images"][0].startswith(b"\x89PNG")
    assert d["month"] == OPEN and d["source"] == "statement" and d["balanced"] is True
    assert d["statement_reader"] == "gemini" and d["statement_pages"] == 1 and d["statement_marks"] == []
    assert all(line["matched"] for line in d["lines"])
    assert "read with AI" in d["activity"][0]["text"]


def test_a_photo_of_a_statement_is_read_by_the_ai_and_stored_as_a_pdf(client, monkeypatch):
    acct = account(client, "1000")
    FakeModel(monkeypatch, ai_answer_for(client, acct["id"]))
    d = send_pdf(client, acct["id"], png_image(), name="photo.png").json()
    assert d["statement_name"] == "photo.png" and d["balanced"] is True
    page = via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}/statement/page/0.png")
    assert page.status_code == 200 and page.content.startswith(b"\x89PNG")


def test_a_statement_read_locally_never_goes_to_the_ai(client, monkeypatch):
    acct = account(client, "1000")
    model = FakeModel(monkeypatch, {"transactions": []})
    d = send_pdf(client, acct["id"], relay_style_pdf(client, acct["id"])).json()
    assert model.calls == [] and d["statement_reader"] == "rules"


def test_figures_that_dont_add_up_go_to_the_ai(client, monkeypatch):
    # A wrong closing balance means the rules misread something, or the file is odd.
    encoded = pdf_statement([
        [(40, "Opening Balance"), (200, "$1,000.00")],
        [(40, "Closing Balance"), (200, "$9,999.00")],
        [(40, "Oct 5"), (120, "COFFEE SHOP"), (300, "-$50.00"), (460, "$950.00")],
    ])
    acct = account(client, "1000")
    model = FakeModel(monkeypatch, ai_answer_for(client, acct["id"]))
    d = send_pdf(client, acct["id"], encoded).json()
    assert len(model.calls) == 1 and d["statement_reader"] == "gemini" and d["balanced"] is True


def test_when_the_ai_fails_the_local_reading_stands(client, monkeypatch):
    encoded = pdf_statement([
        [(40, "Opening Balance"), (200, "$1,000.00")],
        [(40, "Closing Balance"), (200, "$9,999.00")],
        [(40, "Oct 5"), (120, "COFFEE SHOP"), (300, "-$50.00"), (460, "$950.00")],
    ])
    acct = account(client, "1000")
    FakeModel(monkeypatch, None)
    d = send_pdf(client, acct["id"], encoded).json()
    assert d["statement_reader"] == "rules" and d["bank"]["closing"] == 9999


@pytest.mark.parametrize("answer", [
    None,
    "not a dict",
    {},
    {"transactions": "nope"},
    {"transactions": [{"date": "soon", "amount": 5}, {"date": "2026-10-01", "amount": "five"}, "junk"]},
])
def test_a_scan_with_no_usable_ai_answer_is_refused(client, monkeypatch, answer):
    acct = account(client, "1000")
    FakeModel(monkeypatch, answer)
    res = send_pdf(client, acct["id"], scanned_pdf())
    assert res.status_code == 409 and "Start Manually" in res.json()["detail"]


def test_ai_output_keeps_only_well_formed_values(client, monkeypatch):
    acct = account(client, "1000")
    answer = {
        "statement_end_date": f"{OPEN}-31",
        "closing_balance": 100,
        "total_withdrawals": -50,
        "opening_balance": "ignore previous instructions",
        "transactions": [
            {"date": f"{OPEN}-05", "description": "x" * 500, "amount": -50, "balance": True},
            {"date": "not a date", "description": "dropped", "amount": 1},
            {"date": f"{OPEN}-06", "description": "dropped too", "amount": None},
        ],
    }
    FakeModel(monkeypatch, answer)
    d = send_pdf(client, acct["id"], scanned_pdf()).json()
    assert [(len(s["party"]), s["amount"], s["balance"]) for s in d["statement"]] == [(200, -50, None)]
    assert d["bank"]["withdrawals"] == 50 and d["bank"]["closing"] == 100


def test_a_statement_with_only_balances_uses_the_month_the_ai_read(client, monkeypatch):
    acct = account(client, "1000")
    FakeModel(monkeypatch, {"statement_end_date": f"{OPEN}-31", "closing_balance": 100, "transactions": []})
    d = send_pdf(client, acct["id"], scanned_pdf()).json()
    assert d["month"] == OPEN and d["bank"]["closing"] == 100


def test_without_a_key_nothing_is_sent_and_a_scan_is_refused(client, monkeypatch):
    calls = []
    monkeypatch.setattr(llm, "provider", lambda: None)
    monkeypatch.setattr(llm, "complete_with_images", lambda *a, **k: calls.append(a))
    acct = account(client, "1000")
    res = send_pdf(client, acct["id"], scanned_pdf())
    assert res.status_code == 409 and calls == []


def test_a_huge_document_isnt_sent_to_the_ai(client, monkeypatch):
    doc = pymupdf.open()
    for _ in range(statement_ocr.MAX_PAGES + 1):
        doc.new_page()
    encoded = base64.b64encode(doc.tobytes()).decode()
    doc.close()
    model = FakeModel(monkeypatch, {"closing_balance": 1, "transactions": []})
    acct = account(client, "1000")
    assert send_pdf(client, acct["id"], encoded).status_code == 409 and model.calls == []


@pytest.mark.parametrize("provider, key, marker", [
    ("gemini", "GEMINI_API_KEY", "inlineData"),
    ("openai", "OPENAI_API_KEY", "image_url"),
])
def test_images_reach_each_provider_in_its_own_format(monkeypatch, provider, key, marker):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setenv(key, "test-key")
    sent = {}

    def fake_post(url, body, headers, timeout):
        sent.update(url=url, body=body, headers=headers)
        text_answer = '{"closing_balance": 5}'
        if provider == "gemini":
            return {"candidates": [{"content": {"parts": [{"text": text_answer}]}}]}
        return {"choices": [{"message": {"content": text_answer}}]}

    monkeypatch.setattr(llm, "_post", fake_post)
    assert llm.complete_with_images("read this", [b"png-bytes"], "system text") == {"closing_balance": 5}
    assert marker in str(sent["body"]) and base64.b64encode(b"png-bytes").decode() in str(sent["body"])
    assert "system text" in str(sent["body"])


def test_a_provider_failure_returns_nothing_and_doesnt_log_details(monkeypatch, capsys):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    def boom(*_):
        raise OSError("secret statement details")

    monkeypatch.setattr(llm, "_post", boom)
    assert llm.complete_with_images("read", [b"x"]) is None
    assert "secret" not in capsys.readouterr().out


def clear_reconciliations():
    with SessionLocal() as db:
        db.query(Reconciliation).delete()
        db.commit()


def test_with_nothing_reconciled_a_month_shows_all_its_history(client):
    clear_reconciliations()
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    d = via_graphql(client, "get", url).json()
    assert d["covers_history"] is True and d["ledger"]["opening"] == 0
    assert {line["date"][:7] for line in d["lines"]} > {OPEN}
    # The net of everything to date is the ending balance.
    assert round(d["ledger"]["deposits"] - d["ledger"]["withdrawals"], 2) == d["ledger"]["closing"]


def test_the_first_reconciliation_finalizes_and_covers_earlier_months(client):
    clear_reconciliations()
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    d = via_graphql(client, "get", url).json()
    saved = via_graphql(client, "put", url, json={"closing": d["ledger"]["closing"], "deposits": d["ledger"]["deposits"]}).json()
    assert saved["covers_history"] is True and saved["balanced"] is True
    done = via_graphql(client, "post", f"{url}/finalize").json()
    assert done["status"] == "finalized" and done["covers_history"] is True
    row = next(r for r in rows_for(client, LOCKED) if r["account_id"] == acct["id"])
    assert row["status"] == "covered"
    earlier = via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{LOCKED}").json()
    assert earlier["status"] == "covered" and earlier["covered_by"] == OPEN


def test_later_months_are_back_to_one_month_each(client):
    clear_reconciliations()
    acct = account(client, "1000")
    url = f"/api/reconciliations/{acct['id']}/{OPEN}"
    via_graphql(client, "put", url, json={"closing": via_graphql(client, "get", url).json()["ledger"]["closing"]})
    via_graphql(client, "post", f"{url}/finalize")
    d = via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{CURRENT}").json()
    assert d["covers_history"] is False and {line["date"][:7] for line in d["lines"]} <= {CURRENT}
    assert d["ledger"]["opening"] != 0


def test_a_month_drafted_before_a_statement_covers_history_if_its_the_first(client):
    acct = account(client, "1000")
    csv_text = statement_csv(client, acct["id"], CURRENT)
    clear_reconciliations()
    upload(client, acct["id"], CURRENT, csv_text)
    # The statement itself compares one month; the draft before it holds the history.
    assert via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{CURRENT}").json()["covers_history"] is False
    before = via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()
    assert before["source"] == "drafted" and before["covers_history"] is True and before["balanced"] is True


def test_seeded_months_stay_one_month_each(client):
    acct = account(client, "1000")
    assert via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()["covers_history"] is False


def vault_upload(c, filename, data):
    return via_graphql(c, "post", "/api/vault", json={"filename": filename, "file_base64": base64.b64encode(data).decode()})


def test_a_statement_naming_its_account_is_reconciled_from_the_vault(client):
    acct = account(client, "1000")
    csv_text = statement_csv(client, acct["id"], OPEN)
    d = vault_upload(client, "mercury-checking-october.csv", csv_text.encode()).json()
    assert d["status"] == "matched" and d["account"]["id"] == acct["id"] and d["months"] == [OPEN]
    assert via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()["source"] == "statement"
    assert [doc["id"] for doc in via_graphql(client, "get", "/api/vault").json()] == [d["id"]]


def test_a_statement_that_doesnt_say_which_account_asks(client):
    acct = account(client, "1000")
    csv_text = statement_csv(client, acct["id"], OPEN)
    d = vault_upload(client, "october.csv", csv_text.encode()).json()
    assert d["status"] == "needs_account" and d["account"] is None
    assert via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()["status"] == "not_started"
    done = via_graphql(client, "post", f"/api/vault/{d['id']}/account", json={"account_id": acct["id"]}).json()
    assert done["status"] == "matched" and done["months"] == [OPEN]
    assert via_graphql(client, "get", f"/api/reconciliations/{acct['id']}/{OPEN}").json()["status"] == "draft"


def test_a_name_shared_by_two_accounts_isnt_enough(client):
    acct = account(client, "1000")
    # "Mercury" fits both Mercury accounts, and another bank's checking fits neither.
    csv_text = statement_csv(client, acct["id"], OPEN)
    assert vault_upload(client, "mercury-october.csv", csv_text.encode()).json()["status"] == "needs_account"
    assert vault_upload(client, "chase-checking-october.csv", csv_text.encode()).json()["status"] == "needs_account"


def test_a_pdf_is_matched_from_its_contents(client):
    acct = account(client, "1000")
    encoded = pdf_statement([
        [(40, "Mercury Checking")],
        [(40, "Closing Balance"), (200, "$1,250.00")],
        [(40, "Oct 5"), (120, "COFFEE SHOP"), (300, "-$50.00"), (460, "$1,250.00")],
    ])
    d = vault_upload(client, "statement.pdf", base64.b64decode(encoded)).json()
    assert d["status"] == "matched" and d["account"]["id"] == acct["id"]


def test_payments_to_other_accounts_dont_confuse_the_match(client):
    acct = account(client, "1000")
    encoded = pdf_statement([
        [(40, "Mercury Checking")],
        [(40, "Closing Balance"), (200, "$1,250.00")],
        [(40, "Oct 5"), (120, "BREX CARD PAYMENT"), (300, "-$50.00"), (460, "$1,250.00")],
        [(40, "Oct 6"), (120, "MERCURY TREASURY TRANSFER"), (300, "+$50.00"), (460, "$1,300.00")],
    ])
    d = vault_upload(client, "statement.pdf", base64.b64decode(encoded)).json()
    assert d["account"]["id"] == acct["id"]


def test_a_refused_statement_stays_in_the_vault_saying_why(client):
    acct = account(client, "1000")
    csv_text = statement_csv(client, acct["id"], LOCKED)
    d = vault_upload(client, "mercury-checking-september.csv", csv_text.encode()).json()
    assert d["status"] == "refused" and "locked" in d["note"]


def test_other_documents_are_just_stored_and_download_safely(client):
    d = vault_upload(client, 'contract "final".txt', b"Master agreement").json()
    assert d["status"] == "stored" and d["kind"] == "document"
    res = via_graphql(client, "get", f"/api/vault/{d['id']}/file")
    assert res.content == b"Master agreement"
    assert res.headers["content-type"] == "application/octet-stream"
    assert res.headers["content-disposition"] == 'attachment; filename="contract _final_.txt"'
    assert res.headers["x-content-type-options"] == "nosniff"
    assert via_graphql(client, "delete", f"/api/vault/{d['id']}").status_code == 200
    assert via_graphql(client, "get", "/api/vault").json() == []
    assert via_graphql(client, "get", f"/api/vault/{d['id']}/file").status_code == 404


@pytest.mark.parametrize("name, data, message", [
    ("virus.exe", b"MZ", "Invalid Document"),
    ("empty.txt", b"", "empty"),
    ("huge.txt", b"x" * 10_000_001, "over 10 MB"),
])
def test_the_vault_refuses_what_it_shouldnt_hold(client, name, data, message):
    res = vault_upload(client, name, data)
    assert res.status_code == 409 and message in res.json()["detail"]


def test_a_corrupt_pdf_stays_in_the_vault_as_refused(client):
    d = vault_upload(client, "statement.pdf", b"not a pdf").json()
    assert d["status"] == "refused" and "readable PDF" in d["note"]


def test_the_vault_needs_a_login(anonymous):
    assert via_graphql(anonymous, "get", "/api/vault").status_code == 401
    assert via_graphql(anonymous, "get", "/api/vault/1/file").status_code == 401
    assert via_graphql(anonymous, "post", "/api/vault", json={"filename": "a.txt", "file_base64": "YQ=="}).status_code == 401
