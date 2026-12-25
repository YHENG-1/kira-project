"""The dashboard's charts, period by period, as Kira draws them."""
from .gqlhelp import gql

Q = (
    "query($i: String!, $e: Date!) { dashboard_series(interval: $i, end: $e) { key revenue receivables income burn gross_burn "
    "net_income cash cash_accounts { name amount } runway cash_in financing investing net_cash } }"
)


def points(client, interval, end):
    res = gql(client, Q, {"i": interval, "e": end})
    assert not res.errors, res.message
    return res.data["dashboard_series"]


def test_how_many_periods_each_view_draws(client):
    months = points(client, "month", "2026-10-15")
    assert [m["key"] for m in months][0] == "2025-11-01" and months[-1]["key"] == "2026-10-01" and len(months) == 12
    quarters = points(client, "quarter", "2026-10-15")
    assert len(quarters) == 4 and quarters[0]["key"] == "2026-01-01" and quarters[-1]["key"] == "2026-10-01"
    years = points(client, "year", "2026-10-15")
    assert len(years) == 6 and years[0]["key"] == "2021-01-01" and years[-1]["key"] == "2026-01-01"
    all_time_years = gql(
        client,
        "query($i: String!, $e: Date!, $c: Int) { dashboard_series(interval: $i, end: $e, count: $c) { key } }",
        {"i": "year", "e": "2026-10-15", "c": 10},
    ).data["dashboard_series"]
    assert len(all_time_years) == 10 and all_time_years[0]["key"] == "2017-01-01" and all_time_years[-1]["key"] == "2026-01-01"
    assert gql(client, Q, {"i": "week", "e": "2026-10-15"}).status == 400


def test_the_figures_agree_with_the_dashboard(client):
    series = gql(client, "{ dashboard { series { key revenue burn cash receivables } } }").data["dashboard"]["series"]
    month = {m["key"]: m for m in points(client, "month", "2026-11-05")}
    for m in series:
        p = month[m["key"]]
        assert (p["revenue"], p["burn"], p["cash"], p["receivables"]) == (m["revenue"], m["burn"], m["cash"], m["receivables"])
        assert round(sum(a["amount"] for a in p["cash_accounts"]), 2) == p["cash"]
        assert p["income"] == round(p["revenue"] - p["receivables"], 2)
    # A quarter is its three months added up, and its cash is the last month's.
    oct_q = points(client, "quarter", "2026-10-15")[-1]
    q_months = [month["2026-10-01"], month["2026-11-01"]]
    assert oct_q["burn"] == round(sum(m["burn"] for m in q_months), 2) and oct_q["cash"] == month["2026-11-01"]["cash"]


def test_cash_flow_parts_add_up_to_the_change_in_cash(client):
    months = points(client, "month", "2026-11-05")
    for before, now in zip(months, months[1:]):
        assert round(now["cash"] - before["cash"], 2) == now["net_cash"]
        assert now["net_cash"] == round(now["cash_in"] - now["gross_burn"] + now["financing"] + now["investing"], 2)


R = "query($i: String!, $e: Date!, $l: Int!) { dashboard_runway(interval: $i, end: $e, lookback: $l) { current { key cash } future { key cash } cash_out_date previous_cash_out_date burn lookback } }"


def runway(client, interval="quarter", end="2026-11-05", lookback=3):
    res = gql(client, R, {"i": interval, "e": end, "l": lookback})
    assert not res.errors, res.message
    return res.data["dashboard_runway"]


def test_runway_is_cash_projected_until_it_runs_out(client):
    r = runway(client)
    cash = points(client, "quarter", "2026-11-05")
    assert [p["cash"] for p in r["current"]] == [p["cash"] for p in cash]
    assert r["lookback"] == 3 and r["burn"] > 0 and r["cash_out_date"]
    # The projection steps down a quarter at a time and stops once the money is gone.
    future = [p["cash"] for p in r["future"]]
    assert future == sorted(future, reverse=True) and future[-1] <= 0 < future[0] and all(v > 0 for v in future[:-1])
    assert r["future"][0]["key"] == "2027-01-01"
    # Another lookback gives another burn.
    assert runway(client, lookback=6)["burn"] != r["burn"] or runway(client, lookback=1)["burn"] != r["burn"]
    assert runway(client, lookback=5)["lookback"] == 3


def test_runway_is_the_same_in_every_view_of_today(client):
    month = runway(client, "month", "2026-11-05")
    quarter = runway(client, "quarter", "2026-11-05")
    year = runway(client, "year", "2026-11-05")
    assert month["cash_out_date"] == quarter["cash_out_date"] == year["cash_out_date"]
