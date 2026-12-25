"""The dashboard's layout, as Kira keeps it: named sections of rows, each row one to four
widgets. Anyone can read it; only an admin can change it."""
from .gqlhelp import gql

READ = "{ dashboard_layout { sections { id title rows { id widgets { id type text } } } } }"
SAVE = "mutation($l: DashboardLayoutInput!) { save_dashboard_layout(layout: $l) { sections { id title rows { id widgets { id type text } } } } }"
RESET = "mutation { reset_dashboard_layout { sections { title rows { widgets { type } } } } }"


def layout(client):
    res = gql(client, READ)
    assert not res.errors, res.message
    return res.data["dashboard_layout"]


def types(section):
    return [[w["type"] for w in r["widgets"]] for r in section["rows"]]


def test_a_new_dashboard_shows_what_a_new_kira_dashboard_shows(client):
    (section,) = layout(client)["sections"]
    assert section["title"] == "Overview"
    assert types(section) == [["ExpensesAnalysis", "RevenueAnalysis"], ["TotalCash"], ["GrossIncome", "NetBurn", "RunwayChart"], ["CashSummaryChart", "TopExpenseCategories"]]


def test_a_layout_is_saved_and_read_back(client):
    current = layout(client)
    section = current["sections"][0]
    section["title"] = "  Kira Test Board  "
    section["rows"].append({"id": "r-new", "widgets": [{"id": "w-text", "type": "Text", "text": "Kira test note"}, {"id": "w-vendors", "type": "TopVendors", "text": "ignored"}]})
    section["rows"].append({"id": "r-empty", "widgets": []})
    saved = gql(client, SAVE, {"l": current})
    assert not saved.errors, saved.message
    again = layout(client)["sections"][0]
    assert again["title"] == "Kira Test Board"
    assert again["rows"][-1]["widgets"] == [{"id": "w-text", "type": "Text", "text": "Kira test note"}, {"id": "w-vendors", "type": "TopVendors", "text": ""}]
    # A row left empty is dropped.
    assert all(r["widgets"] for r in again["rows"]) and all(r["id"] != "r-empty" for r in again["rows"])
    assert not gql(client, RESET).errors
    assert types(layout(client)["sections"][0])[0] == ["ExpensesAnalysis", "RevenueAnalysis"]


def test_the_rules_kira_keeps(client):
    def refused(change):
        current = layout(client)
        change(current["sections"][0])
        return gql(client, SAVE, {"l": current})

    w = lambda i, t="TotalCash": {"id": f"x{i}", "type": t, "text": ""}  # noqa: E731
    five = refused(lambda s: s["rows"].append({"id": "r5", "widgets": [w(i) for i in range(5)]}))
    assert five.status == 400 and "at most 4" in five.message
    assert refused(lambda s: s.update(title="")).status == 400
    assert refused(lambda s: s.update(title="x" * 25)).status == 400
    assert refused(lambda s: s["rows"].append({"id": "r6", "widgets": [w(1, "Nope")]})).status == 400
    twice = refused(lambda s: s["rows"].append({"id": "r7", "widgets": [w(1), w(1)]}))
    assert twice.status == 400 and "twice" in twice.message
    # Four is fine.
    assert not refused(lambda s: s["rows"].append({"id": "r8", "widgets": [w(i) for i in range(4)]})).errors
    gql(client, RESET)


def test_only_an_admin_changes_the_layout(client, member):
    current = layout(member)
    assert current["sections"]
    assert gql(member, SAVE, {"l": current}).status == 403
    assert gql(member, RESET).status == 403


def test_the_dashboard_series_has_what_the_metric_widgets_draw(client):
    q = "{ dashboard { series { key revenue expenses net gross_burn gross_profit net_operating_income net_other_income net_income } } }"
    series = gql(client, q).data["dashboard"]["series"]
    assert len(series) == 12
    for m in series:
        assert m["net_income"] == round(m["net_operating_income"] + m["net_other_income"], 2)
        assert m["net_income"] == m["net"]
        assert m["gross_burn"] >= 0
    assert any(m["gross_burn"] > 0 for m in series) and any(m["gross_profit"] for m in series)
