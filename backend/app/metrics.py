"""What is behind each figure on the dashboard: the terms it is made of, and the lines in the
books that make up each term. This is what a figure's own chart page shows under its chart.

  TotalCash         Bank Accounts + Undeposited Funds, as they stand at the end of the period
  GrossIncome       Income booked in the period (sales and other income such as interest),
                    less what of it is still owed (Receivables)
  NetBurn           Total Spend - Income + Accrual Adjustments: what was booked, corrected to
                    what actually left the bank for running the business (not what was
                    invested, nor what was raised)
  CashSummaryChart  Gross Income + Financing Activities - Gross Burn - Investing Activities:
                    income less receivables, and spending with its accrual adjustments, which
                    with what was raised and invested come to the change in cash
  RunwayChart       Total Cash ÷ the average Net Burn of the last three months

Total Cash, Net Burn, Cash Flow and Runway come to the same figures as the dashboard's cards
(reports.dashboard); Gross Income is the card's revenue less the period's receivables.
"""
import json
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .ledger import dollars, feed_accounts
from .models import Account, JournalEntry, Party, Transaction
from .reports import _lines, activity_of, add_months, month_end

METRICS = {
    "TotalCash": ("Total Cash", ""),
    "GrossIncome": ("Gross Income", "Cash"),
    "NetBurn": ("Net Burn", "Cash"),
    "RunwayChart": ("Live Runway", ""),
    "CashSummaryChart": ("Cash Flow", "Cash"),
}


class UnknownMetric(ValueError):
    pass


def _entries(db: Session, start: date, end: date) -> list[JournalEntry]:
    return list(
        db.scalars(
            select(JournalEntry)
            .options(selectinload(JournalEntry.lines))
            .where(JournalEntry.date >= start, JournalEntry.date <= end)
            .order_by(JournalEntry.date.desc(), JournalEntry.id.desc())
        )
    )


def _entered_by(txn: Transaction) -> str:
    return next((e.get("by", "") for e in json.loads(txn.activity or "[]") if e.get("kind") == "created"), "")


def is_undeposited(account: Account) -> bool:
    """Money received but not yet banked: a cash account kept under that name."""
    return account.subtype == "bank" and "undeposited" in account.name.lower()


class _Books:
    """The accounts and parties, loaded once, and the two ways of reading lines out of entries."""

    def __init__(self, db: Session, entries: list[JournalEntry]):
        self.db = db
        self.accounts = {a.id: a for a in db.scalars(select(Account))}
        self.parties = {p.id: p for p in db.scalars(select(Party))}
        self.cash_ids = {a.id for a in self.accounts.values() if a.subtype == "bank"}
        ids = [e.ref_id for e in entries if e.source == "bank" and e.ref_id]
        self.transactions = {t.id: t for t in db.scalars(select(Transaction).where(Transaction.id.in_(ids)))} if ids else {}

    def _line(self, entry: JournalEntry, line, cents: int) -> dict:
        account = self.accounts[line.account_id]
        txn = self.transactions.get(entry.ref_id) if entry.source == "bank" else None
        party = self.parties.get(line.party_id) or (self.parties.get(txn.party_id) if txn else None)
        manual = entry.source == "manual"
        return {
            "entry_id": entry.id,
            "line_id": line.id,
            "transaction_id": txn.id if txn else None,
            # An entry made by hand has no bank transaction; its lines are changed one by one.
            "manual": manual,
            # What matching needs: the whole amount of the bank transaction, and whether it
            # already holds others matched into it.
            "transaction_amount": dollars(abs(txn.amount_cents)) if txn else None,
            "matched_count": len(json.loads(txn.matched or "[]")) if txn else 0,
            # The bank and card feeds it came from: two records from one feed can't be matched.
            "feed_account_ids": sorted(feed_accounts(txn)) if txn else [],
            # What else its entry is booked to: filing a line to one of these would put the
            # same category on both sides.
            "other_account_ids": sorted({l.account_id for l in entry.lines if l.id != line.id}),
            "date": entry.date.isoformat(),
            "party": party.name if party else "",
            "party_color": (party.color or "") if party else "",
            "memo": line.description or entry.memo,
            "account_id": account.id,
            "account_name": account.name,
            "department_id": line.department_id,
            "location_id": line.location_id,
            # Who put it in the books by hand; empty when it arrived from a bank feed.
            "created_by": entry.created_by or (_entered_by(txn) if txn else ""),
            # A bank transaction can be recategorized from its category's line: the debit of
            # money going out, the credit of money coming in (an uncategorized one included, and
            # one filed to the account it came from). Every line of an entry made by hand can be.
            "editable": bool(manual or (txn and (line.debit_cents > 0) == (txn.amount_cents < 0))),
            "cents": cents,
        }

    def on_accounts(self, entries, wanted, sign=1) -> list[dict]:
        """Every line booked to one of the wanted accounts; debits count as positive when sign is 1."""
        return [self._line(e, l, sign * (l.debit_cents - l.credit_cents)) for e in entries for l in e.lines if wanted(self.accounts[l.account_id])]

    def cash_moves(self, entries) -> list[tuple[str, dict]]:
        """What each movement of cash was for: the other side of every entry that touches a bank
        account, as (operating | investing | financing, line). Money coming in is positive."""
        out = []
        for e in entries:
            if not any(l.account_id in self.cash_ids for l in e.lines):
                continue
            for l in e.lines:
                if l.account_id not in self.cash_ids:
                    out.append((activity_of(self.accounts[l.account_id]), self._line(e, l, l.credit_cents - l.debit_cents)))
        return out

    def accruals(self, entries, for_gross_burn: bool = False) -> list[dict]:
        """The lines that separate what was booked as spending and income from what moved
        through the bank: the side of each entry that is neither. Where no cash moved (an
        expense accrued, an invoice not yet paid) that is the balance sheet line it was booked
        against; where cash did move, it is whatever the cash went to or came from in running
        the business other than spending and income (a bill settled, an invoice paid). What was
        invested or raised is no part of burn. Debits are positive.

        Cash Flow's Gross Burn takes the same lines, less receivables, which it shows inside
        its Gross Income."""

        def booked(account: Account) -> bool:
            return account.type in ("expense", "revenue")

        out = []
        for e in entries:
            rest = [l for l in e.lines if l.account_id not in self.cash_ids and not booked(self.accounts[l.account_id])]
            owed = [l for l in rest if self.accounts[l.account_id].subtype == "ar"]
            if any(l.account_id in self.cash_ids for l in e.lines):
                rest = [l for l in rest if activity_of(self.accounts[l.account_id]) == "operating"]
            elif len(rest) == len(e.lines) and not (for_gross_burn and owed):
                continue  # nothing booked as spending or income, and no cash: not burn either way
            if for_gross_burn:
                rest = [l for l in rest if l not in owed]
            out += [self._line(e, l, l.debit_cents - l.credit_cents) for l in rest]
        return out


def _part(key: str, label: str, sign: str, lines: list[dict], cents: int | None = None, flip: bool = False) -> dict:
    """One term of the formula. `flip` shows money going out as positive, for terms named as spending."""
    total = sum(l["cents"] for l in lines) if cents is None else cents
    k = -1 if flip else 1
    return {
        "key": key,
        "label": label,
        "sign": sign,
        "total": dollars(k * total),
        "count": len(lines),
        "lines": [{**{f: v for f, v in l.items() if f != "cents"}, "amount": dollars(k * l["cents"])} for l in lines],
        "group_label": None,
        "range_label": None,
    }


def chart(db: Session, metric: str, start: date, end: date, lookback: int = 3) -> dict:
    if metric not in METRICS:
        raise UnknownMetric(metric)
    title, basis = METRICS[metric]
    entries = _entries(db, start, end)
    books = _Books(db, entries)
    out = {"metric": metric, "title": title, "basis": basis, "unit": "money"}

    def cash_parts() -> tuple[int, list[dict]]:
        """Bank accounts and undeposited funds: where each stands at the end of the period, and
        what moved through it during the period."""
        balance: dict[int, int] = {}
        for account_id, _, net, _ in _lines(db, None, end):
            if account_id in books.cash_ids:
                balance[account_id] = balance.get(account_id, 0) + net
        banked = {i for i in books.cash_ids if not is_undeposited(books.accounts[i])}
        waiting = books.cash_ids - banked
        parts = [
            _part("bank_accounts", "Bank Accounts", "", books.on_accounts(entries, lambda a: a.id in banked), cents=sum(balance.get(i, 0) for i in banked)),
            _part("undeposited_funds", "Undeposited Funds", "+", books.on_accounts(entries, lambda a: a.id in waiting), cents=sum(balance.get(i, 0) for i in waiting)),
        ]
        return sum(balance.values()), parts

    if metric == "TotalCash":
        total, parts = cash_parts()
        return {**out, "value": dollars(total), "components": parts}

    if metric == "GrossIncome":
        income = _part("income", "Income", "", books.on_accounts(entries, lambda a: a.type == "revenue", sign=-1))
        # What customers were billed in the period and hadn't paid by the end of it.
        owed = _part("receivables", "Receivables", "-", books.on_accounts(entries, lambda a: a.subtype == "ar"))
        return {**out, "value": round(income["total"] - owed["total"], 2), "components": [income, owed]}

    moves = books.cash_moves(entries)

    def of(kind: str, direction: int = 0) -> list[dict]:
        return [l for k, l in moves if k == kind and (direction == 0 or (l["cents"] > 0) == (direction > 0))]

    if metric == "NetBurn":
        burned = -sum(l["cents"] for k, l in moves if k == "operating")
        spend = _part("total_spend", "Total Spend", "", books.on_accounts(entries, lambda a: a.type == "expense"))
        income = _part("income", "Income", "-", books.on_accounts(entries, lambda a: a.type == "revenue", sign=-1))
        # Whatever separates what was booked from what left the bank: unpaid bills, uncollected
        # invoices, equipment bought, cards not yet paid off.
        adjustment = burned - round((spend["total"] - income["total"]) * 100)
        parts = [spend, income, _part("accrual_adjustments", "Accrual Adjustments", "+", books.accruals(entries), cents=adjustment)]
        return {**out, "value": dollars(burned), "components": parts}

    if metric == "CashSummaryChart":
        # Gross Income as on its own page: every line of income, less what is still owed. The
        # receivables are listed as they are there, so they count against the lines above them.
        earned = books.on_accounts(entries, lambda a: a.type == "revenue", sign=-1)
        owed = books.on_accounts(entries, lambda a: a.subtype == "ar")
        gross_income = _part("gross_income", "Gross Income", "", earned + owed, cents=sum(l["cents"] for l in earned) - sum(l["cents"] for l in owed))
        # What was raised and what was invested. Each line is listed the other way round from
        # its term: a loan taken reads as a negative under Financing, equipment bought as a
        # negative under Investing.
        raised, invested = of("financing"), of("investing")
        financing = _part("financing", "Financing Activities", "+", raised, cents=-sum(l["cents"] for l in raised), flip=True)
        investing = _part("investing", "Investing Activities", "-", invested, cents=-sum(l["cents"] for l in invested))
        # Gross Burn is every line of spending with every accrual adjustment, so an expense
        # booked without cash shows with the line that cancels it. It is whatever, with the
        # other three terms, comes to the change in cash.
        change = sum(l["cents"] for _, l in moves)
        cents_of = lambda part: round(part["total"] * 100)  # noqa: E731
        burned = cents_of(gross_income) + cents_of(financing) - cents_of(investing) - change
        burning = books.on_accounts(entries, lambda a: a.type == "expense") + books.accruals(entries, for_gross_burn=True)
        gross_burn = _part("gross_burn", "Gross Burn", "-", burning, cents=burned)
        return {**out, "value": dollars(change), "components": [gross_income, financing, gross_burn, investing]}

    # RunwayChart: cash on hand against the average burn of the whole months before this period
    # (three unless the Runway card was set to the last month or six).
    if lookback not in (1, 3, 6):
        lookback = 3
    total, cash = cash_parts()
    first = start.replace(day=1)
    window_start, window_end = add_months(first, -lookback), month_end(add_months(first, -1))
    recent_entries = _entries(db, window_start, window_end)
    recent = _Books(db, recent_entries).cash_moves(recent_entries)
    burn_lines = [l for k, l in recent if k == "operating"]
    average = -sum(l["cents"] for l in burn_lines) / lookback
    months = round(total / average, 1) if average > 0 else None
    cash_lines = [l for p in cash for l in p["lines"]]
    parts = [
        {"key": "total_cash", "label": "Total Cash", "sign": "", "total": dollars(total), "count": len(cash_lines), "lines": cash_lines, "group_label": None, "range_label": None},
        {
            **_part("average_net_burn", f"{lookback} month Average Net Burn", "÷", burn_lines, cents=round(-average), flip=True),
            # Its lines are the burn of those three months, so its section is headed by what they are.
            "group_label": "Net Burn",
            "range_label": window_end.strftime("%B %Y") if lookback == 1 else f"{window_start.strftime('%B')} - {window_end.strftime('%B %Y')}",
        },
    ]
    return {**out, "unit": "months", "value": months, "components": parts}
