"""Financial statements, all derived live from journal lines."""
from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from . import settings
from .ledger import dollars
from .models import Account, Invoice, Bill, JournalEntry, JournalLine, Party, Transaction


# ---------------------------------------------------------------- date helpers
def add_months(d: date, n: int) -> date:
    y, m = divmod(d.month - 1 + n, 12)
    return date(d.year + y, m + 1, 1)


def month_end(d: date) -> date:
    return add_months(d, 1) - timedelta(days=1)


def months_between(start: date, end: date) -> list[date]:
    out, cur = [], start.replace(day=1)
    while cur <= end:
        out.append(cur)
        cur = add_months(cur, 1)
    return out


def _lines(db: Session, start: date | None, end: date | None, basis: str = "accrual", tag_col=None):
    if basis == "accrual":
        cols = [JournalLine.account_id, JournalEntry.date, JournalLine.debit_cents - JournalLine.credit_cents, JournalLine.party_id]
        if tag_col is not None:
            cols.append(tag_col)
        q = select(*cols).join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        if start:
            q = q.where(JournalEntry.date >= start)
        if end:
            q = q.where(JournalEntry.date <= end)
        return db.execute(q).all()

    inv_paid = {
        inv.journal_entry_id: (inv.paid_date if inv.status == "paid" else None)
        for inv in db.scalars(select(Invoice))
        if inv.journal_entry_id
    }
    bill_paid = {
        b.journal_entry_id: (b.paid_date if b.status == "paid" else None)
        for b in db.scalars(select(Bill))
        if b.journal_entry_id
    }
    cols = [JournalLine.account_id, JournalEntry.id, JournalEntry.date, JournalEntry.source, JournalLine.debit_cents - JournalLine.credit_cents, JournalLine.party_id]
    if tag_col is not None:
        cols.append(tag_col)
    q = select(*cols).join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
    out = []
    for row in db.execute(q):
        acct_id, entry_id, entry_date, source, net, party_id = row[:6]
        if source == "invoice":
            d = inv_paid.get(entry_id)
        elif source == "bill":
            d = bill_paid.get(entry_id)
        else:
            d = entry_date
        if d is None:
            continue
        if start and d < start:
            continue
        if end and d > end:
            continue
        out.append((acct_id, d, net, party_id, row[6]) if tag_col is not None else (acct_id, d, net, party_id))
    return out


def _accounts(db: Session) -> dict[int, Account]:
    return {a.id: a for a in db.scalars(select(Account).order_by(Account.code))}


def _row(a: Account, values: list[int]):
    return {"account_id": a.id, "code": a.code, "name": a.name, "values": [dollars(v) for v in values], "total": dollars(sum(values))}


def _section(key, title, accts, data, n, flt):
    rows, totals = [], [0] * n
    for a in accts.values():
        if flt(a) and any(data.get(a.id, [0] * n)):
            vals = data[a.id]
            rows.append(_row(a, vals))
            totals = [t + v for t, v in zip(totals, vals)]
    return {"type": "section", "key": key, "title": title, "rows": rows, "totals": [dollars(t) for t in totals], "total": dollars(sum(totals))}, totals


def _summary(key, title, vals, highlight=False):
    return {"type": "summary", "key": key, "title": title, "values": [dollars(v) for v in vals], "total": dollars(sum(vals)), "highlight": highlight}


# ---------------------------------------------------------------- P&L
def pnl_data(db: Session, start: date, end: date, basis: str = "accrual"):
    months = months_between(start, end)
    idx = {(m.year, m.month): i for i, m in enumerate(months)}
    accts = _accounts(db)
    n = len(months)
    data: dict[int, list[int]] = defaultdict(lambda: [0] * n)
    for acct_id, d, net, _ in _lines(db, start, end, basis=basis):
        a = accts[acct_id]
        if a.type in ("revenue", "expense"):
            data[acct_id][idx[(d.year, d.month)]] += -net if a.type == "revenue" else net
    return months, accts, data


def pnl(db: Session, start: date, end: date, basis: str = "accrual"):
    months, accts, data = pnl_data(db, start, end, basis=basis)
    n = len(months)
    rev, rev_t = _section("revenue", "Revenue", accts, data, n, lambda a: a.type == "revenue" and a.subtype in ("operating", "suspense"))
    cogs, cogs_t = _section("cogs", "Cost of Revenue", accts, data, n, lambda a: a.type == "expense" and a.subtype == "cogs")
    gp = [r - c for r, c in zip(rev_t, cogs_t)]
    opex, opex_t = _section("opex", "Operating Expenses", accts, data, n, lambda a: a.type == "expense" and a.subtype in ("opex", "suspense"))
    op = [g - o for g, o in zip(gp, opex_t)]
    oth, oth_t = _section("other", "Other Income", accts, data, n, lambda a: a.type == "revenue" and a.subtype == "other")
    # Other Expenses only shows once a category of that kind has been made.
    othx, othx_t = _section("other_expense", "Other Expenses", accts, data, n, lambda a: a.type == "expense" and a.subtype == "other")
    ni = [o + x - y for o, x, y in zip(op, oth_t, othx_t)]
    margin = [round(g / r * 100, 1) if r else None for g, r in zip(gp, rev_t)]
    blocks = [rev, cogs, _summary("gross_profit", "Gross Profit", gp), opex, _summary("operating_income", "Operating Income", op), oth]
    if any(a.type == "expense" and a.subtype == "other" for a in accts.values()):
        blocks.append(othx)
    return {
        "periods": [m.strftime("%b %Y") for m in months],
        "keys": [m.isoformat() for m in months],
        "blocks": blocks + [_summary("net_income", "Net Income", ni, True)],
        "gross_margin": margin,
        "basis": basis,
    }


def pnl_by_dimension(db: Session, start: date, end: date, kind: str, chosen: list[int] | None, hide_unassigned: bool, basis: str = "accrual",
                     other: bool = False, total: bool = False, rollup: bool = True):
    """The P&L over a period with one column per department or location. A column counts
    everything tagged to it or to anything nested under it. As in Kira' report pages, `other` adds an "Other"
    column (tagged to a department / location that wasn't chosen) and `total` a "Total" column. With rollup=False
    (Kira' report pages) a column counts only what's tagged to it directly, and "all" means every one, nested
    ones included, in tree order."""
    from .models import Dimension

    dims = {d.id: d for d in db.scalars(select(Dimension).where(Dimension.kind == kind))}
    kids: dict[int | None, list[int]] = defaultdict(list)
    for d in dims.values():
        kids[d.parent_id].append(d.id)

    def under(i: int) -> set[int]:
        out, todo = set(), [i]
        while todo:
            n = todo.pop()
            if n not in out:
                out.add(n)
                todo.extend(kids.get(n, []))
        return out

    def tree(parent: int | None) -> list[int]:
        out = []
        for i in sorted(kids.get(parent, []), key=lambda x: dims[x].name.lower()):
            out += [i] + tree(i)
        return out

    default = tree(None) if not rollup else sorted(kids.get(None, []), key=lambda x: dims[x].name.lower())
    cols = [i for i in (chosen or default) if i in dims]
    covers = [under(i) if rollup else {i} for i in cols]
    names = [dims[i].name for i in cols]
    other = other and bool(chosen)
    if other:
        names.append("Other")
    other_at = len(names) - 1
    if not hide_unassigned:
        names.append("Unassigned")
    if total:
        names.append("Total")
    n = len(names)
    unassigned_at = n - 2 if total else n - 1
    column = JournalLine.department_id if kind == "department" else JournalLine.location_id
    accts = _accounts(db)
    data: dict[int, list[int]] = defaultdict(lambda: [0] * n)
    for acct_id, _, net, _, tag in _lines(db, start, end, basis=basis, tag_col=column):
        a = accts[acct_id]
        if a.type not in ("revenue", "expense"):
            continue
        value = -net if a.type == "revenue" else net
        counted = False
        if tag is None:
            if not hide_unassigned:
                data[acct_id][unassigned_at] += value
                counted = True
        else:
            for c, cover in enumerate(covers):
                if tag in cover:
                    data[acct_id][c] += value
                    counted = True
            if other and not any(tag in cover for cover in covers):
                data[acct_id][other_at] += value
                counted = True
        if total and counted:
            data[acct_id][n - 1] += value
    rev, rev_t = _section("revenue", "Revenue", accts, data, n, lambda a: a.type == "revenue" and a.subtype in ("operating", "suspense"))
    cogs, cogs_t = _section("cogs", "Cost of Revenue", accts, data, n, lambda a: a.type == "expense" and a.subtype == "cogs")
    gp = [r - c for r, c in zip(rev_t, cogs_t)]
    opex, opex_t = _section("opex", "Operating Expenses", accts, data, n, lambda a: a.type == "expense" and a.subtype in ("opex", "suspense"))
    op = [g - o for g, o in zip(gp, opex_t)]
    oth, oth_t = _section("other", "Other Income", accts, data, n, lambda a: a.type == "revenue" and a.subtype == "other")
    othx, othx_t = _section("other_expense", "Other Expenses", accts, data, n, lambda a: a.type == "expense" and a.subtype == "other")
    ni = [o + x - y for o, x, y in zip(op, oth_t, othx_t)]
    blocks = [rev, cogs, _summary("gross_profit", "Gross Profit", gp), opex, _summary("operating_income", "Operating Income", op), oth]
    if any(a.type == "expense" and a.subtype == "other" for a in accts.values()):
        blocks.append(othx)
    return {
        "periods": names,
        "keys": [str(i) for i in cols] + (["other"] if other else []) + ([] if hide_unassigned else ["unassigned"]) + (["total"] if total else []),
        "blocks": blocks + [_summary("net_income", "Net Income", ni, True)],
        "gross_margin": [round(g / r * 100, 1) if r else None for g, r in zip(gp, rev_t)],
        "drill_down": kind,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "basis": basis,
    }


# ---------------------------------------------------------------- Balance sheet
def balance_sheet(db: Session, as_of: date, months: int = 6, basis: str = "accrual"):
    cols = [month_end(add_months(as_of.replace(day=1), -i)) for i in range(months - 1, 0, -1)] + [as_of]
    accts = _accounts(db)
    n = len(cols)
    cum: dict[int, list[int]] = defaultdict(lambda: [0] * n)
    re_prior, ni_ytd = [0] * n, [0] * n
    first_month = settings.fiscal_year_start(db)
    year_began = [settings.fiscal_year_began(c, first_month) for c in cols]
    for acct_id, d, net, _ in _lines(db, None, as_of, basis=basis):
        a = accts[acct_id]
        for i, c in enumerate(cols):
            if d > c:
                continue
            if a.type in ("revenue", "expense"):
                if d < year_began[i]:
                    re_prior[i] += -net
                else:
                    ni_ytd[i] += -net
            elif a.type == "asset":
                cum[acct_id][i] += net
            else:
                cum[acct_id][i] += -net
    assets, at = _section("assets", "Assets", accts, cum, n, lambda a: a.type == "asset")
    liab, lt = _section("liabilities", "Liabilities", accts, cum, n, lambda a: a.type == "liability")
    eq, et = _section("equity", "Equity", accts, cum, n, lambda a: a.type == "equity")
    eq["rows"].append({"account_id": None, "code": "", "name": "Retained Earnings (prior years)", "values": [dollars(v) for v in re_prior], "total": None})
    eq["rows"].append({"account_id": None, "code": "", "name": "Net Income (year to date)", "values": [dollars(v) for v in ni_ytd], "total": None})
    et = [e + r + y for e, r, y in zip(et, re_prior, ni_ytd)]
    eq["totals"] = [dollars(v) for v in et]
    tle = [l + e for l, e in zip(lt, et)]
    return {
        "periods": [c.strftime("%b %d, %Y") for c in cols],
        "keys": [c.isoformat() for c in cols],
        "blocks": [assets, liab, eq, _summary("liabilities_equity", "Total Liabilities & Equity", tle, True)],
        "balanced": all(a == b for a, b in zip(at, tle)),
        "point_in_time": True,
        "basis": basis,
    }


# ---------------------------------------------------------------- Cash flow (direct method)
def activity_of(a: Account) -> str:
    if a.subtype == "fixed":
        return "investing"
    if a.type == "equity" or a.subtype == "long_term":
        return "financing"
    return "operating"


def cash_flow(db: Session, start: date, end: date):
    months = months_between(start, end)
    idx = {(m.year, m.month): i for i, m in enumerate(months)}
    n = len(months)
    accts = _accounts(db)
    cash_ids = {a.id for a in accts.values() if a.subtype == "bank"}
    entries = db.scalars(
        select(JournalEntry).options(selectinload(JournalEntry.lines)).where(JournalEntry.date >= start, JournalEntry.date <= end)
    ).all()
    flows: dict[int, list[int]] = defaultdict(lambda: [0] * n)
    # Cash that went out on running the business, month by month (Gross Burn).
    spent = [0] * n
    for e in entries:
        if not any(l.account_id in cash_ids for l in e.lines):
            continue
        for l in e.lines:
            if l.account_id not in cash_ids:
                moved = l.credit_cents - l.debit_cents
                flows[l.account_id][idx[(e.date.year, e.date.month)]] += moved
                if moved < 0 and activity_of(accts[l.account_id]) == "operating":
                    spent[idx[(e.date.year, e.date.month)]] -= moved
    op, opt = _section("operating", "Operating Activities", accts, flows, n, lambda a: activity_of(a) == "operating")
    inv, it = _section("investing", "Investing Activities", accts, flows, n, lambda a: activity_of(a) == "investing")
    fin, ft = _section("financing", "Financing Activities", accts, flows, n, lambda a: activity_of(a) == "financing")
    net = [a + b + c for a, b, c in zip(opt, it, ft)]
    opening = sum(net_ for acct_id, _, net_, _ in _lines(db, None, start - timedelta(days=1)) if acct_id in cash_ids)
    begin, end_bal, cur = [], [], opening
    for v in net:
        begin.append(cur)
        cur += v
        end_bal.append(cur)
    return {
        "periods": [m.strftime("%b %Y") for m in months],
        "keys": [m.isoformat() for m in months],
        "blocks": [op, inv, fin, _summary("net_change", "Net Change in Cash", net),
                   _summary("beginning_cash", "Beginning Cash", begin), _summary("ending_cash", "Ending Cash", end_bal, True)],
        "_raw": {"operating": opt, "investing": it, "financing": ft, "ending": end_bal, "operating_out": spent},
    }


# ---------------------------------------------------------------- Drill-down
def account_activity(db: Session, account_id: int, start: date | None, end: date | None, party_id: int | None = None):
    acct = db.get(Account, account_id)
    sign = 1 if acct.type in ("asset", "expense") else -1
    q = (
        select(JournalLine, JournalEntry, Party.name)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .outerjoin(Party, Party.id == JournalLine.party_id)
        .where(JournalLine.account_id == account_id)
        .order_by(JournalEntry.date, JournalEntry.id)
    )
    if start:
        q = q.where(JournalEntry.date >= start)
    if end:
        q = q.where(JournalEntry.date <= end)
    if party_id:
        q = q.where(JournalLine.party_id == party_id)
    rows, running = [], 0
    for line, e, pname in db.execute(q):
        amt = sign * (line.debit_cents - line.credit_cents)
        running += amt
        rows.append({
            "entry_id": e.id, "date": e.date.isoformat(), "memo": e.memo, "party": pname, "source": e.source,
            "transaction_id": e.ref_id if e.source == "bank" else None,
            "debit": dollars(line.debit_cents), "credit": dollars(line.credit_cents), "amount": dollars(amt), "running": dollars(running),
        })
    return {"account": {"id": acct.id, "code": acct.code, "name": acct.name, "type": acct.type}, "lines": rows[::-1], "total": dollars(running)}


# ---------------------------------------------------------------- Vendors & customers by month
def party_activity(db: Session, kind: str, start: date, end: date, category_id: int | None = None):
    """Monthly expenses per vendor, cost of revenue per supplier (Kira' Cost of Revenue → Suppliers), or operating
    revenue per customer.

    Lines with no party are kept as a party_id of None, so the rows add up to
    the same totals as the P&L.
    """
    months = months_between(start, end)
    idx = {(m.year, m.month): i for i, m in enumerate(months)}
    accts = _accounts(db)
    supplier = kind == "supplier"
    vendor = kind in ("vendor", "supplier")
    # Kira' Customers → Filter → Category: totals for that category (and the ones under it) only.
    only: set[int] | None = None
    if category_id:
        only = {category_id}
        grew = True
        while grew:
            more = {a.id for a in accts.values() if a.parent_id in only} - only
            grew = bool(more)
            only |= more
    data: dict[int | None, list[int]] = defaultdict(lambda: [0] * len(months))
    # Each party's biggest category in the window (Kira shows it under the party in Highlights).
    by_cat: dict[int | None, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    for acct_id, d, net, party_id in _lines(db, start, end):
        a = accts[acct_id]
        if only is not None and acct_id not in only:
            continue
        if (supplier and a.type == "expense" and a.subtype == "cogs") or (not supplier and vendor and a.type == "expense") or (
            not vendor and a.type == "revenue" and a.subtype in ("operating", "suspense")
        ):
            by_cat[party_id][acct_id] += abs(net)
        if supplier:
            if a.type == "expense" and a.subtype == "cogs":
                data[party_id][idx[(d.year, d.month)]] += net
        elif vendor and a.type == "expense":
            data[party_id][idx[(d.year, d.month)]] += net
        elif not vendor and a.type == "revenue" and a.subtype in ("operating", "suspense"):
            data[party_id][idx[(d.year, d.month)]] += -net
    ids = [p for p in data if p is not None]
    parties = {p.id: p for p in db.scalars(select(Party).where(Party.id.in_(ids)))} if ids else {}
    rows = []
    for pid, values in data.items():
        party = parties.get(pid)
        rows.append({
            "party_id": pid,
            "name": party.name if party else ("No Supplier" if supplier else "No Vendor" if vendor else "No Customer"),
            "color": party.color if party else None,
            "values": [dollars(v) for v in values],
            "total": dollars(sum(values)),
            "category": accts[max(by_cat[pid], key=by_cat[pid].get)].name if by_cat.get(pid) else None,
        })
    rows.sort(key=lambda r: -r["total"])
    return {"keys": [m.isoformat() for m in months], "rows": rows}


# ---------------------------------------------------------------- Dashboard
def vendor_spend(db: Session, start: date, end: date) -> dict[int, int]:
    accts = _accounts(db)
    out: dict[int, int] = defaultdict(int)
    for acct_id, _, net, party_id in _lines(db, start, end):
        a = accts[acct_id]
        if party_id and (a.type == "expense" or a.subtype == "fixed"):
            out[party_id] += net
    return out


def dashboard(db: Session, today: date):
    accts = _accounts(db)
    this_month = today.replace(day=1)
    start = add_months(this_month, -11)
    months, _, data = pnl_data(db, start, today)
    n = len(months)
    # Income is everything earned: sales, and other income such as interest.
    rev = [sum(data[a.id][i] for a in accts.values() if a.type == "revenue") for i in range(n)]
    exp = [sum(data[a.id][i] for a in accts.values() if a.type == "expense") for i in range(n)]

    def total(wanted) -> list[int]:
        return [sum(data[a.id][i] for a in accts.values() if wanted(a)) for i in range(n)]

    # The P&L's lines, month by month, as the statement draws them.
    sales = total(lambda a: a.type == "revenue" and a.subtype in ("operating", "suspense"))
    cogs = total(lambda a: a.type == "expense" and a.subtype == "cogs")
    opex = total(lambda a: a.type == "expense" and a.subtype in ("opex", "suspense"))
    other_in = total(lambda a: a.type == "revenue" and a.subtype == "other")
    other_out = total(lambda a: a.type == "expense" and a.subtype == "other")
    gross_profit = [s - c for s, c in zip(sales, cogs)]
    operating_income = [g - o for g, o in zip(gross_profit, opex)]
    other_income = [i - o for i, o in zip(other_in, other_out)]
    cf = cash_flow(db, start, today)["_raw"]
    # Net burn is what running the business took out of the bank: not what was invested or raised.
    burn_series = [-o for o in cf["operating"]]
    # What customers were billed each month and hadn't yet paid: revenue less this is income in cash.
    month_index = {(m.year, m.month): i for i, m in enumerate(months)}
    owed = [0] * n
    for acct_id, day, net, _ in _lines(db, start, today):
        if accts[acct_id].subtype == "ar" and (day.year, day.month) in month_index:
            owed[month_index[(day.year, day.month)]] += net
    complete = burn_series[-4:-1]
    burn = sum(complete) / len(complete) if complete else 0
    cash_ids = [a.id for a in accts.values() if a.subtype == "bank"]
    bal = defaultdict(int)
    for acct_id, _, net, _ in _lines(db, None, today):
        bal[acct_id] += net
    cash = sum(bal[i] for i in cash_ids)
    runway = (cash / burn) if burn > 0 else None

    last = add_months(this_month, -1)
    _, _, last_data = pnl_data(db, last, month_end(last))
    breakdown = sorted(
        ({"account_id": a.id, "name": a.name, "amount": dollars(last_data[a.id][0])} for a in accts.values() if a.type == "expense" and last_data[a.id][0] > 0),
        key=lambda r: -r["amount"],
    )
    if len(breakdown) > 7:
        other = sum(r["amount"] for r in breakdown[6:])
        breakdown = breakdown[:6] + [{"account_id": None, "name": "Everything else", "amount": round(other, 2)}]

    spend = vendor_spend(db, today - timedelta(days=90), today)
    parties = {p.id: p for p in db.scalars(select(Party).where(Party.id.in_(spend.keys())))} if spend else {}
    top_vendors = [
        {"party_id": pid, "name": parties[pid].name, "color": parties[pid].color, "amount": dollars(v)}
        for pid, v in sorted(spend.items(), key=lambda kv: -kv[1])[:8]
    ]
    ar = sum(bal[a.id] for a in accts.values() if a.subtype == "ar")
    ap = -sum(bal[a.id] for a in accts.values() if a.subtype == "ap")
    card = -sum(bal[a.id] for a in accts.values() if a.subtype == "credit_card")
    overdue_n = len(db.scalars(select(Invoice.id).where(Invoice.status.in_(("approved", "sent")), Invoice.due_date < today)).all())
    review = len(db.scalars(select(Transaction.id).where(Transaction.status == "needs_review")).all())
    auto = len(db.scalars(select(Transaction.id).where(Transaction.status == "categorized")).all())
    return {
        "as_of": today.isoformat(),
        "cash": dollars(cash),
        "cash_accounts": [{"id": i, "name": accts[i].name, "balance": dollars(bal[i])} for i in cash_ids],
        "burn": dollars(burn),
        "runway_months": round(runway, 1) if runway else None,
        "revenue_last_month": dollars(rev[-2]) if n > 1 else 0,
        "revenue_mom": round((rev[-2] - rev[-3]) / rev[-3] * 100, 1) if n > 2 and rev[-3] else None,
        "expenses_last_month": dollars(exp[-2]) if n > 1 else 0,
        "expenses_mom": round((exp[-2] - exp[-3]) / exp[-3] * 100, 1) if n > 2 and exp[-3] else None,
        "net_income_last_month": dollars(rev[-2] - exp[-2]) if n > 1 else 0,
        "last_month_label": last.strftime("%B %Y"),
        "series": [
            {"month": m.strftime("%b"), "key": m.isoformat(), "revenue": dollars(r), "expenses": dollars(e), "net": dollars(r - e),
             "burn": dollars(b), "cash": dollars(c), "receivables": dollars(o),
             "gross_burn": dollars(cf["operating_out"][i]), "gross_profit": dollars(gross_profit[i]),
             "net_operating_income": dollars(operating_income[i]), "net_other_income": dollars(other_income[i]),
             "net_income": dollars(operating_income[i] + other_income[i])}
            for i, (m, r, e, b, c, o) in enumerate(zip(months, rev, exp, burn_series, cf["ending"], owed))
        ],
        "expense_breakdown": breakdown,
        "top_vendors": top_vendors,
        "ar": dollars(ar), "ap": dollars(ap), "card_balance": dollars(card),
        "overdue_invoices": overdue_n,
        "needs_review": review,
        "auto_categorized": auto,
    }


# ---------------------------------------------------------------- "Did you know?" insights
def insights(db: Session, scene: str, start: date, end: date, prev_start: date, prev_end: date, when: str, unit: str):
    """Kira' ListInsights (ruleType "Delta"), as rule-based sentences — no AI: for each category whose total moved
    between the bucket and the one before it, "You earned 7.29% ($6,059) less from {Revenue} in November compared to
    the prior month", then the drivers: "due to a $6,059 decrease in {Subscription Revenue}" (one subcategory moved),
    "due to a $230 decrease with {Gusto}" (one party), or "Notable changes include a $25K decrease with {Chloe}, …"
    (up to four parties). Ranked like Kira' globalScore: sentences with drivers first, then by size; five shown.

    Each sentence is a list of parts, so the page can draw the coloured amounts and the category/party chips."""
    accts = _accounts(db)
    earned = scene == "revenue"

    def wanted(a: Account) -> bool:
        return a.type == "revenue" if earned else a.type == "expense" and a.subtype != "cogs"

    def tally(s: date, e: date):
        by_cat: dict[int, int] = defaultdict(int)
        by_cat_party: dict[tuple[int, int | None], int] = defaultdict(int)
        for acct_id, _d, net, party_id in _lines(db, s, e):
            a = accts.get(acct_id)
            if a is None or not wanted(a):
                continue
            v = -net if earned else net
            by_cat[acct_id] += v
            by_cat_party[(acct_id, party_id)] += v
        return by_cat, by_cat_party

    cur, cur_p = tally(start, end)
    old, old_p = tally(prev_start, prev_end)
    shown = [a for a in accts.values() if wanted(a)]
    kids: dict[int | None, list[Account]] = defaultdict(list)
    ids = {a.id for a in shown}
    for a in shown:
        kids[a.parent_id if a.parent_id in ids else None].append(a)

    def subtree(a_id: int | None) -> list[int]:
        out = [a_id] if a_id is not None else []
        for k in kids.get(a_id, []):
            out += subtree(k.id)
        return out

    party_ids = {p for (_c, p) in list(cur_p) + list(old_p) if p}
    parties = {p.id: p for p in db.scalars(select(Party).where(Party.id.in_(party_ids)))} if party_ids else {}
    root_name = "Revenue" if earned else "Operating Expenses"
    nodes: list[tuple[int | None, str]] = [(None, root_name)] + [(a.id, a.name) for a in shown]
    sentences = []
    for node_id, name in nodes:
        cats = subtree(node_id)
        now = sum(cur.get(c, 0) for c in cats)
        before = sum(old.get(c, 0) for c in cats)
        delta = now - before
        if delta == 0:
            continue
        up = delta > 0
        good = up if earned else not up
        pct = abs(delta) / abs(before) * 100 if before else None
        head = [{"text": "You earned " if earned else "You spent "}]
        if pct is not None and pct >= 1:
            head += [{"kind": "pct", "value": round(pct, 2), "good": good}, {"text": " ("},
                     {"kind": "money", "value": dollars(abs(delta)), "good": good}, {"text": ")"}]
        else:
            head += [{"kind": "money", "value": dollars(abs(delta)), "good": good}]
        head += [{"text": (" more " if up else " less ") + ("from " if earned else "on ")},
                 {"kind": "category", "id": node_id, "name": name},
                 {"text": f" in {when} compared to the prior {unit}"}]
        party_moves: dict[int | None, int] = defaultdict(int)
        for (c, p), v in cur_p.items():
            if c in cats:
                party_moves[p] += v
        for (c, p), v in old_p.items():
            if c in cats:
                party_moves[p] -= v
        movers = sorted(((p, v) for p, v in party_moves.items() if v and p is not None), key=lambda x: -abs(x[1]))
        child_moves = [(k, sum(cur.get(c, 0) - old.get(c, 0) for c in subtree(k.id))) for k in kids.get(node_id, [])]
        child_moves = [(k, v) for k, v in child_moves if v]

        def amount(v: int, compact: bool) -> list[dict]:
            return [{"kind": "money", "value": dollars(abs(v)), "good": (v > 0) == earned, "compact": compact}]

        def party(p: int) -> dict:
            row = parties.get(p)
            return {"kind": "party", "id": p, "name": row.name if row else "Unknown", "color": row.color if row else None}

        base = abs(delta)
        sentences.append({"rank": 6, "size": base, "parts": head + [{"text": "."}]})
        if len(child_moves) == 1:
            k, v = child_moves[0]
            sentences.append({"rank": 2, "size": base, "parts": head + [{"text": " due to a "}] + amount(v, False) +
                              [{"text": f" {'increase' if v > 0 else 'decrease'} in "}, {"kind": "category", "id": k.id, "name": k.name}, {"text": "."}]})
        elif len(movers) == 1:
            p, v = movers[0]
            sentences.append({"rank": 2, "size": base, "parts": head + [{"text": " due to a "}] + amount(v, False) +
                              [{"text": f" {'increase' if v > 0 else 'decrease'} with "}, party(p), {"text": "."}]})
        if len(movers) >= 2:
            parts = head + [{"text": ". Notable changes include "}]
            top = movers[:4]
            for i, (p, v) in enumerate(top):
                if i:
                    parts.append({"text": " and " if i == len(top) - 1 else ", "})
                parts += [{"text": "a "}] + amount(v, True) + [{"text": f" {'increase' if v > 0 else 'decrease'} with "}, party(p)]
            sentences.append({"rank": 1, "size": base, "parts": parts + [{"text": "."}]})
    sentences.sort(key=lambda s: (s["rank"], -s["size"]))
    return [{"parts": s["parts"]} for s in sentences[:5]]


def scene_counts(db: Session, scene: str, start: date, end: date) -> dict:
    """Transactions per category and per party in a window (Kira' list rows: "115 TRANSACTIONS")."""
    accts = _accounts(db)

    def wanted(a: Account) -> bool:
        if scene == "revenue":
            return a.type == "revenue"
        if scene == "cogs":
            return a.type == "expense" and a.subtype == "cogs"
        return a.type == "expense"

    by_acct: dict[int, int] = defaultdict(int)
    by_party: dict[int, int] = defaultdict(int)
    for acct_id, _d, _net, party_id in _lines(db, start, end):
        a = accts.get(acct_id)
        if a is None or not wanted(a):
            continue
        by_acct[acct_id] += 1
        if party_id:
            by_party[party_id] += 1
    return {"accounts": {str(k): v for k, v in by_acct.items()}, "parties": {str(k): v for k, v in by_party.items()}}

