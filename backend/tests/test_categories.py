"""The category manager: sub-categories, editing, and switching categories off."""
from .gqlhelp import books, cats
from .test_transactions import a_transaction


def by_name(c, name):
    return next(a for a in cats.accounts(c).json() if a["name"] == name)


def test_categories_list_with_their_place_and_status(client):
    accts = cats.accounts(client).json()
    assert accts and all(a["active"] and a["parent_id"] is None for a in accts)
    assert {"icon", "line_count", "feed_count"} <= set(accts[0])
    assert by_name(client, "Mercury Checking")["feed_count"] > 0
    assert by_name(client, "Software & SaaS")["feed_count"] == 0


def test_a_sub_category_takes_its_parents_type_and_the_next_number(client):
    parent = by_name(client, "Software & SaaS")
    res = cats.create(client, json={"name": "Design Tools", "parent_id": parent["id"], "icon": "Monitor01"})
    assert res.status_code == 200, res.text
    child = res.json()
    assert (child["type"], child["subtype"], child["parent_id"]) == ("expense", "opex", parent["id"])
    assert child["code"] == "6201" and child["icon"] == "Monitor01" and child["active"]


def test_a_top_level_category_needs_a_known_type_and_subtype(client):
    assert cats.create(client, json={"name": "Odd"}).status_code == 400
    assert cats.create(client, json={"name": "Odd", "type": "expense", "subtype": "bank"}).status_code == 400
    res = cats.create(client, json={"name": "Legal Settlements", "type": "expense", "subtype": "other"})
    assert res.status_code == 200, res.text
    assert res.json()["code"] == "7001"


def test_other_expenses_show_in_the_pnl_once_there_is_one(client):
    def titles():
        pnl = books.pnl(client, "start=2026-10-01&end=2026-10-31").json()
        return [b.get("title") for b in pnl["blocks"]]

    assert "Other Expenses" not in titles()
    cats.create(client, json={"name": "Legal Settlements", "type": "expense", "subtype": "other"})
    assert "Other Expenses" in titles()


def test_names_and_numbers_must_be_unique(client):
    a = by_name(client, "Travel")
    assert cats.create(client, json={"name": "travel", "type": "expense", "subtype": "opex"}).status_code == 400
    assert cats.update(client, a['id'], json={"code": "6410"}).status_code == 400
    assert cats.update(client, a['id'], json={"name": "  "}).status_code == 400


def test_a_category_can_be_edited(client):
    a = by_name(client, "Travel")
    res = cats.update(client, a['id'], json={
        "name": "Travel & Lodging", "code": "6401", "description": "Trips", "icon": "Plane",
    })
    assert res.status_code == 200, res.text
    assert {k: res.json()[k] for k in ("name", "code", "description", "icon")} == {
        "name": "Travel & Lodging", "code": "6401", "description": "Trips", "icon": "Plane",
    }


def test_parents_must_match_and_never_loop(client):
    software = by_name(client, "Software & SaaS")
    travel = by_name(client, "Travel")
    checking = by_name(client, "Mercury Checking")
    assert cats.update(client, travel['id'], json={"parent_id": checking["id"]}).status_code == 400
    assert cats.update(client, travel['id'], json={"parent_id": travel["id"]}).status_code == 400
    assert cats.update(client, travel['id'], json={"parent_id": software["id"]}).status_code == 200
    assert cats.update(client, software['id'], json={"parent_id": travel["id"]}).status_code == 400
    assert cats.update(client, travel['id'], json={"parent_id": None}).json()["parent_id"] is None


def test_deactivating_keeps_the_books_safe(client):
    checking = by_name(client, "Mercury Checking")
    assert cats.update(client, checking['id'], json={"active": False}).status_code == 400

    software = by_name(client, "Software & SaaS")
    child = cats.create(client, json={"name": "Design Tools", "parent_id": software["id"]}).json()
    # Switching off a parent switches off what's under it too.
    assert cats.update(client, software['id'], json={"active": False}).json()["active"] is False
    assert by_name(client, "Design Tools")["active"] is False
    # A child can't come back while its parent is off, and nothing can be added under it.
    assert cats.update(client, child['id'], json={"active": True}).status_code == 400
    assert cats.create(client, json={"name": "More Tools", "parent_id": software["id"]}).status_code == 400

    t = a_transaction(client)
    res = books.update_transaction(client, t['id'], json={"category_account_id": software["id"]})
    assert res.status_code == 400 and "deactivated" in res.json()["detail"]

    assert cats.update(client, software['id'], json={"active": True}).json()["active"] is True
    assert books.update_transaction(client, t['id'], json={"category_account_id": software["id"]}).status_code == 200
    # Switching the parent back on leaves its children as they were.
    assert by_name(client, "Design Tools")["active"] is False


def test_a_branch_holding_an_essential_category_stays_on(client):
    checking = by_name(client, "Mercury Checking")
    savings = cats.create(client, json={"name": "Petty Cash", "type": "asset", "subtype": "current"}).json()
    assert cats.update(client, checking['id'], json={"parent_id": savings["id"]}).status_code == 200
    res = cats.update(client, savings['id'], json={"active": False})
    assert res.status_code == 400 and "Mercury Checking" in res.json()["detail"]
    assert by_name(client, "Petty Cash")["active"] is True


def test_suggested_categories_can_be_switched_on(client):
    names = [s["name"] for s in cats.suggestions(client).json()]
    assert "Deferred Revenue" in names and "Prepaid Expenses" not in names
    res = cats.activate(client, "deferred_revenue")
    assert res.status_code == 200, res.text
    a = res.json()
    assert (a["name"], a["code"], a["type"], a["subtype"], a["active"]) == ("Deferred Revenue", "2300", "liability", "current", True)
    assert "Deferred Revenue" not in [s["name"] for s in cats.suggestions(client).json()]
    assert cats.activate(client, "deferred_revenue").status_code == 404


def test_a_suggestion_whose_number_is_taken_gets_the_next_free_one(client):
    cats.create(client, json={"name": "Lab Kit", "code": "1300", "type": "asset", "subtype": "current"})
    a = cats.activate(client, "inventory").json()
    assert a["name"] == "Inventory" and a["code"] != "1300"


def test_monthly_activity_covers_each_category_with_lines(client):
    res = cats.monthly(client, 12).json()
    assert len(res["keys"]) == 12 and res["keys"][-1] == "2026-11"
    travel = by_name(client, "Travel")
    assert len(res["values"][str(travel["id"])]) == 12
    assert any(v > 0 for v in res["values"][str(travel["id"])])


def test_the_top_level_groups_have_numbers_that_can_be_edited(client):
    groups = {g["key"]: g for g in cats.groups(client).json()}
    assert list(groups) == ["asset", "liability", "equity", "revenue", "cogs", "opex", "other_income", "other_expense"]
    assert groups["asset"]["code"] == "10000" and groups["opex"]["name"] == "Operating Expenses"

    res = cats.update_group(client, "opex", json={"code": "60001", "icon": "Briefcase01", "description": "Day to day"})
    assert res.status_code == 200, res.text
    assert {k: res.json()[k] for k in ("code", "icon", "description")} == {"code": "60001", "icon": "Briefcase01", "description": "Day to day"}
    assert cats.groups(client).json()[5]["code"] == "60001"

    # Numbers stay unique across groups and categories.
    assert cats.update_group(client, "cogs", json={"code": "60001"}).status_code == 400
    travel = by_name(client, "Travel")
    assert cats.update_group(client, "cogs", json={"code": travel["code"]}).status_code == 400
    assert cats.update(client, travel['id'], json={"code": "10000"}).status_code == 400
    assert cats.update_group(client, "nope", json={"code": "1"}).status_code == 404


def test_a_category_page_lists_its_own_lines_and_those_under_it(client):
    software = by_name(client, "Software & SaaS")
    child = cats.create(client, json={"name": "Design Tools", "parent_id": software["id"]}).json()
    t = a_transaction(client)
    assert books.update_transaction(client, t['id'], json={"category_account_id": child["id"]}).status_code == 200

    mine = cats.activity(client, f"account_id={software['id']}").json()
    assert any(l["account_id"] == child["id"] and l["transaction_id"] == t["id"] for l in mine["lines"])
    dates = [l["date"] for l in mine["lines"]]
    assert dates == sorted(dates, reverse=True)

    opex = cats.activity(client, "group=opex&start=2026-10-01&end=2026-12-31").json()
    assert opex["lines"] and all("2026-10-01" <= l["date"] <= "2026-12-31" for l in opex["lines"])
    assert round(sum(l["amount"] for l in opex["lines"]), 2) == opex["total"]
    assert cats.activity(client, "group=nope").status_code == 404
    assert cats.activity(client).status_code == 400


def test_comments_can_be_left_on_a_category_or_a_group(client):
    travel = by_name(client, "Travel")
    for key in (str(travel["id"]), "opex"):
        assert cats.comments(client, f"{key}").json() == []
        res = cats.add_comment(client, f"{key}", json={"text": "  Check the hotel costs  "})
        assert res.status_code == 200, res.text
        got = cats.comments(client, f"{key}").json()
        assert [c["text"] for c in got] == ["Check the hotel costs"] and got[0]["by"]
    assert cats.add_comment(client, "opex", json={"text": " "}).status_code == 400
    assert cats.comments(client, "99999").status_code == 404
    assert cats.comments(client, "nope").status_code == 404


def test_a_hand_made_transaction_keeps_its_details_and_can_be_changed_or_removed(client):
    software = by_name(client, "Software & SaaS")
    checking = by_name(client, "Mercury Checking")
    travel = by_name(client, "Travel")
    res = books.create_journal(client, json={
        "date": "2026-11-05", "memo": "Team tools", "reference": "INV-7", "kind": "pay_out",
        "lines": [
            {"account_id": software["id"], "debit": 40, "description": "Design seats", "party_name": "Figma"},
            {"account_id": checking["id"], "credit": 40},
        ],
    })
    assert res.status_code == 200, res.text
    lines = cats.activity(client, f"account_id={software['id']}&start=2026-11-05&end=2026-11-05").json()["lines"]
    line = next(l for l in lines if l["entry_id"] == res.json()["id"])
    assert (line["description"], line["reference"], line["kind"], line["party"], line["amount"]) == ("Design seats", "INV-7", "pay_out", "Figma", 40)
    assert line["created_by"]

    assert books.update_journal_line(client, line['line_id'], json={"account_id": travel["id"], "party_name": "Notion"}).status_code == 200
    moved = cats.activity(client, f"account_id={travel['id']}&start=2026-11-05&end=2026-11-05").json()["lines"]
    assert any(l["line_id"] == line["line_id"] and l["party"] == "Notion" for l in moved)

    assert books.delete_journal(client, res.json()['id']).status_code == 200
    gone = cats.activity(client, f"account_id={travel['id']}&start=2026-11-05&end=2026-11-05").json()["lines"]
    assert not any(l["line_id"] == line["line_id"] for l in gone)


def test_hand_made_transactions_must_balance_and_use_active_categories(client):
    software = by_name(client, "Software & SaaS")
    checking = by_name(client, "Mercury Checking")
    unbalanced = {"lines": [{"account_id": software["id"], "debit": 10}, {"account_id": checking["id"], "credit": 9}]}
    assert "add up" in books.create_journal(client, json=unbalanced).json()["detail"]
    assert books.create_journal(client, json={"kind": "nope", "lines": unbalanced["lines"]}).status_code == 400
    cats.update(client, software['id'], json={"active": False})
    ok_amounts = {"lines": [{"account_id": software["id"], "debit": 10}, {"account_id": checking["id"], "credit": 10}]}
    assert "deactivated" in books.create_journal(client, json=ok_amounts).json()["detail"]


def test_only_hand_made_entries_can_be_edited_this_way(client):
    travel = by_name(client, "Travel")
    line = cats.activity(client, f"account_id={travel['id']}").json()["lines"][0]
    assert line["source"] != "manual"
    assert books.update_journal_line(client, line['line_id'], json={"party_name": "X"}).status_code == 400
    assert books.delete_journal(client, line['entry_id']).status_code == 400


def _hand_made(client, amount=40):
    software = by_name(client, "Software & SaaS")
    checking = by_name(client, "Mercury Checking")
    res = books.create_journal(client, json={
        "date": "2026-11-05", "memo": "Team tools", "kind": "pay_out",
        "lines": [
            {"account_id": software["id"], "debit": amount, "description": "Seats", "party_name": "Figma"},
            {"account_id": checking["id"], "credit": amount},
        ],
    })
    assert res.status_code == 200, res.text
    return res.json()["id"], software, checking


def test_a_hand_made_transaction_opens_and_saves_as_a_whole(client):
    entry_id, software, checking = _hand_made(client)
    got = books.journal_entry(client, entry_id).json()
    assert (got["memo"], got["kind"], got["locked"]) == ("Team tools", "pay_out", False)
    assert [(l["account_id"], l["debit"], l["credit"], l["party"]) for l in got["lines"]] == [
        (software["id"], 40, 0, "Figma"), (checking["id"], 0, 40, None)]

    travel = by_name(client, "Travel")
    res = books.replace_journal(client, entry_id, json={
        "date": "2026-11-06", "memo": "Trip", "reference": "R-1", "kind": "journal",
        "lines": [{"account_id": travel["id"], "debit": 55, "description": "Hotel"}, {"account_id": checking["id"], "credit": 55}],
    })
    assert res.status_code == 200, res.text
    saved = res.json()
    assert (saved["date"], saved["memo"], saved["reference"], saved["kind"]) == ("2026-11-06", "Trip", "R-1", "journal")
    assert [(l["account_id"], l["debit"]) for l in saved["lines"]] == [(travel["id"], 55), (checking["id"], 0)]
    bad = {"memo": "", "kind": "journal", "lines": [{"account_id": travel["id"], "debit": 5}, {"account_id": checking["id"], "credit": 4}]}
    assert books.replace_journal(client, entry_id, json=bad).status_code == 400


def test_a_hand_made_transaction_can_be_copied_reversed_and_discussed(client):
    entry_id, software, checking = _hand_made(client, 30)
    copy = books.journal_entry(client, books.duplicate_journal(client, entry_id).json()['id']).json()
    assert copy["memo"] == "Team tools" and copy["lines"][0]["debit"] == 30
    rev = books.journal_entry(client, books.reverse_journal(client, entry_id).json()['id']).json()
    assert rev["memo"].startswith("Reversal of") and rev["lines"][0]["credit"] == 30 and rev["lines"][1]["debit"] == 30

    assert books.journal_comments(client, entry_id).json() == []
    assert books.add_journal_comment(client, entry_id, json={"text": "Checked"}).status_code == 200
    assert [c["text"] for c in books.journal_comments(client, entry_id).json()] == ["Checked"]


def test_each_line_knows_the_other_side_of_its_transaction(client):
    entry_id, software, checking = _hand_made(client)
    lines = cats.activity(client, f"account_id={software['id']}&start=2026-11-05&end=2026-11-05").json()["lines"]
    mine = next(l for l in lines if l["entry_id"] == entry_id)
    assert mine["counter_account_id"] == checking["id"] and mine["counter_line_id"]
    travel = by_name(client, "Travel")
    bank_line = cats.activity(client, f"account_id={travel['id']}").json()["lines"][0]
    assert bank_line["transaction_id"] and bank_line["counter_account_id"] and bank_line["counter_line_id"] is None


def test_detailed_subtypes_set_the_kind_of_category(client):
    catalog = cats.subtypes(client).json()
    opex = [d["label"] for d in catalog if d["group"] == "opex"]
    assert "Travel & Entertainment" in opex and "Payroll Expenses" in opex
    assert len([d for d in catalog if d["group"] == "asset"]) == 14
    res = cats.create(client, json={"name": "Kira Test Team Offsite", "detail": "travel_entertainment"})
    assert res.status_code == 200, res.text
    made = res.json()
    assert (made["type"], made["subtype"], made["detail"]) == ("expense", "opex", "travel_entertainment")
    card = cats.create(client, json={"name": "Kira Test Amex", "detail": "credit_cards"}).json()
    assert (card["type"], card["subtype"]) == ("liability", "credit_card")
    child = cats.create(client, json={"name": "Kira Test Flights", "parent_id": made["id"], "detail": "taxes"}).json()
    assert child["detail"] == "travel_entertainment" and child["subtype"] == "opex"
    assert cats.create(client, json={"name": "Kira Test Bad", "detail": "nope"}).status_code == 400


def test_existing_categories_get_a_sensible_detailed_subtype(client):
    accounts = {a["name"]: a for a in cats.accounts(client).json()}
    software = next(a for n, a in accounts.items() if "Software" in n)
    assert software["detail"] == "business_applications_software"
    bank = next(a for a in accounts.values() if a["subtype"] == "bank")
    assert bank["detail"] == "bank_accounts"
