"""The dashboard's Expenses Analysis and Revenue Analysis, written as Kira writes them.

Kira doesn't ask an AI for these. Its server fills in fixed templates from the books and sends
the sentence with its figures and names marked up; the page turns the marks into the coloured
amounts and the links. These are the sentences recorded from Kira with test data (Nov 2026):

  You had no spend in November or the prior month.
  You spent <$50.00> on <Operating Expenses> in June after no spend the prior month.
  You had no spend in July compared to <$50.00> the prior month.
  You spent <50%> (<$550.00>) more on <Operating Expenses> in September compared to the prior
  month. Notable changes include a <$300.00> increase in <B> and a <$250.00> increase in <A>.
  You spent <$100.00> more on <Operating Expenses> in August compared to the prior month due to
  a <$100.00> increase with <Acme Cloud>.
  You received <100%> (<$492.00>) less on <Operating Expenses> in December ...  ("received" once
  the period has no spending)
  You spent <$0.00> less on <Operating Expenses> in April compared to the prior month. Notable
  changes include a <$100.00> decrease in <A> and a <$100.00> increase in <B>.

  You had no revenue in August or the prior month.
  You earned <$13.00> from <Revenue> in October after no revenue the prior month.
  You had no revenue in December compared to <$6.00> the prior month.
  You earned <$500.00> more from <Revenue> in February compared to the prior month. Notable
  changes include a <$300.00> increase in <Sales> and a <$200.00> increase in <Subscriptions>.

The short sentences ("after no …", "compared to $X the prior …") are used when nothing is named.
An amount is marked outbound (money going out: more spent, or less earned) or inbound; the
percentage is given when both periods had something. "Notable changes" names the changes of $100
or more, either way, largest first, four at most, written "a, b and c"; "with" a vendor or
customer, "in" a category. One change that is the whole of it reads "due to" instead. With nothing
to name and no change: "You spent $500.00 on Operating Expenses in April, the same as the prior
month." / "You earned $300.00 from Revenue in July, the same as the prior month."

Each name in the sentence also comes with what its hover card shows: its total period by period,
its top vendors and its top five transactions in the period.
"""
from collections import defaultdict
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .dashboard_series import COUNTS, UnknownInterval, _step, period_start
from .ledger import dollars
from .models import Account, CategoryGroup, JournalEntry, JournalLine, Party, Transaction
from .reports import _accounts, add_months, month_end

KINDS = {"expenses": ("opex", "Operating Expenses", "spend", "Vendor"), "revenue": ("revenue", "Revenue", "revenue", "Customer")}
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
SHORT = [m[:3] for m in MONTHS]
TOP_PARTIES = 2
TOP_TRANSACTIONS = 5
NOTABLE_CENTS = 10000  # Kira names no change under $100
MAX_NOTABLE = 4  # and four at most


def _group(a: Account) -> str:
    if a.type == "revenue":
        return "other_income" if a.subtype == "other" else "revenue"
    if a.type == "expense":
        if a.subtype == "cogs":
            return "cogs"
        return "other_expense" if a.subtype == "other" else "opex"
    return a.type


def _name(start: date, interval: str) -> str:
    """The period as the sentence names it: November, Q4, 2026."""
    if interval == "month":
        return MONTHS[start.month - 1]
    if interval == "quarter":
        return f"Q{(start.month - 1) // 3 + 1}"
    return str(start.year)


def _money(cents: int, flow: str) -> str:
    """A marked amount, as Kira marks it."""
    amount = abs(cents)
    legal_entity = "Outbound" if flow == "outbound" else "Inbound"
    normal = "true" if flow == "outbound" else "false"
    return (
        f'<span class="dollar-value {flow}" data-business-flow="{legal_entity}" data-amount="{amount * 10000}" '
        f'data-currency-code="MYR" data-currency-multiplier="1000000" data-is-normal="{normal}" '
        f'data-attribute-kind="money-flow">RM {amount / 100:,.2f}</span>'
    )


def _percent(value: float, flow: str) -> str:
    """The exact change in data-value (the page rounds it as it shows it), a whole percent as text."""
    legal_entity = "Outbound" if flow == "outbound" else "Inbound"
    exact = f"{value:.4f}".rstrip("0").rstrip(".")
    return f'<span class="percentage {flow}" data-flow="{legal_entity}" data-attribute-kind="percentage" data-value="{exact}">{round(value)}%</span>'


def _token(kind: str, key, name: str) -> str:
    return f"<{kind}|{key}|{name}>"


def analysis(db: Session, which: str, interval: str, end: date, today: date | None = None) -> dict:
    if which not in KINDS:
        raise ValueError(which)
    if interval not in COUNTS:
        raise UnknownInterval(interval)
    today = today or date.today()
    group_key, group_name, noun, role = KINDS[which]
    expense = which == "expenses"
    step = _step(interval)
    start = period_start(interval, end)
    starts = [add_months(start, -step * i) for i in range(COUNTS[interval] - 1, -1, -1)]
    first, final = starts[0], month_end(add_months(start, step - 1))
    # The history reaches back to the period before the first one charted, for its first change.
    lead = add_months(first, -step)
    accts = _accounts(db)
    members = {a.id for a in accts.values() if _group(a) == group_key}

    def index(day: date) -> int:
        months = (day.year - lead.year) * 12 + day.month - lead.month
        return months // step

    n = COUNTS[interval] + 1
    total = [0] * n
    by_account: dict[int, list[int]] = defaultdict(lambda: [0] * n)
    by_party: dict[int, list[int]] = defaultdict(lambda: [0] * n)
    count_party: dict[int, int] = defaultdict(int)
    lines_now = []
    rows = db.execute(
        select(JournalLine.id, JournalLine.account_id, JournalLine.party_id, JournalEntry.date, JournalLine.debit_cents - JournalLine.credit_cents, JournalEntry.id, JournalLine.description, JournalEntry.memo)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(JournalLine.account_id.in_(members or {-1}), JournalEntry.date >= lead, JournalEntry.date <= final)
    ).all()
    for line_id, account_id, party_id, day, net, entry_id, desc, memo in rows:
        amount = net if expense else -net  # spend, or revenue, counted up
        i = index(day)
        total[i] += amount
        by_account[account_id][i] += amount
        if party_id:
            by_party[party_id][i] += amount
            if i == n - 1:
                count_party[party_id] += 1
        if i == n - 1:
            lines_now.append((line_id, account_id, party_id, day, amount, entry_id, desc or memo or ""))

    now, before = total[-1], total[-2]
    name, unit = _name(start, interval), interval
    parties = {p.id: p for p in db.scalars(select(Party).where(Party.id.in_(set(by_party) or {-1})))}
    group_row = db.get(CategoryGroup, group_key)
    group_icon = group_row.icon if group_row else ""
    in_flight = interval == "month" and start <= today <= final

    hovers = []

    def keys():
        return [s.isoformat() for s in starts]

    def history(values: list[int]) -> list[dict]:
        return [{"key": k, "amount": dollars(v)} for k, v in zip(keys(), values[1:])]

    def transactions(wanted) -> list[dict]:
        chosen = sorted((ln for ln in lines_now if wanted(ln)), key=lambda ln: (-abs(ln[4]), ln[3]))[:TOP_TRANSACTIONS]
        entry_ids = {ln[5] for ln in chosen}
        txns = {t.journal_entry_id: t for t in db.scalars(select(Transaction).where(Transaction.journal_entry_id.in_(entry_ids or {-1})))}
        out = []
        for line_id, account_id, party_id, day, amount, entry_id, desc in chosen:
            t = txns.get(entry_id)
            p = parties.get(party_id) if party_id else None
            out.append({
                "line_id": line_id,
                "transaction_id": t.id if t else None,
                "date": day.isoformat(),
                "title": p.name if p else ((t.description or t.raw_description) if t else desc),
                "party": bool(p),
                "party_color": p.color if p else "",
                "category": accts[account_id].name,
                "amount": dollars(amount),
            })
        return out

    def top_parties(wanted_accounts) -> list[dict]:
        sums: dict[int, int] = defaultdict(int)
        counts: dict[int, int] = defaultdict(int)
        for line_id, account_id, party_id, day, amount, entry_id, desc in lines_now:
            if party_id and account_id in wanted_accounts:
                sums[party_id] += amount
                counts[party_id] += 1
        best = sorted(sums, key=lambda pid: (-abs(sums[pid]), parties[pid].name))[:TOP_PARTIES]
        return [{"id": str(pid), "name": parties[pid].name, "color": parties[pid].color, "amount": dollars(sums[pid]), "count": counts[pid]} for pid in best if sums[pid]]

    def category_hover(key: str, name_: str, values: list[int], wanted_accounts: set[int], icon: str, type_: str, subtype: str) -> dict:
        return {
            "kind": "category",
            "id": key,
            "name": name_,
            "role": "",
            "color": "",
            "icon": icon,
            "account_type": type_,
            "account_subtype": subtype,
            "history": history(values),
            "parties": top_parties(wanted_accounts),
            "transactions": transactions(lambda ln: ln[1] in wanted_accounts),
        }

    def party_hover(pid: int) -> dict:
        p = parties[pid]
        return {
            "kind": "party",
            "id": str(pid),
            "name": p.name,
            "role": role,
            "color": p.color,
            "icon": "",
            "account_type": "",
            "account_subtype": "",
            "history": history(by_party[pid]),
            "parties": [],
            "transactions": transactions(lambda ln: ln[2] == pid),
        }

    subject = _token("Category", group_key, group_name)
    hovers.append(category_hover(group_key, group_name, total, members, group_icon, "expense" if expense else "revenue", "opex" if expense else "operating"))
    if now == 0 and before == 0:
        return {"sentence": f"You had no {noun} in {name} or the prior {unit}.", "in_flight": in_flight, "hovers": hovers}

    delta = now - before
    up = delta > 0
    # Marked by the change: money going out (spending that grew, revenue that shrank) or coming in;
    # no change at all is marked as coming in.
    flow = "outbound" if delta and up == expense else "inbound"
    more = "more" if up else "less"

    # What drove it. Three ways of looking: by vendor (customer), by category, and by the top-level
    # category each one sits under. In each, the changes of $100 or more, either way, largest first,
    # four at most. The way that explains more of the change is used; when they explain the same, the most
    # specific (vendor, then category) if spending rose in a month or quarter view, otherwise the
    # broadest. All as recorded from Kira, Nov 2026. (Between a parent category and its only
    # child, which change identically, Kira' own choice varies from one load to the next: about
    # half each over 24 loads.)
    top_of: dict[int, int] = {}
    for aid in members:
        node = accts[aid]
        while node.parent_id in members:
            node = accts[node.parent_id]
        top_of[aid] = node.id
    by_top: dict[int, list[int]] = defaultdict(lambda: [0] * n)
    for aid, values in by_account.items():
        by_top[top_of[aid]] = [x + y for x, y in zip(by_top[top_of[aid]], values)]

    names = {**{aid: a.name for aid, a in accts.items()}, **{-pid: p.name for pid, p in parties.items()}}

    def moves(rows: dict[int, list[int]], party: bool = False) -> list[tuple[int, int]]:
        found = []
        for key, values in rows.items():
            change, prior = values[-1] - values[-2], values[-2]
            if abs(change) < NOTABLE_CENTS:
                continue
            # On equal amounts: the change that went the same way as the total first (money in
            # first when the total didn't move). Beyond that Kira' order varies between loads;
            # here, by name.
            first = ((change > 0) == up) if delta else ((change < 0) == expense)
            found.append((-abs(change), not first, names.get(-key if party else key, ""), str(key), key, change))
        return [(key, change) for *_, key, change in sorted(found)][:MAX_NOTABLE]

    def covers(found: list[tuple[int, int]]) -> int:
        if not delta:
            return sum(abs(c) for _, c in found)
        return min(abs(sum(c for _, c in found)), abs(delta))

    ways = [  # most specific first
        ("party", moves({pid: v for pid, v in by_party.items() if pid in parties}, party=True)),
        ("category", moves(by_account)),
        ("top", moves(by_top)),
    ]
    best = max(covers(found) for _, found in ways)
    tied = [(kind, found) for kind, found in ways if found and covers(found) == best]
    if tied:
        kind, drivers = tied[0] if (up and interval != "year") else tied[-1]
    else:
        kind, drivers = "category", []

    pct = f"{_percent(abs(delta) / abs(before) * 100, flow)} ({_money(delta, flow)})" if before and delta else _money(delta, flow)
    if not drivers and before == 0:
        sentence = (
            f"You spent {_money(now, 'outbound')} on {subject} in {name} after no spend the prior {unit}."
            if expense
            else f"You earned {_money(now, 'inbound')} from {subject} in {name} after no revenue the prior {unit}."
        )
        return {"sentence": sentence, "in_flight": in_flight, "hovers": hovers}
    if not drivers and now == 0:
        sentence = f"You had no {noun} in {name} compared to {_money(before, 'outbound' if expense else 'inbound')} the prior {unit}."
        return {"sentence": sentence, "in_flight": in_flight, "hovers": hovers}
    if not drivers and delta == 0:
        sentence = (
            f"You spent {_money(now, 'outbound')} on {subject} in {name}, the same as the prior {unit}."
            if expense
            else f"You earned {_money(now, 'inbound')} from {subject} in {name}, the same as the prior {unit}."
        )
        return {"sentence": sentence, "in_flight": in_flight, "hovers": hovers}
    if expense:
        # "spent" while the period has spending, "received" once it has none.
        sentence = f"You {'spent' if now > 0 else 'received'} {pct} {more} on {subject} in {name} compared to the prior {unit}."
    else:
        sentence = f"You earned {pct} {more} from {subject} in {name} compared to the prior {unit}."
    if not drivers:
        return {"sentence": sentence, "in_flight": in_flight, "hovers": hovers}

    parts = []
    for key, change in drivers:
        driver_flow = "outbound" if (change > 0) == expense else "inbound"
        word = "increase" if change > 0 else "decrease"
        if kind == "party":
            parts.append(f"a {_money(change, driver_flow)} {word} with {_token(role, key, parties[key].name)}")
            hovers.append(party_hover(key))
        else:
            a = accts[key]
            within = {aid for aid in members if top_of[aid] == key} if kind == "top" else {key}
            values = by_top[key] if kind == "top" else by_account[key]
            parts.append(f"a {_money(change, driver_flow)} {word} in {_token('Category', key, a.name)}")
            hovers.append(category_hover(str(key), a.name, values, within, a.icon or "", a.type, a.subtype))
    if len(drivers) == 1 and drivers[0][1] == delta:
        sentence = sentence[:-1] + f" due to {parts[0]}."  # one change that is the whole of it
    else:
        listed = parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " and " + parts[-1]
        sentence += f" Notable changes include {listed}."
    return {"sentence": sentence, "in_flight": in_flight, "hovers": hovers}
