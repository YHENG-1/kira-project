"""Review checks: the "quality checks" Kira runs for its Book and Review checklists.

Recorded from Kira' Developer Sandbox on 2026-11-12 (ListQualityCheckGroups, ReadQualityCheck,
ListActionItems, DraftQualityCheckInstruction, ReadQualityCheckDryRun):

- 22 checks in two groups, in this order, with these names, descriptions and default on/off.
- Each check's default Agent Instructions are its description plus "Looking back over the last
  **3 months**". Writing your own instruction gives a draft (rewritten as numbered rules), a
  preview of what it would flag, then "Save & Run". Kira drafts with the configured AI model when
  there is one, and otherwise with its own parser for amounts, periods, vendors and categories.
- A flagged item is a transaction, a category in a month, or a vendor/customer. It can be
  dismissed; fixing what it points at (e.g. giving a transaction a vendor) clears it.
- Unusual Spend is a z-score of a month's spend against all earlier months of that category
  ("Unusual spend in 2026-09: $0 below the $1106 prior month (z=3.8, n=21 months of history)");
  the most recent month only counts overages. Its card shows the change from the prior month.

Not observed on Kira, so chosen here: Unusual Spend needs at least 3 earlier months and uses
the sample standard deviation; the wording of reasons for checks the sandbox never flagged; and,
as Kira transactions have no attached receipts, Missing Receipt treats every expense as unreceipted.
"""
from __future__ import annotations

import json
import re
import statistics
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .ai import categorizer as ai_categorizer
from .ai import knowledge as ai_knowledge
from .ai import llm
from .ai.normalize import entity_similarity
from .db import utcnow
from .models import Account, Dimension, JournalEntry, JournalLine, Party, Setting, Transaction, User
from .periods import locked_months
from .subtypes import BY_KEY, default_detail, group_key

SETTINGS_KEY = "review_checks"
DISMISSED_KEY = "review_dismissed"
DRAFTS_KEY = "review_check_drafts"
ASSIGN_KEY = "review_assignees"
COMMENTS_KEY = "review_item_comments"
SEEN_KEY = "review_first_seen"
PREVIEW_MONTHS = 24  # Kira' dry run covered 2024-11-01 .. 2026-11-30 on 2026-11-12
DEFAULT_MONTHS = 3
MIN_HISTORY = 3
GROUP_LABELS = {
    "asset": "Assets", "liability": "Liabilities", "equity": "Equity", "revenue": "Revenue",
    "cogs": "Cost of Revenue", "opex": "Operating Expenses", "other_income": "Other Income", "other_expense": "Other Expenses",
}
TYPE_LABELS = {"asset": "Asset", "liability": "Liability", "equity": "Equity", "revenue": "Revenue", "expense": "Expense"}
MONTHS = "January February March April May June July August September October November December".split()


class CheckRefused(ValueError):
    """A request about a check that can't be done; the message is safe to show."""


@dataclass(frozen=True)
class Check:
    name: str
    type: str
    group: str
    title: str
    object_kind: str
    rule: str  # description; {t} is the check's own number
    enabled: bool
    threshold: float | None = None
    unit: str = ""  # dollars | percent | sd

    def description(self, t: float | None = None) -> str:
        return self.rule.format(t=_num(self.threshold if t is None else t))


CHECKS: list[Check] = [
    Check("uncategorized", "Uncategorized", "Book", "Uncategorized", "Transaction", "Flag transactions with uncategorized categories", True),
    Check("low_confidence_category", "LowConfidenceCategory", "Book", "Low Confidence Category", "Transaction", "Flag transactions with low-confidence category classifications", True),
    Check("missing_vendor", "MissingVendor", "Book", "Missing Vendor", "Transaction", "Flag expense transactions with no assigned vendor", True),
    Check("missing_customer", "MissingCustomer", "Book", "Missing Customer", "Transaction", "Flag income transactions with no assigned customer", True),
    Check("missing_receipt", "MissingReceipt", "Book", "Missing Receipt", "Transaction", "Flag expense transactions over **RM {t}** with no attached receipt", False, 75, "dollars"),
    Check("missing_bill", "MissingInvoice", "Book", "Missing Bill", "Transaction", "Flag AP credit transactions with no attached bill", False),
    Check("missing_department", "MissingDepartment", "Book", "Missing Department", "Transaction", "Flag transactions with no assigned department", False),
    Check("missing_location", "MissingLocation", "Book", "Missing Location", "Transaction", "Flag transactions with no assigned location", False),
    Check("unusual_spend", "UnusualSpend", "Review", "Unusual Spend", "Category", "Flag expense categories that are {t} standard deviations more or less than usual monthly spend (most recent month: overages only)", True, 3, "sd"),
    Check("negative_asset_balance", "NegativeAsset", "Review", "Negative Asset Balance", "Category", "Flag each month an asset account's balance was abnormal (negative), excluding contra accounts and clearing accounts", False),
    Check("negative_liability_balance", "NegativeLiability", "Review", "Negative Liability Balance", "Category", "Flag each month a liability account's balance was abnormal (negative), excluding discount contra accounts and clearing accounts", False),
    Check("negative_revenue", "NegativeRevenue", "Review", "Negative Revenue", "Category", "Flag each month a revenue account's balance was abnormal (negative), excluding discount and refund contra accounts", False),
    Check("non_zero_clearing", "NonZeroClearing", "Review", "Non Zero Clearing", "Category", "Flag each month a clearing account's balance was non-zero", False),
    Check("transaction_pii", "TransactionPii", "Review", "PII Detection", "LedgerTransaction", "Flag transactions whose memo or line descriptions contain Personally Identifiable Information (PII)", False),
    Check("material_expense", "MaterialExpense", "Review", "Material Expense", "Transaction", "Flag expense transactions above **{t}% of annualized total expenses** (annualized from average monthly Expenses and Other Expenses over the last 3 complete months), excluding Payroll Expenses", False, 1, "percent"),
    Check("material_asset", "MaterialAsset", "Review", "Material Asset", "Transaction", "Flag investment asset transactions above **{t}% of total assets** (average month-end assets balance over the last 3 complete months), limited to Investments", False, 0.5, "percent"),
    Check("material_liability", "MaterialLiability", "Review", "Material Liability", "Transaction", "Flag liability transactions above **{t}% of total liabilities** (average month-end liabilities balance over the last 3 complete months), limited to Short-term Debt and Convertible Notes", False, 1, "percent"),
    Check("material_equity", "MaterialEquity", "Review", "Material Equity", "Transaction", "Flag equity transactions above **{t}% of annualized total revenue** (annualized from average monthly revenue over the last 3 complete months), limited to Retained Earnings", False, 1, "percent"),
    Check("transaction_in_parent_category", "TransactionInParentCategory", "Review", "Transaction In Parent Category", "Transaction", "Flag transactions whose credit or debit category is a parent (non-leaf) category", True),
    Check("multiple_categories_vendors", "MultipleCategoriesVendors", "Review", "Multiple Categories Vendors", "Party", "Flag vendors whose transactions span more than one category over the last 3 months", True),
    Check("multiple_categories_customers", "MultipleCategoriesCustomers", "Review", "Multiple Categories Customers", "Party", "Flag customers whose transactions span more than one category over the last 3 months", False),
    Check("equity_fluctuation", "EquityFluctuation", "Review", "Equity Fluctuation", "Category", "Flag equity accounts whose month-end balance changed suddenly over the last 3 months — by more than **{t}% of the prior month's balance** and **1% of total equity** (minimum RM 10K)", False, 25, "percent"),
]
BY_NAME = {c.name: c for c in CHECKS}
GROUPS = ["Book", "Review"]


def _num(v) -> str:
    if v is None:
        return ""
    return f"{v:,.0f}" if float(v) == int(v) else f"{v:,.2f}".rstrip("0").rstrip(".")


def _money(cents: int) -> str:
    return f"RM {abs(cents) / 100:,.2f}"


def _add_months(d: date, n: int) -> date:
    m = d.month - 1 + n
    return date(d.year + m // 12, m % 12 + 1, 1)


def _month_key(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def _month_label(key: str) -> str:
    y, m = key.split("-")
    return f"{MONTHS[int(m) - 1]} {y}"


def _month_end(key: str) -> date:
    y, m = map(int, key.split("-"))
    return date.fromordinal(_add_months(date(y, m, 1), 1).toordinal() - 1)


# ---------------------------------------------------------------- stored state

def _read(db: Session, key: str, default):
    row = db.get(Setting, key)
    try:
        return json.loads(row.value) if row else default
    except ValueError:
        return default


def _write(db: Session, key: str, value) -> None:
    row = db.get(Setting, key)
    if row:
        row.value = json.dumps(value)
    else:
        db.add(Setting(key=key, value=json.dumps(value)))
    db.flush()


def _state(db: Session) -> dict:
    return _read(db, SETTINGS_KEY, {})


def _check(name: str) -> Check:
    c = BY_NAME.get(name)
    if c is None:
        raise CheckRefused("There is no such check.")
    return c


def is_enabled(db: Session, name: str) -> bool:
    s = _state(db).get(name, {})
    return bool(s.get("enabled", BY_NAME[name].enabled))


def default_params(check: Check) -> dict:
    return {
        "months": DEFAULT_MONTHS,
        "threshold": check.threshold,
        "min_amount": None,
        "max_amount": None,
        "exclude_parties": [],
        "only_parties": [],
        "exclude_categories": [],
        "only_categories": [],
        "exclude_keywords": [],
        "only_keywords": [],
        "exclude_sources": [],
        "only_sources": [],
        "direction": None,
        "max_confidence": None,
    }


def params_of(db: Session, check: Check) -> dict:
    ins = _state(db).get(check.name, {}).get("instruction")
    return {**default_params(check), **(ins or {}).get("params", {})}


def default_bullets(check: Check) -> list[str]:
    return [check.description(), f"Looking back over the last **{DEFAULT_MONTHS} months**"]


def default_text(check: Check) -> str:
    return "\n".join(f"- {b}" for b in default_bullets(check))


def check_info(db: Session, name: str) -> dict:
    c = _check(name)
    s = _state(db).get(name, {})
    ins = s.get("instruction")
    return {
        "name": c.name, "type": c.type, "group": c.group, "title": c.title, "object_kind": c.object_kind,
        # After Save & Run Kira shows its one-line summary of the instructions in place of the description.
        "description": (ins or {}).get("summary") or c.description(params_of(db, c)["threshold"]),
        "enabled": is_enabled(db, name),
        "owner": "LegalEntity" if ins or "enabled" in s else "Kira",
        "bullets": ins["bullets"] if ins else default_bullets(c),
        "instruction_text": ins["text"] if ins else default_text(c),
        "default_text": default_text(c),
        "version": ins["version"] if ins else 0,
        "custom": bool(ins),
        "last_run_at": s.get("last_run_at"),
    }


def groups(db: Session) -> list[dict]:
    return [{"name": g, "checks": [check_info(db, c.name) for c in CHECKS if c.group == g]} for g in GROUPS]


def set_enabled(db: Session, name: str, enabled: bool) -> dict:
    _check(name)
    st = _state(db)
    st.setdefault(name, {})["enabled"] = bool(enabled)
    if enabled:  # items are worked out whenever the checklist asks, so a check that is on has just run
        st[name]["last_run_at"] = utcnow().isoformat(timespec="seconds")
    _write(db, SETTINGS_KEY, st)
    return check_info(db, name)


def reset(db: Session, name: str) -> dict:
    _check(name)
    st = _state(db)
    st.get(name, {}).pop("instruction", None)
    _write(db, SETTINGS_KEY, st)
    return check_info(db, name)


def dismiss(db: Session, key: str) -> None:
    dismiss_many(db, [key])


def dismiss_many(db: Session, keys: list[str]) -> int:
    d = _read(db, DISMISSED_KEY, {})
    now = utcnow().isoformat(timespec="seconds")
    for k in keys:
        d[k] = now
    _write(db, DISMISSED_KEY, d)
    return len(keys)


def reopen_many(db: Session, keys: list[str]) -> int:
    d = _read(db, DISMISSED_KEY, {})
    reopened = 0
    for k in keys:
        if k in d:
            d.pop(k, None)
            reopened += 1
    _write(db, DISMISSED_KEY, d)
    return reopened


def assign(db: Session, keys: list[str], user_id: int | None) -> int:
    """Reassign items to a teammate (None: back to everyone's list)."""
    if user_id is not None and not db.get(User, user_id):
        raise CheckRefused("That teammate wasn't found.")
    a = _read(db, ASSIGN_KEY, {})
    for k in keys:
        if user_id is None:
            a.pop(k, None)
        else:
            a[k] = user_id
    _write(db, ASSIGN_KEY, a)
    return len(keys)


def comment(db: Session, key: str, by: str, text: str, assignee_id: int | None = None) -> dict:
    """A comment on an item that is not a transaction (a category in a month, a vendor). Comments on
    transaction items go on the transaction itself."""
    text = (text or "").strip()
    if not text:
        raise CheckRefused("Write a comment first.")
    event = {"kind": "comment", "by": by, "at": utcnow().isoformat(timespec="seconds"), "text": text}
    if assignee_id is not None:
        person = db.get(User, assignee_id)
        if not person:
            raise CheckRefused("That teammate wasn't found.")
        event["assignee"] = person.name
    c = _read(db, COMMENTS_KEY, {})
    c.setdefault(key, []).append(event)
    _write(db, COMMENTS_KEY, c)
    return event


def activity(db: Session, key: str) -> dict:
    """What the item's Comments and History tabs show."""
    seen = _read(db, SEEN_KEY, {}).get(key)
    m = re.match(r"^[a-z_]+:t(\d+)$", key)
    if m:
        t = db.get(Transaction, int(m.group(1)))
        if t:
            events = json.loads(t.activity or "[]")
            src = db.get(Account, t.source_account_id)
            history = [e for e in events if e.get("kind") != "comment"]
            if not any(e.get("kind") == "created" for e in events):
                history.insert(0, {"kind": "imported", "by": "Kira", "at": None,
                                   "text": f"Imported transaction from {src.name if src else 'a bank feed'}", "ref": f"KIRA-TXN-{t.id}"})
            return {"comments": [e for e in events if e.get("kind") == "comment"], "history": history, "transaction_id": t.id}
    check = BY_NAME.get(key.split(":")[0])
    history = [{"kind": "flagged", "by": "Kira", "at": seen, "text": f"Flagged by {check.title if check else 'a review check'}"}]
    jm = re.match(r"^[a-z_]+:j(\d+)$", key)
    if jm:
        je = db.get(JournalEntry, int(jm.group(1)))
        if je:
            history.insert(0, {"kind": "created", "by": je.created_by or "User", "at": je.date.isoformat(),
                               "text": f"Manual {je.kind or 'journal'} entry ({je.memo or 'no memo'})", "ref": f"KIRA-JE-{je.id}"})
    return {"comments": _read(db, COMMENTS_KEY, {}).get(key, []),
            "history": history,
            "transaction_id": None}


# ---------------------------------------------------------------- the books, read once per run

class _Books:
    def __init__(self, db: Session, today: date):
        self.db, self.today = db, today
        self.accounts = {a.id: a for a in db.scalars(select(Account))}
        self.parents = {a.parent_id for a in self.accounts.values() if a.parent_id}
        self.parties = {p.id: p for p in db.scalars(select(Party))}
        self._lines = None
        self._txns: dict[date, list[Transaction]] = {}
        self._manual: dict[date, list[tuple[JournalEntry, JournalLine, int]]] = {}
        from .models import Document
        self.documents: dict[int, list[dict]] = {}
        for d_id, t_id, name in db.execute(select(Document.id, Document.transaction_id, Document.filename).where(Document.transaction_id.is_not(None))):
            self.documents.setdefault(t_id, []).append({"id": d_id, "filename": name})

    def detail(self, a: Account) -> str:
        return a.detail or default_detail(a.type, a.subtype, a.name)

    def group(self, a: Account) -> str:
        return group_key(a.type, a.subtype)

    def path(self, a: Account) -> str:
        d = BY_KEY.get(self.detail(a))
        parent = self.accounts.get(a.parent_id) if a.parent_id else None
        first = parent.name if parent else (d[1] if d else "")
        return " ▸ ".join(x for x in (first, GROUP_LABELS.get(self.group(a), "")) if x)

    def txns(self, start: date) -> list[Transaction]:
        if start not in self._txns:
            q = select(Transaction).where(Transaction.date >= start, Transaction.date <= self.today).order_by(Transaction.date.desc(), Transaction.id.desc())
            self._txns[start] = list(self.db.scalars(q))
        return self._txns[start]

    def manual_txns(self, start: date) -> list[tuple[JournalEntry, JournalLine, int]]:
        """Manual pay_in/pay_out journal entries mapped to (entry, category_line, signed_cents)."""
        if start not in self._manual:
            q = (select(JournalEntry).options(selectinload(JournalEntry.lines))
                 .where(JournalEntry.source == "manual", JournalEntry.kind.in_(("pay_in", "pay_out")),
                        JournalEntry.date >= start, JournalEntry.date <= self.today)
                 .order_by(JournalEntry.date.desc(), JournalEntry.id.desc()))
            rows = []
            for e in self.db.scalars(q):
                want_debit = e.kind == "pay_out"
                side = [l for l in e.lines if (l.debit_cents > 0 if want_debit else l.credit_cents > 0)]
                non_cash = [l for l in side if (a := self.accounts.get(l.account_id)) is None or a.subtype not in ("bank", "credit_card")]
                line = (non_cash or side)[0] if (non_cash or side) else None
                if line is not None:
                    rows.append((e, line, -line.debit_cents if want_debit else line.credit_cents))
            self._manual[start] = rows
        return self._manual[start]

    def lines(self) -> list[tuple]:
        """(account_id, date, debit - credit, entry) for every journal line up to today."""
        if self._lines is None:
            q = (select(JournalLine.account_id, JournalEntry.date, JournalLine.debit_cents - JournalLine.credit_cents, JournalEntry)
                 .join(JournalEntry, JournalEntry.id == JournalLine.entry_id).where(JournalEntry.date <= self.today))
            self._lines = list(self.db.execute(q))
        return self._lines

    def monthly(self) -> dict[int, dict[str, int]]:
        """Net debit per account per month."""
        out: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        for acct, d, net, _e in self.lines():
            out[acct][_month_key(d)] += int(net)
        return out

    def month_end_balances(self, keys: list[str]) -> dict[int, dict[str, int]]:
        """Net debit balance of every account at the end of each given month."""
        monthly = self.monthly()
        out: dict[int, dict[str, int]] = {}
        for acct, by_month in monthly.items():
            run, bal, ordered = 0, {}, sorted(by_month)
            i = 0
            for k in sorted(keys):
                while i < len(ordered) and ordered[i] <= k:
                    run += by_month[ordered[i]]
                    i += 1
                bal[k] = run
            out[acct] = bal
        return out


def _window(today: date, months: int) -> date:
    return _add_months(today.replace(day=1), -int(months))


def _months(start: date, today: date) -> list[str]:
    out, d = [], start.replace(day=1)
    while d <= today:
        out.append(_month_key(d))
        d = _add_months(d, 1)
    return out


def _complete_months(today: date, n: int = 3) -> list[str]:
    first = today.replace(day=1)
    return [_month_key(_add_months(first, -i)) for i in range(n, 0, -1)]


# ---------------------------------------------------------------- items

def _txn_payload(b: _Books, t: Transaction) -> dict:
    cat = b.accounts.get(t.category_account_id) if t.category_account_id else None
    party = b.parties.get(t.party_id) if t.party_id else None
    src = b.accounts.get(t.source_account_id)
    return {
        "id": t.id, "journal_id": None, "date": t.date.isoformat(), "description": t.description or t.raw_description,
        "raw_description": t.raw_description, "memo": t.memo, "amount": t.amount_cents / 100,
        "party_id": t.party_id, "party": party.name if party else None, "party_color": party.color if party else None,
        "category_id": cat.id if cat else None, "category": cat.name if cat else None, "category_code": cat.code if cat else None,
        "category_icon": cat.icon if cat else None, "uncategorized": cat is None or cat.subtype == "suspense",
        "department_id": t.department_id, "location_id": t.location_id,
        "source": src.name if src else "", "flow": "Pay Out" if t.amount_cents < 0 else "Pay In",
        "confidence": round(t.confidence or 0, 2), "ai_source": t.ai_source, "status": t.status,
        "documents": b.documents.get(t.id, []),
    }


def _journal_payload(b: _Books, e: JournalEntry, cents: int, account_id: int, line: JournalLine | None = None) -> dict:
    a = b.accounts.get(account_id)
    party = b.parties.get(line.party_id) if line and line.party_id else None
    flow = "Pay Out" if e.kind == "pay_out" else ("Pay In" if e.kind == "pay_in" else "Journal")
    desc = (line.description if line and line.description else None) or e.memo or "Journal entry"
    return {
        "id": None, "journal_id": e.id, "date": e.date.isoformat(), "description": desc, "raw_description": desc,
        "memo": e.memo, "amount": cents / 100,
        "party_id": party.id if party else None, "party": party.name if party else None, "party_color": party.color if party else None,
        "category_id": a.id if a else None, "category": a.name if a else None, "category_code": a.code if a else None,
        "category_icon": a.icon if a else None,
        "uncategorized": (a is None or a.subtype == "suspense") if line is not None else False,
        "department_id": line.department_id if line else None, "location_id": line.location_id if line else None,
        "source": "Manual" if e.source == "manual" else "Journal", "flow": flow,
        "confidence": None, "ai_source": "manual", "status": "confirmed",
    }


def _item(check: Check, kind: str, key: str, when: date, reason: str, **extra) -> dict:
    return {"key": f"{check.name}:{key}", "check": check.name, "check_title": check.title, "group": check.group,
            "kind": kind, "date": when.isoformat(), "reason": reason, "text": extra.pop("text", ""),
            "transaction": None, "category": None, "party": None, "suggestions": [], **extra}


def _txn_item(b: _Books, check: Check, t: Transaction, reason: str, **extra) -> dict:
    return _item(check, "transaction", f"t{t.id}", t.date, reason, transaction=_txn_payload(b, t), **extra)


def _journal_item(b: _Books, check: Check, e: JournalEntry, cents: int, account_id: int, reason: str, line: JournalLine | None = None) -> dict:
    if e.source == "bank" and e.ref_id:
        t = b.db.get(Transaction, e.ref_id)
        if t:
            return _txn_item(b, check, t, reason)
    return _item(check, "transaction", f"j{e.id}", e.date, reason, transaction=_journal_payload(b, e, cents, account_id, line=line))


def _category_item(b: _Books, check: Check, a: Account, month: str, reason: str, amount: int, prior: int | None, text: str, **extra) -> dict:
    y, m = map(int, month.split("-"))
    change = None if not prior else round((amount - prior) / abs(prior) * 100, 1)
    return _item(
        check, "category", f"a{a.id}:{month}", date(y, m, 1), reason, text=text,
        category={"id": a.id, "name": a.name, "code": a.code, "icon": a.icon, "path": b.path(a),
                  "type": TYPE_LABELS.get(a.type, a.type),
                  "month": month, "prior_month": _month_key(_add_months(date(y, m, 1), -1)),
                  "amount": amount / 100, "prior_amount": None if prior is None else prior / 100, "change_pct": change,
                  "series": extra.pop("series", [])},
        **extra,
    )


def _is_expense(b: _Books, a: Account | None) -> bool:
    return a is not None and a.type == "expense"


def _run(b: _Books, check: Check, p: dict, start: date | None = None) -> list[dict]:
    start = start or _window(b.today, p["months"] or DEFAULT_MONTHS)
    txns = b.txns(start)
    acc = b.accounts
    out: list[dict] = []
    n = check.name
    manual = b.manual_txns(start)
    if n == "uncategorized":
        for t in txns:
            splits = json.loads(t.splits or "[]")
            if splits:
                if any((acc.get(sp.get("category_account_id")) is None or acc[sp.get("category_account_id")].subtype == "suspense") for sp in splits):
                    out.append(_txn_item(b, check, t, "Transaction is uncategorized"))
                continue
            a = acc.get(t.category_account_id) if t.category_account_id else None
            if a is None or a.subtype == "suspense":
                out.append(_txn_item(b, check, t, "Transaction is uncategorized"))
        for e, line, cents in manual:
            a = acc.get(line.account_id)
            if a is None or a.subtype == "suspense":
                out.append(_journal_item(b, check, e, cents, line.account_id, "Transaction is uncategorized", line=line))
    elif n == "low_confidence_category":
        conf_cap = p.get("max_confidence")
        for t in txns:
            a = acc.get(t.category_account_id) if t.category_account_id else None
            low_match = (t.status == "needs_review" and a is not None and a.subtype != "suspense")
            if conf_cap is not None and a is not None and a.subtype != "suspense" and t.status != "confirmed":
                low_match = (t.confidence or 0.0) <= float(conf_cap)
            if low_match:
                suggs = ai_categorizer.predict_alternatives(b.db, t, top_n=3)
                if not suggs:
                    suggs = [{"category_id": a.id, "category": a.name, "confidence": round(t.confidence or 0, 2)}]
                out.append(_txn_item(b, check, t, "Transaction has a low-confidence category classification", suggestions=suggs))
    elif n in ("missing_vendor", "missing_customer"):
        want_out = n == "missing_vendor"
        reason = "Expense transaction has no assigned vendor" if want_out else "Income transaction has no assigned customer"
        for t in txns:
            splits = json.loads(t.splits or "[]")
            if splits:
                needs_party = any(
                    not sp.get("party_id")
                    and (
                        (t.amount_cents < 0 and (acc.get(sp.get("category_account_id")) is None or acc[sp.get("category_account_id")].type == "expense"))
                        if want_out
                        else (t.amount_cents > 0 and (acc.get(sp.get("category_account_id")) is None or acc[sp.get("category_account_id")].type == "revenue"))
                    )
                    for sp in splits
                )
                if needs_party and not t.party_id:
                    out.append(_txn_item(b, check, t, reason))
                continue
            a = acc.get(t.category_account_id) if t.category_account_id else None
            right_kind = (t.amount_cents < 0 and (a is None or a.type == "expense")) if want_out else (t.amount_cents > 0 and (a is None or a.type == "revenue"))
            if right_kind and not t.party_id:
                out.append(_txn_item(b, check, t, reason))
        for e, line, cents in manual:
            a = acc.get(line.account_id)
            right_kind = (cents < 0 and (a is None or a.type == "expense")) if want_out else (cents > 0 and (a is None or a.type == "revenue"))
            if right_kind and not line.party_id:
                out.append(_journal_item(b, check, e, cents, line.account_id, reason, line=line))
    elif n == "missing_receipt":
        limit = round((p["threshold"] or 0) * 100)
        reason = f"Expense transaction over RM {_num(p['threshold'])} is missing a receipt"
        for t in txns:
            a = acc.get(t.category_account_id) if t.category_account_id else None
            if t.amount_cents < 0 and (a is None or a.type == "expense") and -t.amount_cents > limit and not b.documents.get(t.id):
                out.append(_txn_item(b, check, t, reason))
        for e, line, cents in manual:
            a = acc.get(line.account_id)
            if cents < 0 and (a is None or a.type == "expense") and -cents > limit:
                out.append(_journal_item(b, check, e, cents, line.account_id, reason, line=line))
    elif n == "missing_bill":
        ap = {a.id for a in acc.values() if a.subtype == "ap"}
        for a_id, d, net, e in b.lines():
            if a_id in ap and net < 0 and d >= start and e.source != "bill":
                out.append(_journal_item(b, check, e, int(net), a_id, "AP credit transaction has no attached bill"))
    elif n in ("missing_department", "missing_location"):
        attr = "department_id" if n == "missing_department" else "location_id"
        reason = f"Transaction has no assigned {'department' if attr == 'department_id' else 'location'}"
        for t in txns:
            splits = json.loads(t.splits or "[]")
            if splits:
                if getattr(t, attr) is None and any(sp.get(attr) is None for sp in splits):
                    out.append(_txn_item(b, check, t, reason))
                continue
            if getattr(t, attr) is None:
                out.append(_txn_item(b, check, t, reason))
        for e, line, cents in manual:
            if getattr(line, attr) is None:
                out.append(_journal_item(b, check, e, cents, line.account_id, reason, line=line))
    elif n == "transaction_in_parent_category":
        for t in txns:
            if t.category_account_id in b.parents:
                out.append(_txn_item(b, check, t, "Transaction is booked to a parent category"))
        for e, line, cents in manual:
            if line.account_id in b.parents:
                out.append(_journal_item(b, check, e, cents, line.account_id, "Transaction is booked to a parent category", line=line))
    elif n == "transaction_pii":
        for t in txns:
            found = _pii(" ".join(x for x in (t.raw_description, t.description, t.memo) if x))
            if found:
                out.append(_txn_item(b, check, t, f"Memo or description contains {found}"))
        for e, line, cents in manual:
            found = _pii(" ".join(x for x in (e.memo, line.description) if x))
            if found:
                out.append(_journal_item(b, check, e, cents, line.account_id, f"Memo or description contains {found}", line=line))
    elif n in ("multiple_categories_vendors", "multiple_categories_customers"):
        vendors = n.endswith("vendors")
        by_party: dict[int, list[Transaction]] = defaultdict(list)
        for t in txns:
            if t.party_id and t.category_account_id and (t.amount_cents < 0) == vendors:
                by_party[t.party_id].append(t)
        for pid, ts in by_party.items():
            cats = {t.category_account_id for t in ts}
            if len(cats) > 1:
                party = b.parties[pid]
                out.append(_item(check, "party", f"p{pid}", b.today.replace(day=1),
                                 f"Booked across {len(cats)} categories over the last {p['months']} months",
                                 party={"id": pid, "name": party.name, "color": party.color, "total": abs(sum(t.amount_cents for t in ts)) / 100,
                                        "count": len(ts), "categories": sorted(acc[c].name for c in cats if c in acc)}))
    elif n == "unusual_spend":
        out += _unusual_spend(b, check, p, start)
    elif n in ("negative_asset_balance", "negative_liability_balance", "non_zero_clearing", "equity_fluctuation"):
        out += _balances_check(b, check, p, start)
    elif n == "negative_revenue":
        monthly = b.monthly()
        for a in acc.values():
            if a.type != "revenue" or b.detail(a) == "refunds_discounts":
                continue
            for k in _months(start, b.today):
                credit = -monthly.get(a.id, {}).get(k, 0)
                if credit < 0:
                    out.append(_category_item(b, check, a, k, "Negative revenue in the month", credit, None,
                                              f"{a.name} had negative revenue of {_money(credit)} in {_month_label(k)}."))
    elif n.startswith("material_"):
        out += _material(b, check, p, start)
    # "New and existing transactions in unlocked periods will be flagged" (Kira' Enable dialog).
    locked = locked_months(b.db)
    return [i for i in out if _passes(b, i, p) and i["date"][:7] not in locked]


def _passes(b: _Books, item: dict, p: dict) -> bool:
    t = item.get("transaction")
    party = (t or {}).get("party") or (item.get("party") or {}).get("name")
    cat = (t or {}).get("category") or (item.get("category") or {}).get("name")
    low = lambda xs: {x.lower() for x in xs}  # noqa: E731
    if party and party.lower() in low(p["exclude_parties"]):
        return False
    if p["only_parties"] and (not party or party.lower() not in low(p["only_parties"])):
        return False
    if cat and cat.lower() in low(p["exclude_categories"]):
        return False
    if p["only_categories"] and (not cat or cat.lower() not in low(p["only_categories"])):
        return False
    amount = abs((t or {}).get("amount") or (item.get("category") or {}).get("amount") or (item.get("party") or {}).get("total") or 0)
    if p["min_amount"] is not None and amount <= p["min_amount"]:
        return False
    if p["max_amount"] is not None and amount >= p["max_amount"]:
        return False
    if t is not None:
        src = (t.get("source") or "").lower()
        if src and src in low(p.get("exclude_sources") or []):
            return False
        if (p.get("only_sources") or []) and (not src or src not in low(p["only_sources"])):
            return False
        direction = p.get("direction")
        if direction == "outflow" and float(t.get("amount") or 0) >= 0:
            return False
        if direction == "inflow" and float(t.get("amount") or 0) <= 0:
            return False
        hay = " ".join(str(t.get(k) or "") for k in ("description", "raw_description", "memo")).lower()
        for kw in p.get("exclude_keywords") or []:
            if kw.lower() in hay:
                return False
        if (p.get("only_keywords") or []) and not any(kw.lower() in hay for kw in p["only_keywords"]):
            return False
    return True


_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_SSN = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
_PHONE = re.compile(r"(?:\(\d{3}\)\s?|\b\d{3}[-.\s])\d{3}[-.\s]\d{4}\b")
_CARD = re.compile(r"\b(?:\d[ -]?){13,19}\b")


def _luhn(digits: str) -> bool:
    total, alt = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if alt:
            d = d * 2 - 9 if d > 4 else d * 2
        total, alt = total + d, not alt
    return total % 10 == 0


# A merchant's own contact details in a card descriptor ("ZOOM.US 888-799-9666", "CC@GOOGLE.COM")
# are business information, not personal: toll-free numbers and role mailboxes are left alone.
_TOLL_FREE = ("800", "833", "844", "855", "866", "877", "888")
_ROLE_MAILBOX = re.compile(r"^(cc|billing|bill|invoice|invoices|receipts?|support|help|info|noreply|no-reply|payments?|accounts?|sales|orders?|service|admin)$")


def _pii(text: str) -> str | None:
    for m in _EMAIL.finditer(text):
        if not _ROLE_MAILBOX.match(m.group().split("@")[0].lower()):
            return "an email address"
    if _SSN.search(text):
        return "a Social Security number"
    for m in _CARD.finditer(text):
        digits = re.sub(r"\D", "", m.group())
        if 13 <= len(digits) <= 19 and _luhn(digits):
            return "a card number"
    for m in _PHONE.finditer(text):
        if re.sub(r"\D", "", m.group())[:3] not in _TOLL_FREE:
            return "a phone number"
    return None


def _unusual_spend(b: _Books, check: Check, p: dict, start: date) -> list[dict]:
    monthly, out = b.monthly(), []
    latest = _month_key(b.today)
    z_limit = float(p["threshold"] or 3)
    for a in b.accounts.values():
        if a.type != "expense" or a.subtype == "suspense" or a.id not in monthly:
            continue
        spend = monthly[a.id]
        first = min(spend)
        all_months = _months(date(int(first[:4]), int(first[5:]), 1), b.today)
        for i, k in enumerate(all_months):
            if k < _month_key(start):
                continue
            history = [spend.get(h, 0) for h in all_months[:i]]
            if len(history) < MIN_HISTORY:
                continue
            mean, sd = statistics.mean(history), statistics.stdev(history)
            if sd == 0:
                continue
            x = spend.get(k, 0)
            z = (x - mean) / sd
            if abs(z) < z_limit or (k == latest and z < 0):
                continue
            prior = history[-1]
            up = x >= prior
            pct = abs(round((x - prior) / prior * 100)) if prior else None
            text = (f"There was a {pct}% {'increase' if up else 'decrease'} in {a.name} spend from "
                    f"{_month_label(all_months[i - 1])} to {_month_label(k)}.") if pct is not None else f"{a.name} spend was {_money(x)} in {_month_label(k)}."
            out.append(_category_item(
                b, check, a, k, f"Significant {'increase' if up else 'decrease'} month over month", x, prior, text,
                note=f"Unusual spend in {k}: RM {x / 100:,.0f} {'above' if up else 'below'} the RM {prior / 100:,.0f} prior month (z={abs(z):.1f}, n={len(history)} months of history)",
                series=[spend.get(h, 0) / 100 for h in all_months[max(0, i - 11):i + 1]],
            ))
    return out


def _balances_check(b: _Books, check: Check, p: dict, start: date) -> list[dict]:
    keys = _months(start, b.today)
    prior_key = _month_key(_add_months(start, -1))
    bal = b.month_end_balances([prior_key] + keys)
    out = []
    n = check.name
    for a in b.accounts.values():
        detail = b.detail(a)
        by = bal.get(a.id)
        if not by:
            continue
        sign = 1 if a.type in ("asset", "expense") else -1
        if n == "negative_asset_balance" and (a.type != "asset" or detail == "asset_clearing"):
            continue
        if n == "negative_liability_balance" and (a.type != "liability" or detail == "liability_clearing"):
            continue
        if n == "non_zero_clearing" and detail not in ("asset_clearing", "liability_clearing"):
            continue
        if n == "equity_fluctuation" and a.type != "equity":
            continue
        for i, k in enumerate(keys):
            value = by[k] * sign
            prev = by[([prior_key] + keys)[i]] * sign
            if n in ("negative_asset_balance", "negative_liability_balance") and value < 0:
                out.append(_category_item(b, check, a, k, "Negative balance at month end", value, prev,
                                          f"{a.name} had a balance of -{_money(value)} at the end of {_month_label(k)}."))
            elif n == "non_zero_clearing" and value != 0:
                out.append(_category_item(b, check, a, k, "Clearing account not cleared", value, prev,
                                          f"{a.name} had a balance of {_money(value)} at the end of {_month_label(k)}."))
            elif n == "equity_fluctuation":
                change = value - prev
                total_equity = sum(-bal[x.id][k] for x in b.accounts.values() if x.type == "equity" and x.id in bal)
                pct = float(p["threshold"] or 25)
                if prev and abs(change) > abs(prev) * pct / 100 and abs(change) > abs(total_equity) / 100 and abs(change) >= 1_000_000:
                    out.append(_category_item(b, check, a, k, "Sudden change in month-end balance", value, prev,
                                              f"{a.name} changed by {_money(change)} ({abs(round(change / prev * 100))}%) from {_month_label(([prior_key] + keys)[i])} to {_month_label(k)}."))
    return out


def _material(b: _Books, check: Check, p: dict, start: date) -> list[dict]:
    complete = _complete_months(b.today)
    monthly = b.monthly()
    acc = b.accounts
    pct = float(p["threshold"] or 0) / 100
    n = check.name
    if n == "material_expense":
        groups_ = ("opex", "other_expense")
        base = sum(monthly.get(a.id, {}).get(k, 0) for a in acc.values() if a.type == "expense" and b.group(a) in groups_ for k in complete) / 3 * 12
        targets = {a.id for a in acc.values() if a.type == "expense" and b.group(a) in groups_ and b.detail(a) != "payroll_expenses" and a.subtype != "suspense"}
        what = f"Expense transaction above {_num(p['threshold'])}% of annualized total expenses"
    elif n == "material_equity":
        base = -sum(monthly.get(a.id, {}).get(k, 0) for a in acc.values() if a.type == "revenue" for k in complete) / 3 * 12
        targets = {a.id for a in acc.values() if b.detail(a) == "retained_earnings"}
        what = f"Equity transaction above {_num(p['threshold'])}% of annualized total revenue"
    else:
        kind = "asset" if n == "material_asset" else "liability"
        bal = b.month_end_balances(complete)
        sign = 1 if kind == "asset" else -1
        base = sum(bal[a.id][k] * sign for a in acc.values() if a.type == kind and a.id in bal for k in complete) / 3
        wanted = ("investments",) if kind == "asset" else ("short_term_debt", "convertible_notes")
        targets = {a.id for a in acc.values() if b.detail(a) in wanted}
        what = f"{'Investment asset' if kind == 'asset' else 'Liability'} transaction above {_num(p['threshold'])}% of total {kind}s"
    limit = abs(base) * pct
    out = []
    if not targets or limit <= 0:
        return out
    for a_id, d, net, e in b.lines():
        if a_id in targets and d >= start and abs(net) > limit:
            out.append(_journal_item(b, check, e, int(net), a_id, what))
    return out


def run(db: Session, today: date, name: str, params: dict | None = None) -> list[dict]:
    check = _check(name)
    b = _Books(db, today)
    return _run(b, check, params or params_of(db, check))


def items(db: Session, today: date, group: str | None = None, include_dismissed: bool = False) -> list[dict]:
    """Every open item of the enabled checks (in Kira' check order, newest first within a check)."""
    dismissed = _read(db, DISMISSED_KEY, {})
    assignees = _read(db, ASSIGN_KEY, {})
    first_seen = _read(db, SEEN_KEY, {})
    b = _Books(db, today)
    st = _state(db)
    out = []
    now = utcnow().isoformat(timespec="seconds")
    for c in CHECKS:
        if group and c.group != group:
            continue
        # Kira shows "Items refreshed N min. ago" on switched-off checks too: every check runs.
        st.setdefault(c.name, {})["last_run_at"] = now
        if not is_enabled(db, c.name):
            continue
        found = _run(b, c, params_of(db, c))
        seen = set()
        for i in sorted(found, key=lambda i: i["date"], reverse=True):
            is_dismissed = i["key"] in dismissed
            if (is_dismissed and not include_dismissed) or i["key"] in seen:
                continue
            seen.add(i["key"])
            i["assignee_id"] = assignees.get(i["key"])
            i["first_seen"] = first_seen.setdefault(i["key"], now)
            i["dismissed_at"] = dismissed.get(i["key"]) if is_dismissed else None
            out.append(i)
    _write(db, SETTINGS_KEY, st)
    _write(db, SEEN_KEY, first_seen)
    return out


def counts(db: Session, today: date) -> dict[str, int]:
    all_ = items(db, today)
    return {g: sum(1 for i in all_ if i["group"] == g) for g in GROUPS}


# ---------------------------------------------------------------- instructions

_AMOUNT = r"\$?\s*([\d][\d,]*(?:\.\d+)?)\s*(k|K|thousand)?"
_OVER = re.compile(r"(?:over|above|more than|greater than|exceeding|at least|bigger than|>=?)\s*" + _AMOUNT)
_UNDER = re.compile(r"(?:under|below|less than|smaller than|<=?)\s*" + _AMOUNT)
_OR_LESS = re.compile(_AMOUNT + r"\s*or (less|more|under|over|below|above)")
_MONTHS_RE = re.compile(r"(?:last|past|previous)\s+(\d+)\s+months?")
_QUARTERS_RE = re.compile(r"(?:last|past|previous)\s+(\d+)\s+quarters?")
_DAYS_RE = re.compile(r"(?:last|past|previous)\s+(\d+)\s+days?")
_CONF_BELOW_RE = re.compile(r"(?:confidence|score)\s*(?:below|under|less than|<)\s*(\d{1,3})\s*%?")
_KEYWORD_RE = re.compile(r"(?:containing|mentioning|with keyword|matching|memo includes?)\s+[\"']?([a-z0-9 &_-]{2,40})[\"']?")
_PERCENT = re.compile(r"(\d+(?:\.\d+)?)\s*%")
_SD = re.compile(r"(\d+(?:\.\d+)?)\s*(?:standard deviations?|std\.?|sd|sigma)")
_NEG = re.compile(r"\b(ignore|ignoring|exclude|excluding|except|skip|don't flag|do not flag|other than|not from|leave out|without)\b")
_ONLY = re.compile(r"\bonly\b")


def _amount(m) -> float:
    v = float(m.group(1).replace(",", ""))
    return v * 1000 if m.group(2) else v


def _names_in(text: str, names: list[str]) -> list[str]:
    found = []
    for name in sorted(names, key=len, reverse=True):
        pat = r"(?<![\w])@?" + re.escape(name.lower()) + r"(?![\w])"
        if re.search(pat, text) and not any(name.lower() in f.lower() for f in found):
            found.append(name)
    if not found:
        # Merchant graph alias resolution (e.g. "AWS" -> "Amazon Web Services")
        hit = ai_knowledge.lookup_rich(text)
        if hit and hit.canonical_name:
            for name in names:
                if name.lower() == hit.canonical_name.lower():
                    found.append(name)
                    break
        # @mention fuzzy match
        for m in re.finditer(r"@([a-z0-9 &._'-]{2,40})", text):
            cand = m.group(1).strip()
            best = max(((entity_similarity(cand, n), n) for n in names), default=(0.0, ""))
            if best[0] >= 0.72 and best[1] not in found:
                found.append(best[1])
    return found


def _strip_md(text: str) -> str:
    return re.sub(r"[*_`]", "", text)


def _clauses(text: str) -> list[str]:
    parts = re.split(
        r"[.;\n]|,\s*(?:and|but)\s+|,\s*(?=(?:ignore|ignoring|exclude|excluding|except|skip|only|don't|do not|leave|flag|without)\b)|\s+and\s+(?=(?:ignore|ignoring|exclude|excluding|skip|only|don't|do not|leave)\b)",
        text,
    )
    return [p.strip(" -•\t") for p in parts if p.strip(" -•\t")]


def parse_instruction(db: Session, check: Check, text: str) -> tuple[dict, list[str], list[str]]:
    """Kira's own reading of an instruction: (params, bullets, reasons it was refused)."""
    raw = _strip_md(text or "").strip()
    low = raw.lower()
    p = default_params(check)
    if not low:
        return p, [], ["Write an instruction for this check first."]
    if low == _strip_md(default_text(check)).lower().strip():
        return p, default_bullets(check), []
    understood = False
    party_names = [x.name for x in db.scalars(select(Party))]
    all_accts = list(db.scalars(select(Account).where(Account.active.is_(True))))
    source_names = [a.name for a in all_accts if a.subtype in ("bank", "credit_card")]
    cat_names = [a.name for a in all_accts if a.subtype not in ("bank", "credit_card")]
    m = _MONTHS_RE.search(low)
    if m:
        p["months"] = max(1, min(24, int(m.group(1))))
        understood = understood or p["months"] != DEFAULT_MONTHS
    elif _QUARTERS_RE.search(low):
        p["months"] = max(1, min(24, int(_QUARTERS_RE.search(low).group(1)) * 3))
        understood = True
    elif _DAYS_RE.search(low):
        p["months"] = max(1, min(24, round(int(_DAYS_RE.search(low).group(1)) / 30)))
        understood = True
    elif re.search(r"\b(last|past)\s+year\b|\b12\s+months\b", low):
        p["months"] = 12
        understood = True
    elif re.search(r"\byear to date\b|\bytd\b", low):
        p["months"] = max(1, date.today().month)
        understood = True
    if check.name == "low_confidence_category" and _CONF_BELOW_RE.search(low):
        pct_v = float(_CONF_BELOW_RE.search(low).group(1))
        p["max_confidence"] = round(pct_v / 100.0 if pct_v > 1 else pct_v, 2)
        understood = True
    if check.unit == "percent" and _PERCENT.search(low):
        p["threshold"] = float(_PERCENT.search(low).group(1))
    if check.unit == "sd" and _SD.search(low):
        p["threshold"] = float(_SD.search(low).group(1))
    for clause in _clauses(low):
        neg, only = bool(_NEG.search(clause)), bool(_ONLY.search(clause)) and not _NEG.search(clause)
        parties = _names_in(clause, party_names)
        sources = _names_in(clause, source_names)
        cats = _names_in(clause, cat_names)
        if neg:
            p["exclude_parties"] += [x for x in parties if x not in p["exclude_parties"]]
            p["exclude_sources"] += [x for x in sources if x not in p["exclude_sources"]]
            p["exclude_categories"] += [x for x in cats if x not in p["exclude_categories"]]
        elif only:
            p["only_parties"] += [x for x in parties if x not in p["only_parties"]]
            p["only_sources"] += [x for x in sources if x not in p["only_sources"]]
            p["only_categories"] += [x for x in cats if x not in p["only_categories"]]
        kw_m = _KEYWORD_RE.search(clause)
        if kw_m:
            kw = kw_m.group(1).strip()
            if neg and kw not in p["exclude_keywords"]:
                p["exclude_keywords"].append(kw)
            elif not neg and kw not in p["only_keywords"]:
                p["only_keywords"].append(kw)
        if only and re.search(r"\b(outflows?|payments?\s+out|debits?)\b", clause):
            p["direction"] = "outflow"
        elif only and re.search(r"\b(inflows?|deposits?|credits?|income)\b", clause):
            p["direction"] = "inflow"
        over, under, or_less = _OVER.search(clause), _UNDER.search(clause), _OR_LESS.search(clause)
        if or_less:
            v = _amount(or_less)
            if or_less.group(3) in ("less", "under", "below") and (neg or "not" in clause):
                p["min_amount"] = v if check.unit != "dollars" else None
                if check.unit == "dollars":
                    p["threshold"] = v
            elif or_less.group(3) in ("more", "over", "above"):
                p["max_amount" if neg else "min_amount"] = v
        if over and not or_less:
            v = _amount(over)
            if check.unit == "dollars" and not neg:
                p["threshold"] = v
            elif neg:
                p["max_amount"] = v
            else:
                p["min_amount"] = v
        if under and not or_less:
            v = _amount(under)
            p["min_amount" if neg else "max_amount"] = v
    if p["threshold"] != check.threshold:
        understood = True
    for k in (
        "min_amount", "max_amount", "exclude_parties", "only_parties",
        "exclude_categories", "only_categories", "exclude_sources", "only_sources",
        "exclude_keywords", "only_keywords", "direction", "max_confidence",
    ):
        if p[k]:
            understood = True
    if not understood:
        return p, kept_bullets(check, p) + [not_applied(check, raw)], []
    return p, bullets_for(check, p), []


# What each check "still only reviews", in the words of Kira' drafts ("...so this check still only reviews
# missing receipts for expense transactions of **$75** or more").
REVIEWS = {
    "uncategorized": "transactions with uncategorized categories",
    "low_confidence_category": "transactions with low-confidence category classifications",
    "missing_vendor": "expense transactions with no assigned vendor",
    "missing_customer": "income transactions with no assigned customer",
    "missing_receipt": "missing receipts for expense transactions of **RM {t}** or more",
    "missing_bill": "AP credit transactions with no attached bill",
    "missing_department": "transactions with no assigned department",
    "missing_location": "transactions with no assigned location",
    "unusual_spend": "expense categories that are **{t}** standard deviations more or less than usual monthly spend",
    "negative_asset_balance": "asset accounts whose month-end balance was negative",
    "negative_liability_balance": "liability accounts whose month-end balance was negative",
    "negative_revenue": "revenue accounts whose month-end balance was negative",
    "non_zero_clearing": "clearing accounts whose month-end balance was not zero",
    "transaction_pii": "transactions whose memo or line descriptions contain personal information",
    "material_expense": "expense transactions above **{t}%** of annualized total expenses",
    "material_asset": "investment asset transactions above **{t}%** of total assets",
    "material_liability": "liability transactions above **{t}%** of total liabilities",
    "material_equity": "equity transactions above **{t}%** of annualized total revenue",
    "transaction_in_parent_category": "transactions booked to a parent category",
    "multiple_categories_vendors": "vendors whose transactions span more than one category",
    "multiple_categories_customers": "customers whose transactions span more than one category",
    "equity_fluctuation": "equity accounts whose month-end balance changed suddenly",
}
_POLITE = re.compile(r"^(?:please|kindly|can you|could you|would you|i want you to|i'd like you to|i would like you to|you should|try to)\s+", re.I)


def _gerund(text: str) -> str:
    """'Please make the coffee taste better on Mondays' -> 'making the coffee taste better on Mondays'."""
    t = re.sub(r"\s+", " ", _strip_md(text)).strip().rstrip(".!?")
    while _POLITE.match(t):
        t = _POLITE.sub("", t, count=1)
    neg = re.match(r"^(?:don't|do not|never)\s+", t, re.I)
    if neg:
        t = t[neg.end():]
    words = t.split(" ")
    if not words or not words[0]:
        return t
    w = words[0].lower()
    if not w.endswith("ing"):
        if w.endswith("ie"):
            w = w[:-2] + "ying"
        elif w.endswith("e") and not w.endswith(("ee", "ye", "oe")):
            w = w[:-1] + "ing"
        elif len(w) <= 4 and len(w) >= 3 and w[-1] not in "aeiouwxy" and w[-2] in "aeiou" and w[-3] not in "aeiou":
            w = w + w[-1] + "ing"
        else:
            w = w + "ing"
    return ("not " if neg else "") + " ".join([w] + words[1:])


def not_applied(check: Check, text: str) -> str:
    """Kira never refuses an instruction: it keeps the check as it is and says so as the last rule:
    "The request about improving coffee on Mondays could not be applied, so this check still only reviews
    missing receipts for expense transactions of **$75** or more." """
    does = REVIEWS.get(check.name, _strip_md(check.description())).format(t=_num(check.threshold))
    return f"The request about {_gerund(text)} could not be applied, so this check still only reviews {does}."


def summary_for(check: Check, p: dict) -> str:
    """The one line shown under the title after Save & Run, e.g. "Flag expense transactions over $250
    with no attached receipt, excluding Gusto." (Kira)."""
    extras = []
    excluded = p["exclude_parties"] + p["exclude_categories"]
    if excluded:
        extras.append("excluding " + (", ".join(excluded[:-1]) + " and " + excluded[-1] if len(excluded) > 1 else excluded[0]))
    only = p["only_parties"] + p["only_categories"]
    if only:
        extras.append("only for " + ", ".join(only))
    if p["min_amount"] is not None:
        extras.append(f"over RM {_num(p['min_amount'])}")
    if p["max_amount"] is not None:
        extras.append(f"under RM {_num(p['max_amount'])}")
    if p["months"] != DEFAULT_MONTHS:
        extras.append(f"looking back over the last {p['months']} months")
    base = _strip_md(check.description(p["threshold"]))
    return base + (", " + ", ".join(extras) if extras else "") + "."


def kept_bullets(check: Check, p: dict) -> list[str]:
    """The rules a draft restates when it changes nothing (Kira' draft for Missing Receipt)."""
    if check.name == "missing_receipt":
        t = _num(p["threshold"])
        return [f"Looking back over the last **{p['months']} months**",
                f"Flag expense transactions of **RM {t}** or more when no receipt is attached.",
                f"Allow expense transactions of **RM {t}** or more when a receipt is attached."]
    return bullets_for(check, p)


def bullets_for(check: Check, p: dict) -> list[str]:
    out = [f"Looking back over the last **{p['months']} months**"]
    # Vendors and categories are mentions (**@Name**), shown as chips, as Kira shows them.
    out += [f"Exclude transactions from **@{x}**" for x in p["exclude_parties"]]
    out += [f"Exclude transactions in **@{x}**" for x in p["exclude_categories"]]
    out += [f"Exclude transactions from account **@{x}**" for x in p.get("exclude_sources") or []]
    out += [f"Only flag transactions from **@{x}**" for x in p["only_parties"]]
    out += [f"Only flag transactions in **@{x}**" for x in p["only_categories"]]
    out += [f"Only flag transactions from account **@{x}**" for x in p.get("only_sources") or []]
    out += [f"Exclude transactions containing **{x}**" for x in p.get("exclude_keywords") or []]
    out += [f"Only flag transactions containing **{x}**" for x in p.get("only_keywords") or []]
    if p.get("direction"):
        out.append(f"Only flag **{p['direction']}** transactions")
    if p.get("max_confidence") is not None:
        out.append(f"Flag transactions with AI confidence below **{round(float(p['max_confidence']) * 100)}%**")
    if check.name == "missing_receipt" and p["threshold"] != check.threshold:
        # Kira' draft for "Only flag expense transactions over $500 with no attached receipt...".
        t = _num(p["threshold"])
        out += [f"Flag expense transactions over **RM {t}** that do not have an attached receipt",
                f"Do not flag expense transactions of **RM {t}** or less",
                "Do not flag expense transactions that already have an attached receipt"]
    else:
        out.append(check.description(p["threshold"]))
        if check.unit == "dollars" and p["threshold"] != check.threshold:
            out.append(f"Do not flag expense transactions of **RM {_num(p['threshold'])}** or less")
    if p["min_amount"] is not None:
        out.append(f"Only flag amounts over **RM {_num(p['min_amount'])}**")
    if p["max_amount"] is not None:
        out.append(f"Only flag amounts under **RM {_num(p['max_amount'])}**")
    return out


def _llm_draft(db: Session, check: Check, text: str) -> tuple[dict, list[str], list[str]] | None:
    if not llm.provider():
        return None
    parties = [x.name for x in db.scalars(select(Party))][:300]
    cats = [a.name for a in db.scalars(select(Account).where(Account.active.is_(True)))]
    prompt = json.dumps({
        "task": "Turn the user's instruction for a bookkeeping review check into parameters and short numbered rules.",
        "check": {"title": check.title, "description": check.description(), "threshold_unit": check.unit or None, "default_threshold": check.threshold},
        "instruction": text,
        "vendors_and_customers": parties,
        "categories": cats,
        "answer_format": {
            "blocked": "null, or a list of reasons when the instruction can't be applied to this check",
            "params": {"months": "int 1-24", "threshold": "number or null (the check's own number, same unit)", "min_amount": "dollars or null",
                       "max_amount": "dollars or null", "exclude_parties": "names from the list", "only_parties": "names from the list",
                       "exclude_categories": "names from the list", "only_categories": "names from the list"},
            "bullets": "short rules, first 'Looking back over the last **N months**', values in **bold**, vendors and categories as **@Name**",
        },
        "examples_of_good_drafts": [
            {"instruction": "Only flag expense transactions over $500 with no attached receipt, and ignore Gusto",
             "bullets": ["Looking back over the last **3 months**", "Exclude transactions from **@Gusto**",
                         "Flag expense transactions over **$500** that do not have an attached receipt",
                         "Do not flag expense transactions of **$500** or less",
                         "Do not flag expense transactions that already have an attached receipt"]},
            {"instruction": "Please make the coffee taste better on Mondays",
             "bullets": ["Looking back over the last **3 months**", "Flag expense transactions of **$75** or more when no receipt is attached.",
                         "Allow expense transactions of **$75** or more when a receipt is attached.",
                         "The request about improving coffee on Mondays could not be applied, so this check still only reviews missing receipts for expense transactions of **$75** or more."],
             "note": "never refuse: keep the check and explain what could not be applied as the last rule; leave blocked null"},
        ],
    })
    out = llm.complete_json(prompt, "You configure review checks in an accounting app. Answer with JSON only.")
    if not isinstance(out, dict):
        return None
    if out.get("blocked"):
        p = default_params(check)
        return p, kept_bullets(check, p) + [not_applied(check, text)], []
    raw = out.get("params") or {}
    p = default_params(check)
    try:
        p["months"] = max(1, min(24, int(raw.get("months") or DEFAULT_MONTHS)))
        for k in ("threshold", "min_amount", "max_amount"):
            if raw.get(k) is not None:
                p[k] = float(raw[k])
        known_p, known_c = {x.lower(): x for x in parties}, {x.lower(): x for x in cats}
        for k, known in (("exclude_parties", known_p), ("only_parties", known_p), ("exclude_categories", known_c), ("only_categories", known_c)):
            p[k] = [known[str(x).lower()] for x in raw.get(k) or [] if str(x).lower() in known]
    except (TypeError, ValueError):
        return None
    if check.threshold is None:
        p["threshold"] = None
    bullets = [str(x) for x in out.get("bullets") or []][:10] or bullets_for(check, p)
    return p, bullets, []


def draft(db: Session, today: date, name: str, text: str) -> dict:
    check = _check(name)
    made = _llm_draft(db, check, text) or parse_instruction(db, check, text)
    params, bullets, blocked = made
    did = uuid.uuid4().hex
    # Kira' preview ("N items were flagged") covers two years up to the end of this month.
    month_end = date.fromordinal(_add_months(today.replace(day=1), 1).toordinal() - 1)
    preview_start = _add_months(today.replace(day=1), -PREVIEW_MONTHS)
    preview = [] if blocked else _run(_Books(db, month_end), check, params, start=preview_start)
    drafts = _read(db, DRAFTS_KEY, {})
    drafts = dict(list(drafts.items())[-19:])
    drafts[did] = {"check": name, "text": text, "params": params, "bullets": bullets, "blocked": blocked}
    _write(db, DRAFTS_KEY, drafts)
    return {"id": did, "check": name, "blocked": blocked, "bullets": bullets, "params": params,
            "flagged_count": len(preview), "preview": sorted(preview, key=lambda i: i["date"], reverse=True)[:20],
            "start": preview_start.isoformat(), "end": month_end.isoformat(),
            "by": "ai" if llm.provider() and not blocked else "kira"}


def save_draft(db: Session, name: str, draft_id: str) -> dict:
    _check(name)
    drafts = _read(db, DRAFTS_KEY, {})
    d = drafts.get(draft_id)
    if not d or d["check"] != name:
        raise CheckRefused("That draft has expired. Preview the instruction again.")
    if d.get("blocked"):
        raise CheckRefused("That instruction cannot be applied to this check.")
    st = _state(db)
    old = st.get(name, {}).get("instruction") or {}
    st.setdefault(name, {})["instruction"] = {"text": d["text"], "params": d["params"], "bullets": d["bullets"],
                                             "summary": summary_for(_check(name), d["params"]),
                                             "version": int(old.get("version", 0)) + 1,
                                             "updated_at": utcnow().isoformat(timespec="seconds")}
    st[name]["last_run_at"] = st[name]["instruction"]["updated_at"]  # Save & Run
    _write(db, SETTINGS_KEY, st)
    drafts.pop(draft_id, None)
    _write(db, DRAFTS_KEY, drafts)
    return check_info(db, name)
