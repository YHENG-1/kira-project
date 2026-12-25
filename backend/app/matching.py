"""Matching: two records of one money movement become one transaction.

Measured in Kira' Developer Sandbox on 2026-11-12 by writing pairs of transactions through its
Connect API and watching the ledger:

- Records are merged only when they come from different sources AND move the same balance-sheet
  account (the bank or card) by exactly the same amount. Two sources booking to different bank
  accounts were never merged, even with the same date, amount and expense category; two
  records from the same source never are (they are two movements).
- Dates may differ by up to 7 days either way; 8 to 14 days apart stayed separate.
- The amount must be exact (one cent apart stayed separate). The wording does not matter: a
  completely different description on the same day was merged.
- The merged transaction keeps the earlier date, and the more authoritative category: a fixed
  mapping beat an AI categorization whichever arrived first.

In Kira a source is a bank/card account's feed (and imports into that account); an entry made by
hand has none. Records from feeds are merged automatically as they arrive; a record made by hand
that looks like a feed record is only flagged, as Kira leaves hand-made entries to be matched
by a person.
"""
from __future__ import annotations

import json
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .ledger import delete_entry, feed_accounts, post_transaction
from .models import Account, Transaction
from .periods import locked_months, month_key

MATCH_DAYS = 7
CASH_SUBTYPES = ("bank", "credit_card")
# Who decided a category, weakest first: nothing, the AI, a rule you saved, you.
AI_SOURCES = ("memory", "vector", "network", "llm", "history", "none", "")


def movements(t: Transaction) -> dict[int, int]:
    """What the transaction does to each account, in cents (+ into the account, - out of it)."""
    out = {t.source_account_id: t.amount_cents}
    if t.category_account_id and t.category_account_id != t.source_account_id:
        out[t.category_account_id] = out.get(t.category_account_id, 0) - t.amount_cents
    return out


def same_movement(db: Session, txn: Transaction, cash: set[int] | None = None) -> list[Transaction]:
    """Other records of the same money movement: from another source, moving the same bank or card
    account by exactly the same amount, dated within MATCH_DAYS. Nearest date first."""
    if cash is None:
        cash = set(db.scalars(select(Account.id).where(Account.subtype.in_(CASH_SUBTYPES))))
    mine = {a: v for a, v in movements(txn).items() if a in cash}
    if not mine:
        return []
    q = select(Transaction).where(
        Transaction.id != txn.id,
        Transaction.amount_cents.in_({txn.amount_cents, -txn.amount_cents}),
        Transaction.date >= txn.date - timedelta(days=MATCH_DAYS),
        Transaction.date <= txn.date + timedelta(days=MATCH_DAYS),
    )
    feeds = feed_accounts(txn)
    out = []
    for other in db.scalars(q):
        theirs_feeds = feed_accounts(other)
        if feeds & theirs_feeds:
            continue  # one source never reports one movement twice
        if not feeds and not theirs_feeds:
            continue  # two entries made by hand were both meant; only a source can report a movement again
        theirs = movements(other)
        if any(theirs.get(a) == v for a, v in mine.items()):
            out.append(other)
    return sorted(out, key=lambda o: (abs((o.date - txn.date).days), o.id))


def authority(t: Transaction) -> int:
    if not t.category_account_id:
        return 0
    if t.ai_source == "manual" or t.status == "confirmed":
        return 3
    if t.ai_source == "rule":
        return 2
    return 1


def merge(db: Session, keep: Transaction, other: Transaction) -> dict:
    """Merge `other` into `keep`. `keep` takes what it lacks from `other`, the more authoritative
    category and the earlier date; a copy of `other` stays with it so Unmatch can restore it.
    Returns what was filled in (the old values), which Unmatch puts back."""
    copy = {c.name: getattr(other, c.name) for c in Transaction.__table__.columns if c.name not in ("id", "journal_entry_id")}
    copy["date"] = other.date.isoformat()
    filled: dict = {}
    takes_category = other.category_account_id and other.category_account_id != keep.source_account_id and authority(other) > authority(keep)
    if takes_category:
        filled.update(category_account_id=keep.category_account_id, status=keep.status, confidence=keep.confidence, ai_source=keep.ai_source)
        keep.category_account_id, keep.status = other.category_account_id, other.status
        keep.confidence, keep.ai_source = other.confidence, other.ai_source
    for field in ("party_id", "memo", "reference", "department_id", "location_id"):
        if not getattr(keep, field) and getattr(other, field):
            filled[field] = getattr(keep, field)
            setattr(keep, field, getattr(other, field))
    if other.date < keep.date and month_key(keep.date) not in locked_months(db) and month_key(other.date) not in locked_months(db):
        filled["date"] = keep.date.isoformat()
        keep.date = other.date
    keep.flags = ",".join(f for f in (keep.flags or "").split(",") if f and f != "duplicate")
    copy["_filled"] = filled
    keep.matched = json.dumps(json.loads(keep.matched or "[]") + [copy])
    entry_id = other.journal_entry_id
    other.journal_entry_id = None
    db.flush()
    delete_entry(db, entry_id)
    # Documents attached to the duplicate now belong to the transaction that stays.
    from .models import Document
    from sqlalchemy import update as _update

    db.execute(_update(Document).where(Document.transaction_id == other.id).values(transaction_id=keep.id))
    db.delete(other)
    post_transaction(db, keep)
    db.flush()
    return filled


def restore_value(field: str, value):
    """A filled-in value as Unmatch puts it back."""
    return date.fromisoformat(value) if field == "date" and isinstance(value, str) else value
