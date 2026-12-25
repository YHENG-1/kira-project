"""Search as you type: the categories, parties and transactions a few typed letters match.

The Ask Kira box runs `searchTerms` on every pause in typing, then asks
`dimensionalTransactionSummary` for the last twelve months of each category or party it is
about to show. What is typed is matched as one phrase at the start of a word ("ki" finds
"Kira Test Software", "show me my..." finds nothing), which is why a whole question quietly
returns no hits. Names here are camelCase, like the assistant's, because the two are used
together.
"""
import calendar
import re
import time
from datetime import date, datetime, timezone

import strawberry
from sqlalchemy import or_, select
from strawberry.scalars import JSON
from strawberry.types import Info

from .. import graphql_schema, periods
from ..ledger import natural_sign
from ..models import Account, Party, Transaction
from ..reports import _lines, add_months, month_end
from .common import db_of

KINDS = ("Category", "Party", "Transaction")


@strawberry.type
class HitHighlight:
    field: str = strawberry.field(description="Which field matched: name, description, party.name or category.name.")
    term: str = strawberry.field(description="The whole word (or words) the typed letters begin.")
    start: int
    end: int


@strawberry.type
class ObjectIdentifier:
    id: str
    kind: str
    legal_entity_id: str = strawberry.field(name="legalEntityId", default="kira-default")


@strawberry.type
class SearchHit:
    score: float
    highlights: list[HitHighlight]
    object_id: ObjectIdentifier = strawberry.field(name="objectId")


@strawberry.type
class ObjectKindFacet:
    kind: str
    count: int


@strawberry.type
class SearchResult:
    total: int
    results: list[SearchHit]
    entities: JSON = strawberry.field(description="The matched categories, parties and transactions themselves.")
    took_secs: float = strawberry.field(name="tookSecs")
    kind_counts: list[ObjectKindFacet] = strawberry.field(name="kindCounts")


@strawberry.input
class SearchEntitiesSort:
    field: str = strawberry.field(description="Score or Date.")
    ascending: bool = False


def _find(term: str, text: str | None) -> tuple[int, int, str] | None:
    """Where `term` starts a word in `text`: the span of the whole word (or words) it begins."""
    if not text:
        return None
    m = re.search(r"(?<![A-Za-z0-9])" + re.escape(term) + r"[A-Za-z0-9]*", text, re.IGNORECASE)
    return (m.start(), m.end(), m.group(0).lower()) if m else None


def _score(base: float, at: int, length: int) -> float:
    """A match at the very start of a short name ranks first."""
    return round(base + (1.0 if at == 0 else 0.0) + 1.0 / (1 + length), 4)


def search(db, text: str, kinds: list[str], sort: list[tuple[str, bool]], limit: int) -> dict:
    started = time.perf_counter()
    term = " ".join(text.split()).lower()
    hits: list[dict] = []
    accounts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}

    # One letter matches too much to be useful, so searching starts at two.
    if len(term) >= 2:
        if "Category" in kinds:
            for a in accounts.values():
                at = _find(term, a.name)
                if at:
                    hits.append({"kind": "Category", "id": a.id, "score": _score(2.0, at[0], len(a.name)), "date": date.min, "highlights": [("name", *at)]})
        if "Party" in kinds:
            for p in parties.values():
                at = _find(term, p.name)
                if at:
                    hits.append({"kind": "Party", "id": p.id, "score": _score(2.0, at[0], len(p.name)), "date": date.min, "highlights": [("name", *at)]})
        if "Transaction" in kinds:
            like = f"%{term}%"
            named = [i for i, a in accounts.items() if _find(term, a.name)]
            known = [i for i, p in parties.items() if _find(term, p.name)]
            rows = db.scalars(
                select(Transaction).where(
                    or_(
                        Transaction.description.ilike(like),
                        Transaction.raw_description.ilike(like),
                        Transaction.category_account_id.in_(named),
                        Transaction.party_id.in_(known),
                    )
                )
            )
            for t in rows:
                found, score = [], 0.0
                at = _find(term, t.description or t.raw_description)
                if at:
                    found.append(("description", *at))
                    score += 2.0 + (1.0 if at[0] == 0 else 0.0)
                party = parties.get(t.party_id)
                at = _find(term, party.name) if party else None
                if at:
                    found.append(("party.name", *at))
                    score += 1.0
                category = accounts.get(t.category_account_id)
                at = _find(term, category.name) if category else None
                if at:
                    found.append(("category.name", *at))
                    score += 0.6
                if found:
                    hits.append({"kind": "Transaction", "id": t.id, "score": round(score, 4), "date": t.date, "highlights": found})

    # Sort by the last key first, so the first one given wins.
    for field, ascending in reversed(sort or [("Score", False)]):
        key = (lambda h: h["date"]) if field == "Date" else (lambda h: h["score"])
        hits.sort(key=key, reverse=not ascending)

    counts: dict[str, int] = {}
    for h in hits:
        counts[h["kind"]] = counts.get(h["kind"], 0) + 1
    shown = hits[:limit]

    wanted = {kind: {h["id"] for h in shown if h["kind"] == kind} for kind in KINDS}
    transactions = [t for t in db.scalars(select(Transaction).where(Transaction.id.in_(wanted["Transaction"])))] if wanted["Transaction"] else []
    found_entities = {
        "__typename": "ObjectEntities",
        "categories": [graphql_schema.serialize_kira_category(accounts[i], accounts) for i in wanted["Category"]],
        "parties": [graphql_schema.serialize_kira_party(parties[i]) for i in wanted["Party"]],
        "transactions": [graphql_schema.serialize_kira_transaction(t, accounts, parties) for t in transactions],
    }
    return {"total": len(hits), "hits": shown, "entities": found_entities, "counts": counts, "took": time.perf_counter() - started}


# ---------------------------------------------------------------- a category or party over time
@strawberry.input(description="Which activity to add up: one category's, or one party's.")
class SummaryFilterInput:
    category_id: str | None = strawberry.field(name="categoryId", default=None)
    party_id: str | None = strawberry.field(name="partyId", default=None)
    product_area: str | None = strawberry.field(name="productArea", default=None)
    view_key: JSON | None = strawberry.field(name="viewKey", default=None)


@strawberry.input(description="The period to count back from: month `index` (1 to 12) of `year`, and how many months.")
class IntervalOrigin:
    index: int
    year: int
    interval: str = "Month"
    interval_count: int = strawberry.field(name="intervalCount", default=1)


@strawberry.type
class MonetaryValue:
    iso4217_currency_code: str = strawberry.field(name="iso4217CurrencyCode")
    currency_multiplier: int = strawberry.field(name="currencyMultiplier")
    amount: float = strawberry.field(description="In units of 1/currencyMultiplier; positive is the account's usual direction (spending, for an expense).")


@strawberry.type
class PeriodMonetaryValue:
    value: MonetaryValue
    transactions_count: int = strawberry.field(name="transactionsCount")


@strawberry.type
class SummaryPeriod:
    name: str
    interval: str
    started_at: int = strawberry.field(name="startedAt")
    ended_at: int = strawberry.field(name="endedAt")


@strawberry.type
class TransactionSummary:
    period: SummaryPeriod
    total: PeriodMonetaryValue
    is_period_book_closed: bool = strawberry.field(name="isPeriodBookClosed")


@strawberry.type
class TimeSummary:
    summary: TransactionSummary


@strawberry.type
class DimensionalTransactionSummary:
    time: list[TimeSummary] = strawberry.field(description="One entry per month, newest first.")
    partial_data: bool = strawberry.field(name="partialData")


MULTIPLIER = 1_000_000


def summarize(db, *, category_id: int | None, party_id: int | None, last: date, months: int) -> list[dict]:
    """Month by month, newest first: what moved through a category, or was spent with or earned from a party."""
    first = add_months(last, -(months - 1))
    accounts = {a.id: a for a in db.scalars(select(Account))}
    party = db.get(Party, party_id) if party_id else None
    cents: dict[tuple[int, int], int] = {}
    count: dict[tuple[int, int], int] = {}
    for account_id, day, net, line_party in _lines(db, first, month_end(last)):
        account = accounts[account_id]
        if category_id is not None:
            if account_id != category_id:
                continue
            amount = natural_sign(account.type) * net
        elif party is not None and line_party == party.id:
            # As on the Vendors and Customers pages: spending with a vendor, revenue from a customer.
            if party.kind == "customer" and account.type == "revenue" and account.subtype == "operating":
                amount = -net
            elif party.kind != "customer" and account.type == "expense":
                amount = net
            else:
                continue
        else:
            continue
        key = (day.year, day.month)
        cents[key] = cents.get(key, 0) + amount
        count[key] = count.get(key, 0) + 1
    locked = periods.locked_months(db)
    out = []
    for i in range(months):
        month = add_months(last, -i)
        key = (month.year, month.month)
        out.append({"month": month, "cents": cents.get(key, 0), "count": count.get(key, 0), "closed": month.strftime("%Y-%m") in locked})
    return out


def _epoch(d: date, end_of_day: bool = False) -> int:
    moment = datetime(d.year, d.month, d.day, 23 if end_of_day else 0, 59 if end_of_day else 0, 59 if end_of_day else 0, tzinfo=timezone.utc)
    return int(moment.timestamp())


@strawberry.type
class SearchQuery:
    @strawberry.field(name="searchTerms", description="Categories, parties and transactions matching what has been typed so far.")
    def search_terms(
        self,
        info: Info,
        text: str,
        kinds: list[str] | None = None,
        sort: list[SearchEntitiesSort] | None = None,
        limit: int = 10,
    ) -> SearchResult:
        found = search(
            db_of(info),
            text,
            [k for k in (kinds or KINDS) if k in KINDS],
            [(s.field, s.ascending) for s in (sort or [])],
            max(1, min(limit, 50)),
        )
        return SearchResult(
            total=found["total"],
            results=[
                SearchHit(
                    score=h["score"],
                    highlights=[HitHighlight(field=f, term=word, start=s, end=e) for f, s, e, word in h["highlights"]],
                    object_id=ObjectIdentifier(id=str(h["id"]), kind=h["kind"]),
                )
                for h in found["hits"]
            ],
            entities=found["entities"],
            took_secs=round(found["took"], 6),
            kind_counts=[ObjectKindFacet(kind=k, count=n) for k, n in found["counts"].items()],
        )

    @strawberry.field(name="dimensionalTransactionSummary", description="A category's or a party's activity, month by month, counting back from a month.")
    def dimensional_transaction_summary(
        self,
        info: Info,
        filter: SummaryFilterInput,
        origin: IntervalOrigin,
        direction: str = "Past",
        dimensions: list[str] | None = None,
    ) -> DimensionalTransactionSummary:
        last = date(origin.year, max(1, min(12, origin.index)), 1)
        rows = summarize(
            db_of(info),
            category_id=int(filter.category_id) if filter.category_id and filter.category_id.isdigit() else None,
            party_id=int(filter.party_id) if filter.party_id and filter.party_id.isdigit() else None,
            last=last,
            months=max(1, min(origin.interval_count, 36)),
        )
        return DimensionalTransactionSummary(
            time=[
                TimeSummary(
                    summary=TransactionSummary(
                        period=SummaryPeriod(
                            name=calendar.month_name[r["month"].month],
                            interval="Month",
                            started_at=_epoch(r["month"]),
                            ended_at=_epoch(month_end(r["month"]), end_of_day=True),
                        ),
                        total=PeriodMonetaryValue(
                            value=MonetaryValue(iso4217_currency_code="MYR", currency_multiplier=MULTIPLIER, amount=float(r["cents"] * (MULTIPLIER // 100))),
                            transactions_count=r["count"],
                        ),
                        is_period_book_closed=r["closed"],
                    )
                )
                for r in rows
            ],
            partial_data=False,
        )
