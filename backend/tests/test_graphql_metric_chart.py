"""Each dashboard figure, taken apart into its terms: the terms must add up to what the dashboard shows."""
from .gqlhelp import gql

CHART = (
    "query($metric: String!, $start: Date!, $end: Date!) { metric_chart(metric: $metric, start: $start, end: $end) { "
    "metric title basis unit value components { key label sign total count group_label range_label "
    "lines { entry_id line_id manual transaction_amount matched_count feed_account_ids other_account_ids transaction_id date party party_color memo account_id account_name department_id location_id created_by editable amount } } } }"
)
OCT = {"start": "2026-10-01", "end": "2026-10-31"}


def chart(client, metric, **period):
    result = gql(client, CHART, {"metric": metric, **(period or OCT)})
    assert not result.errors, result.message
    return result.data["metric_chart"]


def october(client):
    series = gql(client, "{ dashboard { series { key revenue expenses burn cash receivables } } }").data["dashboard"]["series"]
    i = next(n for n, m in enumerate(series) if m["key"].startswith("2026-10"))
    return series, i


def test_total_cash_is_bank_accounts_plus_undeposited_funds(client):
    series, i = october(client)
    c = chart(client, "TotalCash")
    assert (c["title"], c["unit"], c["basis"]) == ("Total Cash", "money", "")
    banked, waiting = c["components"]
    assert (banked["label"], banked["sign"], waiting["label"], waiting["sign"]) == ("Bank Accounts", "", "Undeposited Funds", "+")
    assert c["value"] == series[i]["cash"] == round(banked["total"] + waiting["total"], 2)
    assert waiting["total"] == 0 and waiting["lines"] == []
    assert banked["lines"] and all(l["date"].startswith("2026-10") for l in banked["lines"])
    assert banked["count"] == len(banked["lines"])
    assert [l["date"] for l in banked["lines"]] == sorted((l["date"] for l in banked["lines"]), reverse=True)
    # A bank line is the other side of a transaction, so its category can't be changed from here.
    assert not any(l["editable"] for l in banked["lines"])


def test_gross_income_is_income_less_what_is_still_owed(client):
    series, i = october(client)
    c = chart(client, "GrossIncome")
    income, owed = c["components"]
    assert c["basis"] == "Cash" and (income["label"], owed["label"], owed["sign"]) == ("Income", "Receivables", "-")
    assert income["total"] == series[i]["revenue"] > 0 and owed["total"] == series[i]["receivables"]
    assert c["value"] == round(income["total"] - owed["total"], 2)
    assert round(sum(l["amount"] for l in income["lines"]), 2) == income["total"]


def test_net_burn_is_spend_less_income_corrected_to_cash(client):
    series, i = october(client)
    c = chart(client, "NetBurn")
    spend, income, adjustment = c["components"]
    assert [(p["label"], p["sign"]) for p in c["components"]] == [("Total Spend", ""), ("Income", "-"), ("Accrual Adjustments", "+")]
    assert c["basis"] == "Cash" and c["value"] == series[i]["burn"] == round(spend["total"] - income["total"] + adjustment["total"], 2)
    assert spend["total"] == series[i]["expenses"] and income["total"] == series[i]["revenue"]
    assert spend["total"] > 0
    # The adjustment is listed line by line: the side of each entry that is neither spending,
    # income nor cash, and those lines come to the whole of it.
    assert adjustment["lines"] and adjustment["count"] == len(adjustment["lines"])
    assert round(sum(l["amount"] for l in adjustment["lines"]), 2) == adjustment["total"]
    # Spending lines carry their bank transaction's category, so Edit mode can change it.
    assert any(l["editable"] and l["transaction_id"] for l in spend["lines"])


def test_cash_flow_is_the_change_in_cash_over_the_period(client):
    series, i = october(client)
    c = chart(client, "CashSummaryChart")
    assert [(p["label"], p["sign"]) for p in c["components"]] == [("Gross Income", ""), ("Financing Activities", "+"), ("Gross Burn", "-"), ("Investing Activities", "-")]
    income, financing, burn, investing = (p["total"] for p in c["components"])
    assert c["value"] == round(income + financing - burn - investing, 2) == round(series[i]["cash"] - series[i - 1]["cash"], 2)
    # As in Kira: Gross Income is the figure on its own page, with its receivables listed as
    # they are there (so they count against the income above them).
    own = chart(client, "GrossIncome")
    assert income == own["value"]
    gross_income, raised, gross_burn, invested = c["components"]
    assert len(gross_income["lines"]) == sum(len(p["lines"]) for p in own["components"])
    assert round(sum(l["amount"] for l in gross_income["lines"]) - 2 * own["components"][1]["total"], 2) == income
    assert round(sum(l["amount"] for l in gross_burn["lines"]), 2) == gross_burn["total"]
    # Lines under Financing and Investing read the other way round from their term.
    for part in (raised, invested):
        assert round(sum(l["amount"] for l in part["lines"]), 2) == -part["total"], part["label"]


def test_gross_burn_lists_spending_with_its_accrual_adjustments(client):
    """Recorded in Kira: an expense booked without cash shows under Gross Burn twice, once as
    spending and once as the adjustment that cancels it, and income booked without cash is in
    Gross Income with its adjustment under Gross Burn."""
    accounts = {a["code"]: a["id"] for a in gql(client, "{ categories { id code } }").data["categories"]}
    entry = 'mutation($m: String!, $l: [JournalLineInput!]!) { create_journal_entry(input: {date: "2026-10-21", kind: "journal", memo: $m, lines: $l}) { id } }'
    before = chart(client, "CashSummaryChart")
    spent = gql(client, entry, {"m": "Kira test accrual", "l": [{"account_id": accounts["6500"], "debit": 20}, {"account_id": accounts["2100"], "credit": 20}]})
    earned = gql(client, entry, {"m": "Kira test income accrual", "l": [{"account_id": accounts["2100"], "debit": 3}, {"account_id": accounts["4900"], "credit": 3}]})
    assert not spent.errors and not earned.errors
    spent_id, earned_id = spent.data["create_journal_entry"]["id"], earned.data["create_journal_entry"]["id"]
    after = chart(client, "CashSummaryChart")
    gross_income, _, gross_burn, _ = after["components"]
    assert sorted(l["amount"] for l in gross_burn["lines"] if l["entry_id"] == spent_id) == [-20, 20]
    assert [l["amount"] for l in gross_income["lines"] if l["entry_id"] == earned_id] == [3]
    assert [l["amount"] for l in gross_burn["lines"] if l["entry_id"] == earned_id] == [3]
    # No cash moved: income and burn both rose by 3, and the change in cash is what it was.
    assert after["value"] == before["value"]
    assert round(gross_income["total"] - before["components"][0]["total"], 2) == 3 == round(gross_burn["total"] - before["components"][2]["total"], 2)
    # A line knows what else its entry is booked to, which is what a category conflict is checked against.
    line = next(l for l in gross_burn["lines"] if l["entry_id"] == spent_id and l["amount"] == 20)
    assert line["other_account_ids"] == [accounts["2100"]] and line["feed_account_ids"] == []
    bank = next(l for l in gross_burn["lines"] if l["transaction_id"] and not l["created_by"])
    assert len(bank["feed_account_ids"]) == 1 and bank["feed_account_ids"][0] in bank["other_account_ids"]


def test_runway_is_cash_over_the_average_burn_of_three_months(client):
    series, i = october(client)
    c = chart(client, "RunwayChart")
    cash, burn = c["components"]
    assert c["unit"] == "months" and (cash["label"], burn["label"], burn["sign"]) == ("Total Cash", "3 month Average Net Burn", "÷")
    # The three whole months before the period: July to September for October.
    average = sum(m["burn"] for m in series[i - 3 : i]) / 3
    assert (burn["group_label"], burn["range_label"]) == ("Net Burn", "July - September 2026")
    assert cash["total"] == series[i]["cash"] and abs(burn["total"] - average) < 0.01
    assert c["value"] == (round(cash["total"] / average, 1) if average > 0 else None)


def test_a_quarter_adds_its_months_together(client):
    series, i = october(client)
    quarter = chart(client, "NetBurn", start="2026-10-01", end="2026-12-31")
    in_quarter = [m for m in series if m["key"][:7] in ("2026-10", "2026-11", "2026-12")]
    assert quarter["value"] == round(sum(m["burn"] for m in in_quarter), 2)


def test_an_empty_period_is_all_zeroes_not_an_error(client):
    c = chart(client, "CashSummaryChart", start="2031-01-01", end="2031-01-31")
    assert c["value"] == 0 and all(p["total"] == 0 and p["lines"] == [] for p in c["components"])
    assert chart(client, "GrossIncome", start="2031-01-01", end="2031-01-31")["value"] == 0


def test_unknown_charts_and_backwards_periods_are_refused(client):
    assert gql(client, CHART, {"metric": "Nope", **OCT}).status == 404
    assert gql(client, CHART, {"metric": "TotalCash", "start": "2026-10-31", "end": "2026-10-01"}).status == 400


def test_a_transaction_entered_by_hand_remembers_who_entered_it(client):
    made = gql(client, 'mutation { create_transaction(input: {raw_description: "KIRA TEST BY HAND", amount: -12, date: "2026-11-02"}) { id created_by } }')
    assert not made.errors, made.message
    assert made.data["create_transaction"]["created_by"] == "Test Admin"
    listed = gql(client, '{ transactions(start: "2026-11-01", end: "2026-11-30", limit: 500) { items { id created_by } } }').data["transactions"]["items"]
    by = {t["id"]: t["created_by"] for t in listed}
    assert by[made.data["create_transaction"]["id"]] == "Test Admin" and sum(1 for v in by.values() if v) == 1


def test_hand_made_entries_are_listed_for_the_ledger(client):
    accounts = {a["code"]: a["id"] for a in gql(client, "{ categories { id code } }").data["categories"]}
    entry = 'mutation($l: [JournalLineInput!]!) { create_journal_entry(input: {date: "2026-11-03", kind: "journal", memo: "Kira test accrual", lines: $l}) { id } }'
    made = gql(client, entry, {"l": [{"account_id": accounts["6500"], "debit": 40}, {"account_id": accounts["2100"], "credit": 40}]})
    assert not made.errors, made.message
    q = "query($s: Date!, $e: Date!) { manual_entries(start: $s, end: $e) { id date memo kind created_by lines { id account_id debit credit } } }"
    november = gql(client, q, {"s": "2026-11-01", "e": "2026-11-30"}).data["manual_entries"]
    mine = next(e for e in november if e["id"] == made.data["create_journal_entry"]["id"])
    assert (mine["kind"], mine["created_by"], mine["memo"]) == ("journal", "Test Admin", "Kira test accrual") and len(mine["lines"]) == 2
    assert all(e["id"] != mine["id"] for e in gql(client, q, {"s": "2026-10-01", "e": "2026-10-31"}).data["manual_entries"])


def test_interest_is_income_not_an_accrual_adjustment(client):
    """Kira counts other income, such as interest, in the Income term of every chart."""
    interest = next(a["id"] for a in gql(client, "{ categories { id code } }").data["categories"] if a["code"] == "4900")
    spend, income, adjustment = chart(client, "NetBurn")["components"]
    assert any(l["account_id"] == interest for l in income["lines"])
    assert not any(l["account_id"] == interest for l in adjustment["lines"])
    assert round(sum(l["amount"] for l in adjustment["lines"]), 2) == adjustment["total"]
    assert any(l["account_id"] == interest for l in chart(client, "GrossIncome")["components"][0]["lines"])


def test_a_line_entered_by_hand_can_be_changed_from_its_chart(client):
    """An accrued expense: its expense line is spending, its other line an accrual adjustment,
    and both can be recategorized, as a journal line can on a chart page in Kira."""
    accounts = {a["code"]: a["id"] for a in gql(client, "{ categories { id code } }").data["categories"]}
    entry = 'mutation($l: [JournalLineInput!]!) { create_journal_entry(input: {date: "2026-10-20", kind: "journal", memo: "Kira test accrual", lines: $l}) { id } }'
    made = gql(client, entry, {"l": [{"account_id": accounts["6500"], "debit": 20}, {"account_id": accounts["2100"], "credit": 20}]})
    assert not made.errors, made.message
    entry_id = made.data["create_journal_entry"]["id"]
    before = chart(client, "NetBurn")
    spend, _, adjustment = before["components"]
    booked = next(l for l in spend["lines"] if l["entry_id"] == entry_id)
    owed = next(l for l in adjustment["lines"] if l["entry_id"] == entry_id)
    assert (booked["amount"], owed["amount"], owed["account_id"]) == (20, -20, accounts["2100"])
    assert booked["manual"] and booked["editable"] and owed["editable"] and booked["transaction_id"] is None
    assert booked["line_id"] != owed["line_id"] and booked["matched_count"] == 0 and booked["transaction_amount"] is None
    # Bank transactions say what a match needs to know.
    bank = next(l for l in spend["lines"] if l["transaction_id"])
    assert not bank["manual"] and bank["transaction_amount"] > 0

    moved = gql(client, "mutation($id: Int!, $a: Int!) { update_journal_line(id: $id, input: {account_id: $a}) { ok } }", {"id": booked["line_id"], "a": accounts["4900"]})
    assert not moved.errors, moved.message
    after = chart(client, "NetBurn")
    assert after["value"] == before["value"]  # no cash moved either way
    assert not any(l["entry_id"] == entry_id for l in after["components"][0]["lines"])
    assert next(l for l in after["components"][1]["lines"] if l["entry_id"] == entry_id)["amount"] == -20


def test_net_burn_leaves_out_what_was_invested_and_what_was_raised(client):
    """Recorded in Kira: a loan paid in and equipment paid for moved cash but not Net Burn.
    On Cash Flow they are Financing and Investing, each line the other way round from its term."""
    accounts = {a["code"]: a["id"] for a in gql(client, "{ categories { id code } }").data["categories"]}
    burn_before, flow_before = chart(client, "NetBurn"), chart(client, "CashSummaryChart")

    def paid(description, amount, code):
        made = gql(client, 'mutation($d: String!, $a: Float!) { create_transaction(input: {raw_description: $d, amount: $a, date: "2026-10-22"}) { id } }', {"d": description, "a": amount})
        assert not made.errors, made.message
        filed = gql(
            client,
            "mutation($id: Int!, $c: Int!) { update_transaction(id: $id, input: {category_account_id: $c, confirm: false}) { transaction { id } } }",
            {"id": made.data["create_transaction"]["id"], "c": accounts[code]},
        )
        assert not filed.errors, filed.message
        return made.data["create_transaction"]["id"]

    loan, equipment = paid("KIRA TEST LOAN", 9, "2500"), paid("KIRA TEST EQUIPMENT", -6, "1500")
    burn, flow = chart(client, "NetBurn"), chart(client, "CashSummaryChart")
    assert burn["value"] == burn_before["value"]
    assert not any(l["transaction_id"] in (loan, equipment) for p in burn["components"] for l in p["lines"])
    _, raised, gross_burn, invested = flow["components"]
    assert round(flow["value"] - flow_before["value"], 2) == 3
    assert round(raised["total"] - flow_before["components"][1]["total"], 2) == 9
    assert round(invested["total"] - flow_before["components"][3]["total"], 2) == 6
    assert gross_burn["total"] == flow_before["components"][2]["total"]
    assert [l["amount"] for l in raised["lines"] if l["transaction_id"] == loan] == [-9]
    assert [l["amount"] for l in invested["lines"] if l["transaction_id"] == equipment] == [-6]
    # The dashboard's burn is the same figure.
    series, i = october(client)
    assert series[i]["burn"] == burn["value"]
