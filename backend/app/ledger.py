"""Double-entry posting engine and balance queries."""
import json
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Account, JournalEntry, JournalLine, Transaction

SUSPENSE_EXPENSE = "6999"
SUSPENSE_INCOME = "4999"


class LedgerError(ValueError):
    pass


def dollars(cents: int | None) -> float:
    return round((cents or 0) / 100, 2)


def suspense_account(db: Session, outflow: bool) -> Account:
    """Where money waits for a category: Uncategorized Expense (money out) or Uncategorized Income (money in).
    Found by kind, so any chart works (Kira's 6999/4999, Kira' 69999/49999, or an imported one)."""
    kind = "expense" if outflow else "revenue"
    acct = db.scalar(select(Account).where(Account.subtype == "suspense", Account.type == kind).order_by(Account.id))
    return acct or account_by_code(db, SUSPENSE_EXPENSE if outflow else SUSPENSE_INCOME)


def account_by_code(db: Session, code: str) -> Account:
    acct = db.scalar(select(Account).where(Account.code == code))
    if not acct:
        raise LedgerError(f"Unknown account code {code}")
    return acct


def post_entry(db: Session, when: date, memo: str, source: str, lines, ref_id: int | None = None) -> JournalEntry:
    """lines: iterable of (account_id, debit_cents, credit_cents, party_id|None)."""
    lines = [l for l in lines if l[1] or l[2]]
    dr = sum(l[1] for l in lines)
    cr = sum(l[2] for l in lines)
    if dr != cr:
        raise LedgerError(f"Unbalanced entry: debits {dr} != credits {cr}")
    if dr == 0:
        raise LedgerError("Entry has no amounts")
    je = JournalEntry(date=when, memo=memo[:300], source=source, ref_id=ref_id)
    for acct_id, d, c, party_id in lines:
        je.lines.append(JournalLine(account_id=acct_id, debit_cents=d, credit_cents=c, party_id=party_id))
    db.add(je)
    db.flush()
    return je


SAME_ACCOUNT = "same_account"


def same_account_ok(txn: Transaction) -> bool:
    """Someone chose to file this transaction to the very account it came from."""
    return SAME_ACCOUNT in (txn.flags or "").split(",")


def set_same_account(txn: Transaction, on: bool) -> None:
    flags = [f for f in (txn.flags or "").split(",") if f and f != SAME_ACCOUNT]
    txn.flags = ",".join(flags + [SAME_ACCOUNT] if on else flags)


def feed_accounts(txn: Transaction) -> set[int]:
    """The bank and card accounts whose feeds this record came from: its own, unless it was
    entered by hand, and those of whatever has been matched into it. Two records from the same
    feed are two movements of money, never one seen twice, so they can't be matched."""

    def one(activity: str | None, source_account_id: int | None) -> set[int]:
        events = json.loads(activity or "[]")
        if not source_account_id or any(e.get("kind") == "created" for e in events):
            return set()
        # An account's CSV imports are a source of their own, apart from its bank feed: Kira (2026-11-12)
        # merged a CSV row into the same account's feed record, but never one import's row into another's.
        # They are told apart by sign: the feed is the account's id, its imports minus the id.
        if any(e.get("kind") == "imported" for e in events):
            return {-source_account_id}
        return {source_account_id}

    out = one(txn.activity, txn.source_account_id)
    for copy in json.loads(txn.matched or "[]"):
        out |= one(copy.get("activity"), copy.get("source_account_id"))
    return out


def delete_entry(db: Session, entry_id: int | None):
    if entry_id:
        je = db.get(JournalEntry, entry_id)
        if je:
            db.delete(je)
            db.flush()


def post_transaction(db: Session, txn: Transaction) -> JournalEntry:
    """(Re)post a bank/card transaction.

    Money out (amount<0): Dr category / Cr source.  Money in: Dr source / Cr category.
    This works for both bank (asset) and credit-card (liability) sources.
    Uncategorized money goes to a suspense account until reviewed. So does money filed to the
    account it came from, unless someone chose that knowingly (the same_account flag): then both
    sides are booked to that account and the entry comes to nothing.
    """
    old_id = txn.journal_entry_id
    txn.journal_entry_id = None
    db.flush()
    delete_entry(db, old_id)
    amt = abs(txn.amount_cents)
    raw_splits = json.loads(txn.splits or "[]")
    if raw_splits:
        lines = []
        outflow = txn.amount_cents < 0
        fallback_cat = suspense_account(db, outflow).id
        for sp in raw_splits:
            sp_amt = int(sp.get("amount_cents") or 0)
            if sp_amt <= 0:
                raise LedgerError("Each split line must have a positive amount")
            sp_cat = sp.get("category_account_id")
            if not sp_cat or (sp_cat == txn.source_account_id and not same_account_ok(txn)):
                sp_cat = fallback_cat
            sp_party = sp.get("party_id") if sp.get("party_id") is not None else txn.party_id
            lines.append((sp_cat, sp_amt, 0, sp_party) if outflow else (sp_cat, 0, sp_amt, sp_party))
        lines.append((txn.source_account_id, 0, amt, txn.party_id) if outflow else (txn.source_account_id, amt, 0, txn.party_id))
        je = post_entry(db, txn.date, txn.description or txn.raw_description, "bank", lines, ref_id=txn.id)
        for line, sp in zip(je.lines, raw_splits):
            line.department_id = sp["department_id"] if "department_id" in sp else txn.department_id
            line.location_id = sp["location_id"] if "location_id" in sp else txn.location_id
            if sp.get("description"):
                line.description = str(sp["description"])[:300]
        txn.journal_entry_id = je.id
        return je
    cat_id = txn.category_account_id
    if not cat_id or (cat_id == txn.source_account_id and not same_account_ok(txn)):
        cat_id = suspense_account(db, txn.amount_cents < 0).id
    if txn.amount_cents < 0:
        lines = [(cat_id, amt, 0, txn.party_id), (txn.source_account_id, 0, amt, txn.party_id)]
    else:
        lines = [(txn.source_account_id, amt, 0, txn.party_id), (cat_id, 0, amt, txn.party_id)]
    je = post_entry(db, txn.date, txn.description or txn.raw_description, "bank", lines, ref_id=txn.id)
    for line in je.lines:
        # The category side: the debit of money going out, the credit of money coming in.
        if line.account_id == cat_id and (line.debit_cents > 0) == (txn.amount_cents < 0):
            line.department_id = txn.department_id
            line.location_id = txn.location_id
    txn.journal_entry_id = je.id
    return je


def natural_sign(acct_type: str) -> int:
    """+1 for debit-normal accounts (assets, expenses), -1 for credit-normal."""
    return 1 if acct_type in ("asset", "expense") else -1


def balances(db: Session, start: date | None = None, end: date | None = None) -> dict[int, int]:
    """Net debit (debit - credit) per account over [start, end]."""
    q = (
        select(JournalLine.account_id, func.sum(JournalLine.debit_cents - JournalLine.credit_cents))
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .group_by(JournalLine.account_id)
    )
    if start:
        q = q.where(JournalEntry.date >= start)
    if end:
        q = q.where(JournalEntry.date <= end)
    return {a: int(v or 0) for a, v in db.execute(q)}


def cash_accounts(db: Session) -> list[Account]:
    return list(db.scalars(select(Account).where(Account.subtype == "bank")))
