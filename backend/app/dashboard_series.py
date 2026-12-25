"""What the dashboard's charts draw, period by period, as Kira draws them: a month view shows the
twelve months ending at the chosen month, a quarter view four quarters, a year view six years.

Each period carries its flows (summed over its months), its balances as they stood at its end,
the cash in each bank account (Total Cash is stacked by account), and the parts of its cash flow
(what came in from running the business, what was raised, what was spent, what was invested).
"""
from collections import defaultdict
from datetime import date

from sqlalchemy.orm import Session

from .ledger import dollars
from .reports import _accounts, _lines, add_months, cash_flow, month_end, months_between

COUNTS = {"month": 12, "quarter": 4, "year": 6}


class UnknownInterval(ValueError):
    pass


def period_start(interval: str, day: date) -> date:
    if interval == "month":
        return day.replace(day=1)
    if interval == "quarter":
        return date(day.year, (day.month - 1) // 3 * 3 + 1, 1)
    return date(day.year, 1, 1)


def _step(interval: str) -> int:
    return {"month": 1, "quarter": 3, "year": 12}[interval]


def series(db: Session, interval: str, end: date, count: int | None = None) -> list[dict]:
    if interval not in COUNTS:
        raise UnknownInterval(interval)
    count = max(1, min(count or COUNTS[interval], 40))
    step = _step(interval)
    last = period_start(interval, end)
    starts = [add_months(last, -step * i) for i in range(count - 1, -1, -1)]
    first, final = starts[0], month_end(add_months(last, step - 1))
    # Three months more at the front: each month's runway averages the burn of the three before it.
    lead = add_months(first, -3)
    months = months_between(lead, final)
    idx = {(m.year, m.month): i for i, m in enumerate(months)}
    n = len(months)
    accts = _accounts(db)
    banks = [a for a in accts.values() if a.subtype == "bank"]
    bank_ids = {a.id for a in banks}

    flows: dict[str, list[int]] = defaultdict(lambda: [0] * n)
    opening: dict[int, int] = defaultdict(int)
    moved: dict[int, list[int]] = defaultdict(lambda: [0] * n)
    for account_id, day, net, _ in _lines(db, None, final):
        a = accts[account_id]
        if account_id in bank_ids:
            if day < lead:
                opening[account_id] += net
            else:
                moved[account_id][idx[(day.year, day.month)]] += net
        if day < lead:
            continue
        i = idx[(day.year, day.month)]
        if a.type == "revenue":
            flows["revenue"][i] -= net
            flows["sales" if a.subtype == "operating" else "other_in"][i] -= net
        elif a.type == "expense":
            flows["expenses"][i] += net
            if a.subtype == "cogs":
                flows["cogs"][i] += net
            elif a.subtype == "other":
                flows["other_out"][i] += net
            else:
                flows["opex"][i] += net
        if a.subtype == "ar":
            flows["receivables"][i] += net

    cf = cash_flow(db, lead, final)["_raw"]
    operating, investing, financing, spent = cf["operating"], cf["investing"], cf["financing"], cf["operating_out"]

    # Each bank account's balance at the end of each month.
    balance: dict[int, list[int]] = {}
    for a in banks:
        run, out = opening[a.id], []
        for i in range(n):
            run += moved[a.id][i]
            out.append(run)
        balance[a.id] = out
    cash = [sum(balance[a.id][i] for a in banks) for i in range(n)]
    burn = [-o for o in operating]

    rows = []
    for start in starts:
        span = [idx[(m.year, m.month)] for m in months_between(start, month_end(add_months(start, step - 1)))]
        end_i = span[-1]
        total = lambda key: sum(flows[key][i] for i in span)  # noqa: E731
        add = lambda values: sum(values[i] for i in span)  # noqa: E731
        sales, cogs, opex = total("sales"), total("cogs"), total("opex")
        other = total("other_in") - total("other_out")
        recent = burn[max(0, end_i - 3):end_i]
        average = sum(recent) / len(recent) if recent else 0
        came_in = add(operating) + add(spent)
        rows.append({
            "key": start.isoformat(),
            "revenue": dollars(total("revenue")),
            "expenses": dollars(total("expenses")),
            "receivables": dollars(total("receivables")),
            "income": dollars(total("revenue") - total("receivables")),
            "burn": dollars(add(burn)),
            "gross_burn": dollars(add(spent)),
            "gross_profit": dollars(sales - cogs),
            "net_operating_income": dollars(sales - cogs - opex),
            "net_other_income": dollars(other),
            "net_income": dollars(sales - cogs - opex + other),
            "cash": dollars(cash[end_i]),
            "cash_accounts": [{"name": a.name, "amount": dollars(balance[a.id][end_i])} for a in banks],
            "runway": round(cash[end_i] / average, 1) if average > 0 else None,
            "cash_in": dollars(came_in),
            "financing": dollars(add(financing)),
            "investing": dollars(add(investing)),
            "net_cash": dollars(add(operating) + add(investing) + add(financing)),
        })
    return rows


LOOKBACKS = (1, 3, 6)


def _months_between(a: date, b: date) -> float:
    return (b.year - a.year) * 12 + (b.month - a.month) + (b.day - a.day) / 31


def _cash_and_burn(db: Session, upto: date, lookback: int) -> tuple[int, float]:
    """Cash at the end of `upto`'s month, and the average monthly net burn of the `lookback`
    whole months before that month."""
    month = upto.replace(day=1)
    start = add_months(month, -lookback)
    flows = cash_flow(db, start, month_end(month))["_raw"]
    burns = [-o for o in flows["operating"][:lookback]]
    return flows["ending"][-1], sum(burns) / lookback


def _cash_out(cash: int, burn: float, month: date, today: date) -> date | None:
    """When the cash runs out at that burn: none when there is no cash left, or nothing burning."""
    if cash <= 0 or burn <= 0:
        return None
    start = max(month_end(month), today) if month_end(month) >= today else month_end(month)
    months = cash / burn
    whole = int(months)
    out = add_months(start.replace(day=1), whole)
    day = min(28, max(1, round((months - whole) * 30)))
    return out.replace(day=day)


def runway(db: Session, interval: str, end: date, lookback: int = 3, today: date | None = None, count: int | None = None) -> dict:
    """The Runway card: cash at each period's end, then a projection of cash, period by period,
    at the average net burn of the `lookback` months before the period, until it runs out."""
    if interval not in COUNTS:
        raise UnknownInterval(interval)
    if lookback not in LOOKBACKS:
        lookback = 3
    today = today or date.today()
    points = series(db, interval, end, count)
    step = _step(interval)
    last_start = date.fromisoformat(points[-1]["key"])
    # A quarter or year still under way is measured from this month, as the month view is, so the
    # same day gives the same runway in every view.
    last_month = min(add_months(last_start, step - 1), end.replace(day=1), today.replace(day=1))
    cash, burn = _cash_and_burn(db, last_month, lookback)
    out = _cash_out(cash, burn, last_month, today)
    before_month = add_months(last_month, -step)
    prev_cash, prev_burn = _cash_and_burn(db, before_month, lookback)
    previous = _cash_out(prev_cash, prev_burn, before_month, today)

    future = []
    if cash <= 0 or burn <= 0:
        # Nothing to run down: the line carries on flat for one period, as Kira draws it.
        future.append({"key": add_months(last_start, step).isoformat(), "cash": dollars(cash)})
    else:
        left, nxt = cash, add_months(last_start, step)
        while left > 0 and len(future) < 40:
            months = _months_between(month_end(last_month), month_end(add_months(nxt, step - 1)))
            left = cash - burn * months
            future.append({"key": nxt.isoformat(), "cash": dollars(max(left, 0) if left > 0 else round(left))})
            nxt = add_months(nxt, step)
    return {
        "current": [{"key": p["key"], "cash": p["cash"]} for p in points],
        "future": future,
        "cash_out_date": out.isoformat() if out else None,
        "previous_cash_out_date": previous.isoformat() if previous else None,
        "burn": dollars(round(burn)),
        "lookback": lookback,
    }
