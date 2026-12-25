"""A dashboard figure taken apart: the terms of its formula and the lines behind each term."""
import datetime as dt

import strawberry
from graphql import GraphQLError
from strawberry.types import Info

from .. import aging, dashboard_series, insights, metrics
from .common import db_of


@strawberry.type
class MetricLine:
    entry_id: int
    line_id: int
    manual: bool = strawberry.field(description="True on a line of an entry made by hand; update_journal_line changes it.")
    transaction_amount: float | None = strawberry.field(description="The whole amount of the bank transaction, for matching.")
    matched_count: int = strawberry.field(description="How many other records are matched into the bank transaction.")
    feed_account_ids: list[int] = strawberry.field(description="The sources it came from: a bank/card account's feed (the account's id) or that account's CSV imports (minus its id). Two records sharing one can't be matched.")
    other_account_ids: list[int] = strawberry.field(description="The accounts on the other lines of its entry.")
    transaction_id: int | None = strawberry.field(description="Set when the line came from a bank transaction, which has a page of its own.")
    date: str
    party: str
    party_color: str
    memo: str
    account_id: int
    account_name: str
    department_id: int | None
    location_id: int | None
    created_by: str = strawberry.field(description="Who entered it by hand; empty when it came from a bank feed.")
    editable: bool = strawberry.field(description="True on the line that carries a bank transaction's category, and on every line of an entry made by hand.")
    amount: float


@strawberry.type(description="One term of the formula.")
class MetricComponent:
    key: str
    label: str
    sign: str = strawberry.field(description="How it joins the term before it: empty for the first, then +, - or ÷.")
    total: float
    count: int
    lines: list[MetricLine]
    group_label: str | None = strawberry.field(default=None, description="What its lines are, when that differs from the term's own name.")
    range_label: str | None = strawberry.field(default=None, description="The months its lines cover, when they aren't the period being looked at.")


@strawberry.type
class MetricChart:
    metric: str
    title: str
    basis: str = strawberry.field(description="Cash, Accrual, or empty.")
    unit: str = strawberry.field(description="money, or months for runway.")
    value: float | None = strawberry.field(description="Null when there is nothing to divide by (no burn, so no runway).")
    components: list[MetricComponent]


@strawberry.type
class SeriesAccount:
    name: str
    amount: float


@strawberry.type(description="One period of the dashboard's charts.")
class SeriesPoint:
    key: str = strawberry.field(description="The first day of the period.")
    revenue: float
    expenses: float
    receivables: float
    income: float = strawberry.field(description="Gross Income: revenue less what is still owed for it.")
    burn: float
    gross_burn: float
    gross_profit: float
    net_operating_income: float
    net_other_income: float
    net_income: float
    cash: float = strawberry.field(description="Total Cash at the end of the period.")
    cash_accounts: list[SeriesAccount]
    runway: float | None = strawberry.field(description="Months of cash left at the average burn of the three months before the period's last.")
    cash_in: float = strawberry.field(description="Cash that came in from running the business.")
    financing: float
    investing: float
    net_cash: float


@strawberry.type
class RunwayPoint:
    key: str
    cash: float


@strawberry.type(description="The Runway card: cash, its projection, and when it runs out.")
class DashboardRunway:
    current: list[RunwayPoint]
    future: list[RunwayPoint] = strawberry.field(description="Projected cash, period by period, until it runs out.")
    cash_out_date: str | None = strawberry.field(description="When cash runs out at the current burn; null when there is none left or nothing is burning.")
    previous_cash_out_date: str | None = strawberry.field(description="The same estimate one period earlier.")
    burn: float = strawberry.field(description="The average monthly net burn it is based on.")
    lookback: int = strawberry.field(description="How many months that average covers: 1, 3 or 6.")


@strawberry.type
class HoverPoint:
    key: str
    amount: float


@strawberry.type
class HoverParty:
    id: str
    name: str
    color: str
    amount: float
    count: int


@strawberry.type
class HoverTransaction:
    line_id: int
    transaction_id: int | None
    date: str
    title: str = strawberry.field(description="The vendor or customer, else the transaction's description.")
    party: bool
    party_color: str
    category: str
    amount: float


@strawberry.type(description="What hovering a name in an analysis shows.")
class AnalysisHover:
    kind: str = strawberry.field(description="category or party.")
    id: str = strawberry.field(description="An account id, a group key (opex, revenue) or a party id.")
    name: str
    role: str = strawberry.field(description="Vendor or Customer, for a party.")
    color: str
    icon: str
    account_type: str
    account_subtype: str
    history: list[HoverPoint]
    parties: list[HoverParty]
    transactions: list[HoverTransaction]


@strawberry.type
class DashboardAnalysis:
    sentence: str = strawberry.field(
        description="Kira' template, marked up as Kira marks it: amounts in <span class=\"dollar-value outbound|inbound\">, "
        "percentages in <span class=\"percentage …\">, names as <Category|id|Name>, <Vendor|id|Name> or <Customer|id|Name>."
    )
    in_flight: bool = strawberry.field(description="True for the month that is still going on.")
    hovers: list[AnalysisHover]


@strawberry.type
class AgingBucket:
    name: str
    amount: float


@strawberry.type
class AgingRow:
    id: int
    number: str
    date: str = strawberry.field(description="The invoice (bill) date.")
    due_date: str
    bucket: int = strawberry.field(description="0 Current, 1 1-30 Days, 2 31-60 Days, 3 61-90 Days, 4 Older.")
    amount: float


@strawberry.type
class AgingParty:
    id: int
    name: str
    color: str
    rows: list[AgingRow]
    totals: list[float] = strawberry.field(description="By bucket.")
    total: float


@strawberry.type(description="AR or AP Aging as of a day.")
class Aging:
    kind: str
    as_of: str
    buckets: list[AgingBucket]
    total: float
    shares: list[int] = strawberry.field(description="Each bucket's share of the total, in whole percents.")
    parties: list[AgingParty]


@strawberry.type
class MetricsQuery:
    @strawberry.field(description="AR Aging (kind: ar, open invoices) or AP Aging (kind: ap, open bills) as of a day.")
    def aging(self, info: Info, kind: str, as_of: dt.date) -> Aging:
        try:
            r = aging.aging(db_of(info), kind, as_of)
        except aging.UnknownKind:
            raise GraphQLError("The kind is ar or ap.", extensions={"status": 400}) from None
        return Aging(
            **{k: v for k, v in r.items() if k not in ("buckets", "parties")},
            buckets=[AgingBucket(**b) for b in r["buckets"]],
            parties=[AgingParty(**{**p, "rows": [AgingRow(**row) for row in p["rows"]]}) for p in r["parties"]],
        )

    @strawberry.field(description="Expenses Analysis (kind: expenses) or Revenue Analysis (kind: revenue) for the period containing `end`.")
    def dashboard_analysis(self, info: Info, kind: str, interval: str, end: dt.date) -> DashboardAnalysis:
        try:
            r = insights.analysis(db_of(info), kind, interval, end)
        except dashboard_series.UnknownInterval:
            raise GraphQLError("The interval is month, quarter or year.", extensions={"status": 400}) from None
        except ValueError:
            raise GraphQLError("The kind is expenses or revenue.", extensions={"status": 400}) from None
        return DashboardAnalysis(
            sentence=r["sentence"],
            in_flight=r["in_flight"],
            hovers=[
                AnalysisHover(
                    **{k: v for k, v in h.items() if k not in ("history", "parties", "transactions")},
                    history=[HoverPoint(**x) for x in h["history"]],
                    parties=[HoverParty(**x) for x in h["parties"]],
                    transactions=[HoverTransaction(**x) for x in h["transactions"]],
                )
                for h in r["hovers"]
            ],
        )

    @strawberry.field(description="The Runway card for a period: 12 months, 4 quarters or 6 years of cash, then its projection.")
    def dashboard_runway(self, info: Info, interval: str, end: dt.date, lookback: int = 3, count: int | None = None) -> DashboardRunway:
        try:
            r = dashboard_series.runway(db_of(info), interval, end, lookback, count=count)
        except dashboard_series.UnknownInterval:
            raise GraphQLError("The interval is month, quarter or year.", extensions={"status": 400}) from None
        return DashboardRunway(**{**r, "current": [RunwayPoint(**p) for p in r["current"]], "future": [RunwayPoint(**p) for p in r["future"]]})

    @strawberry.field(description="The dashboard's charts: 12 months, 4 quarters or 6 years ending at the period containing `end`.")
    def dashboard_series(self, info: Info, interval: str, end: dt.date, count: int | None = None) -> list[SeriesPoint]:
        try:
            rows = dashboard_series.series(db_of(info), interval, end, count)
        except dashboard_series.UnknownInterval:
            raise GraphQLError("The interval is month, quarter or year.", extensions={"status": 400}) from None
        return [SeriesPoint(**{**r, "cash_accounts": [SeriesAccount(**a) for a in r["cash_accounts"]]}) for r in rows]

    @strawberry.field(description="TotalCash, GrossIncome, NetBurn, RunwayChart or CashSummaryChart over a period.")
    def metric_chart(self, info: Info, metric: str, start: dt.date, end: dt.date, lookback: int = 3) -> MetricChart:
        if start > end:
            raise GraphQLError("The period ends before it starts.", extensions={"status": 400})
        try:
            data = metrics.chart(db_of(info), metric, start, end, lookback)
        except metrics.UnknownMetric:
            raise GraphQLError("There is no chart by that name.", extensions={"status": 404}) from None
        parts = [MetricComponent(**{**c, "lines": [MetricLine(**line) for line in c["lines"]]}) for c in data["components"]]
        return MetricChart(**{**data, "components": parts})
