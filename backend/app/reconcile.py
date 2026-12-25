"""Bank and card reconciliations: a statement checked against the books.

A statement file (CSV or PDF) or manually entered figures create a draft, which compares the
bank's numbers with the ledger's. It can only be finalized when they agree to the
cent, and a finalized one stops counting the moment the books for that month change.

A reconciliation drafted from a statement shows green, and one started without a
statement shows purple. Manual edits are tracked separately: typed or changed figures,
or changes to this account's lines that month.
"""
import csv
import hashlib
import io
import json
from collections import Counter, defaultdict
from datetime import date, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import statement_pdf
from .ai import statement_ocr
from .db import utcnow
from .models import Account, JournalEntry, JournalLine, Party, PeriodLock, Reconciliation, Transaction

SUBTYPES = ("bank", "credit_card")

NOT_STARTED = "not_started"
COVERED = "covered"  # No reconciliation of its own, but a later one covers its history.
DRAFT = "draft"
FINALIZED = "finalized"
OUT_OF_BALANCE = "out_of_balance"
NO_ACTIVITY = "no_activity"
UNFINISHED = (NOT_STARTED, DRAFT, OUT_OF_BALANCE)

DATE_MATCH_DAYS = 5
DATE_FORMATS = ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y", "%d %b %Y", "%b %d, %Y", "%d-%b-%Y")
DESCRIPTION_COLUMNS = ("description", "name", "payee", "memo", "details", "merchant")
FIGURES = ("opening", "closing", "deposits", "withdrawals")


class ReconciliationRefused(Exception):
    """A reconciliation action can't be done, and the message says why."""


def long_label(key: str) -> str:
    return datetime.strptime(key, "%Y-%m").strftime("%B %Y")


def _money(cents: int) -> str:
    return f"{'-' if cents < 0 else ''}RM {abs(cents) / 100:,.2f}"


def _dollars(cents: int | None) -> float | None:
    return None if cents is None else cents / 100


def accounts(db: Session) -> list[Account]:
    return list(db.scalars(select(Account).where(Account.subtype.in_(SUBTYPES)).order_by(Account.code)))


def _ledger_figures(
    db: Session,
    accts: list[Account],
    months: list[str],
    whole_history: frozenset[tuple[int, str]] | set[tuple[int, str]] = frozenset(),
) -> dict[tuple[int, str], dict | None]:
    """Each account-month's figures from the books, in the account's natural sign.

    None means no activity yet, so there's nothing to reconcile. Deposits are money
    in and withdrawals money out; on a card, closing is the amount owed. An account-month
    in whole_history counts everything up to it, from an opening balance of zero.
    """
    rows = db.execute(
        select(JournalLine.account_id, JournalEntry.date, JournalLine.debit_cents, JournalLine.credit_cents)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(JournalLine.account_id.in_([a.id for a in accts]))
    )
    moves: dict[int, dict[str, list[int]]] = {a.id: {} for a in accts}
    for acct_id, d, debit, credit in rows:
        bucket = moves[acct_id].setdefault(d.strftime("%Y-%m"), [0, 0])
        bucket[0] += debit
        bucket[1] += credit

    out: dict[tuple[int, str], dict | None] = {}
    for a in accts:
        sign = 1 if a.subtype == "bank" else -1
        for month in months:
            before = [m for key, m in moves[a.id].items() if key < month]
            current = moves[a.id].get(month, [0, 0])
            if not before and month not in moves[a.id]:
                out[(a.id, month)] = None
                continue
            if (a.id, month) in whole_history:
                deposits = sum(d for d, _ in before) + current[0]
                withdrawals = sum(c for _, c in before) + current[1]
                out[(a.id, month)] = {
                    "opening": 0,
                    "deposits": deposits,
                    "withdrawals": withdrawals,
                    "closing": sign * (deposits - withdrawals),
                }
                continue
            opening = sign * sum(d - c for d, c in before)
            out[(a.id, month)] = {
                "opening": opening,
                "deposits": current[0],
                "withdrawals": current[1],
                "closing": opening + sign * (current[0] - current[1]),
            }
    return out


def _fingerprint(lines: list[tuple[str, int]]) -> str:
    return hashlib.sha256(json.dumps(sorted(lines)).encode()).hexdigest()


NO_LINES = _fingerprint([])


def _ledger_fingerprints(db: Session, accts: list[Account]) -> dict[tuple[int, str], str]:
    """A hash of each account-month's dates and amounts, to spot changes to its lines.

    Recategorizing leaves it alone, since the bank's side of the entry doesn't change.
    Months with no lines aren't in the result, so look them up with NO_LINES as default.
    """
    rows = db.execute(
        select(JournalLine.account_id, JournalEntry.date, JournalLine.debit_cents, JournalLine.credit_cents)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(JournalLine.account_id.in_([a.id for a in accts]))
    )
    lines: dict[tuple[int, str], list[tuple[str, int]]] = defaultdict(list)
    for acct_id, d, debit, credit in rows:
        lines[(acct_id, d.strftime("%Y-%m"))].append((d.isoformat(), debit - credit))
    return {key: _fingerprint(value) for key, value in lines.items()}


def _was_edited(record: Reconciliation, fingerprint: str) -> bool:
    """Whether its figures were typed or changed, or the ledger lines changed since it started."""
    return bool(record.manual_edits or (record.ledger_fingerprint and record.ledger_fingerprint != fingerprint))


def _log(record: Reconciliation, kind: str, by: str, text: str = "") -> None:
    events = json.loads(record.activity or "[]")
    events.append({"kind": kind, "by": by, "at": utcnow().isoformat(), "text": text})
    record.activity = json.dumps(events)


def _differences(record: Reconciliation, ledger: dict) -> list[str]:
    """The figures the statement gives that disagree with the books."""
    return [
        name for name in FIGURES
        if getattr(record, f"{name}_cents") is not None and getattr(record, f"{name}_cents") != ledger[name]
    ]


def _status(record: Reconciliation | None, ledger: dict | None) -> str:
    if ledger is None and record is None:
        return NO_ACTIVITY
    if record is None:
        return NOT_STARTED
    if record.state == DRAFT:
        return DRAFT
    return FINALIZED if ledger and not _differences(record, ledger) else OUT_OF_BALANCE


def _balanced(record: Reconciliation | None, ledger: dict | None) -> bool:
    """Whether Finalize would succeed right now."""
    if record is None or record.closing_cents is None:
        return False
    return not _differences(record, ledger or dict.fromkeys(FIGURES, 0))


def status_rows(db: Session, months: list[str]) -> list[dict]:
    """One row per account and month, showing where its reconciliation stands."""
    accts = accounts(db)
    fingerprints = _ledger_fingerprints(db, accts)
    records = {(r.account_id, r.month): r for r in db.scalars(select(Reconciliation))}
    ledger = _ledger_figures(db, accts, months, {key for key, r in records.items() if r.covers_history})
    covered_through = {}
    for (account_id, month), r in records.items():
        if r.covers_history and r.state == FINALIZED and ledger.get((account_id, month)) and not _differences(r, ledger[(account_id, month)]):
            covered_through[account_id] = max(covered_through.get(account_id, ""), month)
    rows = []
    for a in accts:
        for month in months:
            figures = ledger[(a.id, month)]
            record = records.get((a.id, month))
            status = _status(record, figures)
            if status == NOT_STARTED and month < covered_through.get(a.id, ""):
                status = COVERED
            rows.append({
                "account_id": a.id,
                "month": month,
                "status": status,
                "source": record.source if record else None,
                "manual_edits": _was_edited(record, fingerprints.get((a.id, month), NO_LINES)) if record else False,
                "balanced": _balanced(record, figures),
                "has_statement": bool(record and record.statement_name),
                "events": [e for e in json.loads(record.activity or "[]") if e["kind"] != "comment"] if record else [],
                "book_balance": _dollars(figures["closing"]) if figures else 0,
                "statement_balance": _dollars(record.closing_cents) if record else None,
                "finalized_by": record.finalized_by if record else None,
                "finalized_at": record.finalized_at.isoformat() if record and record.finalized_at else None,
            })
    return rows


def unreconciled_counts(db: Session, months: list[str]) -> dict[str, int]:
    counts = {m: 0 for m in months}
    for row in status_rows(db, months):
        if row["status"] in UNFINISHED:
            counts[row["month"]] += 1
    return counts


def _account(db: Session, account_id: int) -> Account:
    acct = db.get(Account, account_id)
    if not acct or acct.subtype not in SUBTYPES:
        raise ReconciliationRefused("Only bank and card accounts can be reconciled.")
    return acct


def _require_open(db: Session, month: str) -> None:
    if db.get(PeriodLock, month):
        raise ReconciliationRefused(f"{long_label(month)} is locked. Reopen the period to change it.")


def _record(db: Session, account_id: int, month: str) -> Reconciliation | None:
    return db.scalar(
        select(Reconciliation).where(Reconciliation.account_id == account_id, Reconciliation.month == month)
    )


def _has_earlier_record(db: Session, account_id: int, month: str) -> bool:
    return db.scalar(
        select(Reconciliation.id).where(Reconciliation.account_id == account_id, Reconciliation.month < month).limit(1)
    ) is not None


def _covering_month(db: Session, account_id: int, month: str) -> str | None:
    """The later finalized reconciliation that covers this month, if it has none of its own."""
    return db.scalar(
        select(func.min(Reconciliation.month)).where(
            Reconciliation.account_id == account_id,
            Reconciliation.month > month,
            Reconciliation.covers_history.is_(True),
            Reconciliation.state == FINALIZED,
        )
    )


def _ledger_lines(db: Session, account_id: int, month: str, whole_history: bool = False) -> list[dict]:
    """Every entry on this account in the month, with the account on its other side."""
    entries = db.scalars(select(JournalEntry).order_by(JournalEntry.date, JournalEntry.id)).unique()
    all_accounts = {a.id: a for a in db.scalars(select(Account))}
    parties = {p.id: p for p in db.scalars(select(Party))}
    txns = {t.id: t for t in db.scalars(select(Transaction).where(Transaction.source_account_id == account_id))}
    lines = []
    for entry in entries:
        key = entry.date.strftime("%Y-%m")
        if key > month or (key != month and not whole_history):
            continue
        for line in entry.lines:
            if line.account_id != account_id:
                continue
            others = [all_accounts[o.account_id] for o in entry.lines if o.account_id != account_id]
            party = parties.get(line.party_id)
            txn = txns.get(entry.ref_id) if entry.source == "bank" else None
            lines.append({
                "date": entry.date.isoformat(),
                "party": party.name if party else entry.memo,
                "party_color": party.color if party else None,
                "memo": txn.raw_description if txn else entry.memo,
                "category": ", ".join(o.name for o in others),
                "category_id": txn.category_account_id if txn else None,
                "is_transfer": any(o.subtype in SUBTYPES for o in others),
                "review_status": txn.status if txn else "confirmed",
                "amount_cents": line.debit_cents - line.credit_cents,
                "transaction_id": txn.id if txn else None,
            })
    return lines


def _match(ledger_lines: list[dict], statement_lines: list[dict]) -> list[dict]:
    """Pair statement lines with ledger lines of the same amount.

    Exact dates pair first, so a line that only nearly matches can't take the ledger
    line that belongs to another. Then the closest date within a few days.
    """
    free = list(range(len(ledger_lines)))
    remaining = list(statement_lines)

    def pair(max_days: int) -> None:
        nonlocal remaining
        unpaired = []
        for stmt in remaining:
            when = date.fromisoformat(stmt["date"])
            candidates = [
                (abs((date.fromisoformat(ledger_lines[i]["date"]) - when).days), i)
                for i in free
                if ledger_lines[i]["amount_cents"] == stmt["amount_cents"]
            ]
            candidates = [c for c in candidates if c[0] <= max_days]
            if candidates:
                days, i = min(candidates)
                free.remove(i)
                ledger_lines[i]["matched"] = True
                ledger_lines[i]["statement_date"] = stmt["date"] if days else None
            else:
                unpaired.append(stmt)
        remaining = unpaired

    pair(0)
    pair(DATE_MATCH_DAYS)
    return remaining


def detail(db: Session, account_id: int, month: str) -> dict:
    acct = _account(db, account_id)
    record = _record(db, acct.id, month)
    # With nothing reconciled before it, a month shows all the history it would cover.
    whole_history = record.covers_history if record else not _has_earlier_record(db, acct.id, month)
    covered_by = None if record else _covering_month(db, acct.id, month)
    if covered_by:
        whole_history = False
    ledger = _ledger_figures(db, [acct], [month], {(acct.id, month)} if whole_history else set())[(acct.id, month)]
    lines = _ledger_lines(db, acct.id, month, whole_history)
    statement_lines = json.loads(record.statement_lines) if record else []
    for index, row in enumerate(statement_lines):
        row["index"] = index
    for line in lines:
        line["matched"] = None if not statement_lines else False
    unmatched = _match(lines, statement_lines)
    unmatched_indexes = {row["index"] for row in unmatched}
    public = lambda rows: [  # noqa: E731
        {
            **{k: v for k, v in r.items() if k not in ("amount_cents", "balance_cents")},
            "amount": r["amount_cents"] / 100,
            "balance": _dollars(r.get("balance_cents")),
        }
        for r in rows
    ]
    # A flag is done once its transaction exists in the ledger, or someone dismissed it.
    completed = [
        {**row, "resolution": "dismissed" if row["index"] in unmatched_indexes else "added"}
        for row in statement_lines
        if row.get("missing_at_start") and (row["index"] not in unmatched_indexes or row.get("dismissed"))
    ]
    events = json.loads(record.activity or "[]") if record else []
    return {
        "account": {"id": acct.id, "code": acct.code, "name": acct.name, "type": acct.type, "subtype": acct.subtype},
        "month": month,
        "status": COVERED if covered_by else _status(record, ledger),
        "source": record.source if record else None,
        "covers_history": whole_history,
        "covered_by": covered_by,
        "balanced": _balanced(record, ledger),
        "manual_edits": _was_edited(record, _ledger_fingerprints(db, [acct]).get((acct.id, month), NO_LINES)) if record else False,
        "statement_name": record.statement_name if record else "",
        "statement_pages": json.loads(record.statement_marks or "{}").get("pages", 0) if record else 0,
        "statement_marks": json.loads(record.statement_marks or "{}").get("marks", []) if record else [],
        "statement_reader": json.loads(record.statement_marks or "{}").get("reader") if record else None,
        "finalized_by": record.finalized_by if record else "",
        "finalized_at": record.finalized_at.isoformat() if record and record.finalized_at else None,
        "locked": db.get(PeriodLock, month) is not None,
        "bank": {name: _dollars(getattr(record, f"{name}_cents")) if record else None for name in FIGURES},
        "ledger": {name: _dollars(ledger[name]) if ledger else 0 for name in FIGURES},
        "lines": public(lines),
        "statement_only": public([row for row in unmatched if not row.get("dismissed")]),
        "completed": public(completed),
        "statement": public(statement_lines),
        "activity": [e for e in events if e["kind"] != "comment"],
        "comments": [e for e in events if e["kind"] == "comment"],
    }


def _month_before(month: str) -> str:
    year, number = map(int, month.split("-"))
    return f"{year - 1}-12" if number == 1 else f"{year}-{number - 1:02d}"


def _cents(text: str) -> int | None:
    """Parse "RM 1,234.50", "$1,234.50", "-12" or "(12.00)" into cents."""
    text = (text or "").strip().replace("MYR", "").replace("RM", "").replace("$", "").replace(",", "").strip()
    if not text:
        return None
    negative = text.startswith("(") and text.endswith(")")
    try:
        value = round(float(text.strip("()")) * 100)
    except ValueError:
        return None
    return -value if negative else value


def _date(text: str) -> date | None:
    text = (text or "").strip()
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _parse_statement(csv_text: str) -> list[dict]:
    """Read a statement's rows. balance_cents is None if the file has no balance column."""
    rows = []
    reader = csv.DictReader(io.StringIO(csv_text.lstrip("﻿").strip()))
    for raw in reader:
        row = {(k or "").strip().lower(): (v or "") for k, v in raw.items() if isinstance(v, str)}
        when = _date(row.get("date") or row.get("posted date") or row.get("transaction date") or "")
        if not when:
            continue
        amount = _cents(row.get("amount", ""))
        if amount is None:
            money_in = _cents(row.get("deposit") or row.get("deposits") or row.get("credit") or "")
            money_out = _cents(row.get("withdrawal") or row.get("withdrawals") or row.get("debit") or "")
            if money_in is None and money_out is None:
                continue
            amount = (money_in or 0) - abs(money_out or 0)
        description = next((row[c].strip() for c in DESCRIPTION_COLUMNS if row.get(c, "").strip()), "")
        rows.append({
            "date": when.isoformat(),
            "party": description,
            "amount_cents": amount,
            "balance_cents": _cents(row.get("balance", "") or row.get("running balance", "")),
        })
    if not rows:
        raise ReconciliationRefused(
            "No transactions found. The file needs a date column and an amount, or deposit and withdrawal columns."
        )
    return rows


def _read_statement_file(acct: Account, data: bytes) -> tuple[dict, bytes]:
    """Read a PDF or image here first. The AI only sees what that can't make sense of.

    Returns what was read, and the file as a PDF.
    """
    sign = 1 if acct.subtype == "bank" else -1
    try:
        pdf = statement_pdf.as_pdf(data)
        local, nothing_found = None, None
        try:
            local = statement_pdf.read(pdf, sign)
        except statement_pdf.NothingFound as exc:
            nothing_found = exc
    except statement_pdf.UnreadablePdf as exc:
        raise ReconciliationRefused(str(exc)) from exc

    if local and statement_pdf.adds_up(local, sign):
        return local, pdf
    from_ai = statement_ocr.read(pdf)
    if from_ai:
        return from_ai, pdf
    if local:
        return local, pdf
    raise ReconciliationRefused(str(nothing_found))


def add_statement(
    db: Session,
    account_id: int,
    month: str | None,
    filename: str,
    csv_text: str = "",
    user_name: str = "",
    pdf: bytes | None = None,
) -> list[str]:
    """Draft reconciliations from a statement file, using only what the file says.

    With no month given, the file decides: a CSV covering several months drafts each of
    them, skipping locked and finalized ones. Returns the months drafted, oldest first.
    """
    acct = _account(db, account_id)
    if month:
        _require_open(db, month)
    if pdf:
        parsed, pdf = _read_statement_file(acct, pdf)
    else:
        parsed = {"rows": _parse_statement(csv_text), "figures": {}, "reader": "rules"}
    rows = parsed["rows"]
    if not rows and not parsed.get("figures", {}).get("closing"):
        raise ReconciliationRefused("No transactions found.")
    covered = Counter(r["date"][:7] for r in rows).most_common(1)[0][0] if rows else parsed.get("month")
    if month:
        if covered and covered != month:
            raise ReconciliationRefused(
                f"This statement looks like it covers {long_label(covered)}, not {long_label(month)}."
            )
        months = [month]
    elif covered is None:
        raise ReconciliationRefused("No transactions found, so Kira can't tell which month this covers.")
    elif pdf:
        # One PDF is one statement, whatever month its stray lines fall in.
        months = [covered]
    else:
        months = sorted({r["date"][:7] for r in rows})

    drafted = []
    refusal = None
    for target in months:
        if not month:
            existing = _record(db, acct.id, target)
            if db.get(PeriodLock, target):
                refusal = f"{long_label(target)} is locked. Reopen the period to change it."
                continue
            if existing and existing.state == FINALIZED:
                refusal = f"{long_label(target)} is already finalized. Discard it to reconcile again."
                continue
        _draft_month(db, acct, target, [r for r in rows if r["date"][:7] == target], filename, parsed, pdf, user_name)
        db.flush()
        drafted.append(target)
    if not drafted:
        raise ReconciliationRefused(refusal or "No transactions found.")
    return drafted


def _draft_month(
    db: Session,
    acct: Account,
    month: str,
    rows: list[dict],
    filename: str,
    parsed: dict,
    pdf: bytes | None,
    user_name: str,
) -> None:
    rows = [dict(r) for r in rows]
    # Statements list newest or oldest first, so flip newest-first files. A stable
    # sort then keeps same-day rows in the order the bank ran them.
    if rows and rows[0]["date"] > rows[-1]["date"]:
        rows.reverse()
    sign = 1 if acct.subtype == "bank" else -1
    for row in _match(_ledger_lines(db, acct.id, month), rows):
        row["missing_at_start"] = True
    figures = parsed.get("figures", {})
    ordered = sorted(rows, key=lambda r: r["date"])
    closing = figures.get("closing", ordered[-1]["balance_cents"] if ordered else None)
    net = sum(r["amount_cents"] for r in rows)
    fingerprint = _ledger_fingerprints(db, [acct]).get((acct.id, month), NO_LINES)
    existing = _record(db, acct.id, month)
    record = existing or Reconciliation(account_id=acct.id, month=month)
    # A new file doesn't undo earlier edits to the books. Discard starts clean.
    record.manual_edits = _was_edited(existing, fingerprint) if existing else False
    record.ledger_fingerprint = fingerprint
    record.covers_history = False
    record.state = DRAFT
    record.source = "statement"
    record.statement_name = filename[:200]
    record.statement_lines = json.dumps(rows)
    record.statement_pdf = pdf
    record.statement_marks = json.dumps({
        "pages": parsed.get("pages", 0),
        "marks": parsed.get("marks", []),
        "reader": parsed.get("reader", "rules"),
    })
    record.deposits_cents = figures.get("deposits", sum(r["amount_cents"] for r in rows if r["amount_cents"] > 0))
    record.withdrawals_cents = figures.get("withdrawals", -sum(r["amount_cents"] for r in rows if r["amount_cents"] < 0))
    record.closing_cents = closing
    record.opening_cents = figures.get("opening", None if closing is None else closing - sign * net)
    record.finalized_by = ""
    record.finalized_at = None
    read_by_ai = parsed.get("reader") not in (None, "rules")
    _log(record, "statement", user_name, f"{filename[:200]}{', read with AI' if read_by_ai else ''}")
    db.add(record)
    db.flush()
    _draft_month_before(db, acct, month, record.opening_cents)


def _draft_month_before(db: Session, acct: Account, month: str, opening_cents: int | None) -> None:
    """A statement's opening balance is also the previous month's ending balance.

    So a month with nothing started gets a draft holding just that balance. It has no
    statement of its own, so someone still has to look at it and finalize it.
    """
    previous = _month_before(month)
    if opening_cents is None or db.get(PeriodLock, previous) or _record(db, acct.id, previous):
        return
    if _ledger_figures(db, [acct], [previous])[(acct.id, previous)] is None:
        return
    record = Reconciliation(
        account_id=acct.id,
        month=previous,
        state=DRAFT,
        source="drafted",
        manual_edits=False,
        ledger_fingerprint=_ledger_fingerprints(db, [acct]).get((acct.id, previous), NO_LINES),
        closing_cents=opening_cents,
        covers_history=not _has_earlier_record(db, acct.id, previous),
    )
    _log(record, "drafted", "Kira", f"Ending balance from the {long_label(month)} statement")
    db.add(record)


def save_figures(
    db: Session, account_id: int, month: str, figures: dict[str, float | None], user_name: str = ""
) -> None:
    """Start manually, or correct a draft's statement details."""
    _account(db, account_id)
    _require_open(db, month)
    if figures.get("closing") is None:
        raise ReconciliationRefused("Enter the statement ending balance.")
    record = _record(db, account_id, month)
    if record is None:
        record = Reconciliation(
            account_id=account_id,
            month=month,
            source="manual",
            manual_edits=True,
            covers_history=not _has_earlier_record(db, account_id, month),
        )
        db.add(record)
        _log(record, "started", user_name)
    changed = False
    record.state = DRAFT
    for name in FIGURES:
        value = figures.get(name)
        cents = None if value is None else int(round(value * 100))
        if cents != getattr(record, f"{name}_cents"):
            record.manual_edits = True
            changed = True
        setattr(record, f"{name}_cents", cents)
    if changed:
        _log(record, "edited", user_name)
    record.finalized_by = ""
    record.finalized_at = None


def finalize(db: Session, account_id: int, month: str, user_name: str) -> None:
    acct = _account(db, account_id)
    _require_open(db, month)
    record = _record(db, acct.id, month)
    if record is None:
        raise ReconciliationRefused("Start this reconciliation before finalizing it.")
    if record.closing_cents is None:
        raise ReconciliationRefused("Enter the statement ending balance before finalizing.")
    whole = {(acct.id, month)} if record.covers_history else set()
    ledger = _ledger_figures(db, [acct], [month], whole)[(acct.id, month)] or dict.fromkeys(FIGURES, 0)
    wrong = _differences(record, ledger)
    if wrong:
        name = wrong[0]
        statement = getattr(record, f"{name}_cents")
        label = {"opening": "opening balance", "closing": "ending balance"}.get(name, name)
        raise ReconciliationRefused(
            f"The statement's {label} of {_money(statement)} doesn't match the ledger's "
            f"{_money(ledger[name])}. It's off by {_money(abs(statement - ledger[name]))}."
        )
    fingerprint = _ledger_fingerprints(db, [acct]).get((acct.id, month), NO_LINES)
    already_noted = any(e["kind"] == "edited" for e in json.loads(record.activity or "[]"))
    if _was_edited(record, fingerprint) and not already_noted:
        _log(record, "edited", user_name)
    record.state = FINALIZED
    record.finalized_by = user_name
    record.finalized_at = utcnow()
    _log(record, "finalized", user_name)


def statement_page(db: Session, account_id: int, month: str, index: int) -> bytes | None:
    record = _record(db, account_id, month)
    if record is None or not record.statement_pdf:
        return None
    return statement_pdf.render_page(record.statement_pdf, index)


def add_comment(db: Session, account_id: int, month: str, user_name: str, text: str) -> None:
    """Comments don't touch the figures, so they're allowed on a locked month."""
    _account(db, account_id)
    record = _record(db, account_id, month)
    if record is None:
        raise ReconciliationRefused("Start this reconciliation before commenting on it.")
    if not text.strip():
        raise ReconciliationRefused("Write a comment first.")
    _log(record, "comment", user_name, text.strip()[:2000])


def set_flag_dismissed(db: Session, account_id: int, month: str, index: int, dismissed: bool) -> None:
    """Set a missing transaction aside. The figures still have to match to finalize."""
    _account(db, account_id)
    _require_open(db, month)
    record = _record(db, account_id, month)
    rows = json.loads(record.statement_lines) if record else []
    if not 0 <= index < len(rows):
        raise ReconciliationRefused("That statement line no longer exists.")
    rows[index]["dismissed"] = dismissed
    record.statement_lines = json.dumps(rows)


def discard(db: Session, account_id: int, month: str) -> None:
    _account(db, account_id)
    _require_open(db, month)
    record = _record(db, account_id, month)
    if record:
        db.delete(record)


def backfill_locked_months(db: Session) -> None:
    """Demo history only: locked months start out finalized, marked as source "seed"."""
    months = sorted(db.scalars(select(PeriodLock.month)))
    existing = {(r.account_id, r.month) for r in db.scalars(select(Reconciliation))}
    accts = accounts(db)
    ledger = _ledger_figures(db, accts, months)
    fingerprints = _ledger_fingerprints(db, accts)
    now = utcnow()
    history = json.dumps([{"kind": "finalized", "by": "Demo data", "at": now.isoformat(), "text": ""}])
    for a in accts:
        for month in months:
            figures = ledger[(a.id, month)]
            if figures is not None and (a.id, month) not in existing:
                db.add(Reconciliation(
                    account_id=a.id,
                    month=month,
                    state=FINALIZED,
                    source="seed",
                    manual_edits=False,
                    ledger_fingerprint=fingerprints.get((a.id, month), NO_LINES),
                    activity=history,
                    opening_cents=figures["opening"],
                    closing_cents=figures["closing"],
                    deposits_cents=figures["deposits"],
                    withdrawals_cents=figures["withdrawals"],
                    finalized_by="Demo data",
                    finalized_at=now,
                ))


def track_edits_on_existing(db: Session) -> None:
    """Upgrade: typed figures count as edits, and ledger changes count from now on.

    Older statement drafts can't show what changed before this, so they start out unedited.
    """
    fingerprints = _ledger_fingerprints(db, accounts(db))
    for record in db.scalars(select(Reconciliation)):
        record.manual_edits = record.source == "manual"
        record.ledger_fingerprint = fingerprints.get((record.account_id, record.month), NO_LINES)


def _pdf(pages: list[list[tuple[float, float, str, int, str]]]) -> bytes:
    """A minimal text-only PDF. Each item is (x, y, text, size, font), font being F1, F2 or F3."""
    def escape(text: str) -> str:
        return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    objects: list[bytes] = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"",  # the page tree, filled in below
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
    ]
    kids = []
    for page in pages:
        body = "".join(
            f"BT /{font} {size} Tf {x:.2f} {y:.2f} Td ({escape(text)}) Tj ET\n" for x, y, text, size, font in page
        ).encode("cp1252", "replace")
        objects.append(b"<< /Length %d >>\nstream\n%s\nendstream" % (len(body), body))
        content_id = len(objects)
        objects.append(
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents %d 0 R "
            b"/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> >>" % content_id
        )
        kids.append(len(objects))
    objects[1] = b"<< /Type /Pages /Kids [%s] /Count %d >>" % (
        " ".join(f"{k} 0 R" for k in kids).encode(), len(kids)
    )
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for number, content in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, content)
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    for offset in offsets:
        out += b"%010d 00000 n \n" % offset
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref)
    return bytes(out)


def report_pdf(db: Session, account_id: int, month: str) -> tuple[bytes, str]:
    """The reconciliation as a one-or-more page PDF, and a file name for it."""
    d = detail(db, account_id, month)
    money = lambda v: "-" if v is None else _money(int(round(v * 100)))  # noqa: E731
    state = {
        FINALIZED: "Finalized", DRAFT: "Draft", OUT_OF_BALANCE: "Out of balance",
        NOT_STARTED: "Not started", NO_ACTIVITY: "No activity", COVERED: "Covered by a later reconciliation",
    }[d["status"]]
    if d["status"] == FINALIZED and d["finalized_by"]:
        state += f" by {d['finalized_by']}"
    if d["source"] == "seed":
        state += " (demo history: no statement was checked)"
    elif d["status"] == FINALIZED:
        state += ", with manual edits" if d["manual_edits"] else ", without manual edits"

    right = lambda x, y, text: (x - 6.0 * len(text), y, text, 10, "F3")  # noqa: E731
    page: list = [
        (48, 744, "Reconciliation Report", 18, "F2"),
        (48, 722, f"{d['account']['name']} (#{d['account']['code']})", 12, "F2"),
        (48, 706, long_label(month), 11, "F1"),
        (48, 690, state, 10, "F1"),
    ]
    bank, ledger = d["bank"], d["ledger"]
    difference = None if bank["closing"] is None else bank["closing"] - ledger["closing"]
    y = 660
    for label, value in (
        ("Ending Bank Balance", bank["closing"]),
        ("Opening Bank Balance", bank["opening"]),
        ("Deposits per Bank", bank["deposits"]),
        ("Withdrawals per Bank", bank["withdrawals"]),
        ("Unreconciled Difference", difference),
        ("Ending Ledger Balance", ledger["closing"]),
    ):
        page += [(48, y, label, 10, "F1"), right(564, y, money(value))]
        y -= 16
    y -= 12
    page.append((48, y, "Transactions", 12, "F2"))
    y -= 18
    pages = [page]
    for line in d["lines"]:
        if y < 56:
            page = []
            pages.append(page)
            y = 744
        party = str(line["party"] or "")[:38]
        category = str(line["category"] or "")[:26]
        page += [
            (48, y, line["date"], 9, "F1"),
            (112, y, party, 9, "F1"),
            (328, y, category, 9, "F1"),
            right(564, y, money(line["amount"])),
        ]
        y -= 14
    return _pdf(pages), f"reconciliation-{d['account']['code']}-{month}.pdf"
