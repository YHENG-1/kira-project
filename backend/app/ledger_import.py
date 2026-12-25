"""Kira' Add Transaction ▾ menu (recorded 2026-11-15): Import Bank Transactions… (pick the bank or card category,
then a statement PDF / JPG / PNG or a CSV) and Import Journal Entry (a CSV, checked on a preview step before it is
booked)."""
from __future__ import annotations

import csv
import io
import re
from datetime import date, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import utcnow
from .models import Account, Document

BANK_TEMPLATE = "Date,Description,Amount\n2026-11-03,Kira Test Coffee Supplies,-12.50\n2026-11-04,Kira Test Customer Payment,250.00\n"
JOURNAL_TEMPLATE = (
    "Journal Number,Date,Category,Description,Party,Debit,Credit,Memo\n"
    "JE-1,2026-11-30,Office Supplies,Kira test accrual,,100.00,,Kira test month-end accrual\n"
    "JE-1,2026-11-30,Accounts Payable,Kira test accrual,,,100.00,Kira test month-end accrual\n"
)
STATEMENT_TYPES = (".pdf", ".png", ".jpg", ".jpeg", ".csv")


class ImportRefused(ValueError):
    """Something the person can fix; the message is safe to show."""


# ---------------------------------------------------------------- reading values
_DATE_FORMATS = ("%Y-%m-%d", "%m/%d/%Y", "%d/%m/%Y", "%m/%d/%y", "%d/%m/%y", "%d %b %Y", "%b %d, %Y", "%d-%b-%Y", "%Y/%m/%d")


def parse_date(text: str) -> date | None:
    t = (text or "").strip()
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(t, fmt).date()
        except ValueError:
            continue
    return None


def parse_money(text: str) -> float | None:
    t = (text or "").strip()
    if not t:
        return None
    neg = t.startswith("(") and t.endswith(")") or t.startswith("-") or t.upper().endswith("DR")
    digits = re.sub(r"[^\d.]", "", t)
    if not digits or digits.count(".") > 1:
        return None
    v = float(digits)
    return -v if neg else v


def _rows(text: str) -> list[dict]:
    reader = csv.DictReader(io.StringIO(text.strip().lstrip("﻿")))
    if not reader.fieldnames:
        raise ImportRefused("That CSV has no header row.")
    return [{(k or "").strip().lower(): (v or "").strip() for k, v in r.items()} for r in reader]


def _pick(row: dict, *names: str) -> str:
    for n in names:
        if row.get(n):
            return row[n]
    return ""


def _decode(data: bytes) -> str:
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    raise ImportRefused("That CSV couldn't be read.")


# ---------------------------------------------------------------- Import Bank Transactions…
def statement_rows(data: bytes, filename: str, natural_sign: int) -> list[tuple[date, str, int]]:
    """(date, description, cents: + money in) from a CSV, or from a statement PDF / photo read by Kira's reader."""
    ext = "." + filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    if ext == ".csv":
        out = []
        for i, r in enumerate(_rows(_decode(data)), 2):
            when = parse_date(_pick(r, "date", "transaction date", "posted date", "posting date"))
            desc = _pick(r, "description", "memo", "payee", "merchant", "party", "details", "name")
            amount = parse_money(_pick(r, "amount", "value"))
            if amount is None:
                debit = parse_money(_pick(r, "debit", "withdrawal", "withdrawals", "money out"))
                credit = parse_money(_pick(r, "credit", "deposit", "deposits", "money in"))
                if debit is None and credit is None:
                    raise ImportRefused(f"Row {i} has no Amount (or Debit / Credit).")
                amount = abs(credit or 0) - abs(debit or 0)
            if when is None:
                raise ImportRefused(f"Row {i}'s date couldn't be read. Use YYYY-MM-DD.")
            if not desc:
                raise ImportRefused(f"Row {i} has no Description.")
            out.append((when, desc[:300], int(round(amount * 100))))
        return out
    from . import statement_pdf

    try:
        parsed = statement_pdf.read(statement_pdf.as_pdf(data), natural_sign)
    except (statement_pdf.UnreadablePdf, statement_pdf.NothingFound) as e:
        raise ImportRefused(str(e).replace(" Enter its figures with Start Manually.", "")) from None
    return [(date.fromisoformat(r["date"]) if isinstance(r["date"], str) else r["date"], (r["party"] or "Statement line")[:300], r["amount_cents"])
            for r in parsed["rows"] if r.get("amount_cents")]


def import_statement(db: Session, account_id: int, filename: str, data: bytes, by: str) -> dict:
    from .ai import categorizer
    from .periods import locked_months, month_key
    from .vault import MAX_BYTES, STATUS_STORED

    acct = db.get(Account, account_id)
    if acct is None or acct.subtype not in ("bank", "credit_card"):
        raise ImportRefused("Select a bank account or credit card.")
    if acct.active is False:
        raise ImportRefused(f"{acct.name} is deactivated. Activate it in Categories first.")
    filename = (filename or "").strip()[:200] or "statement"
    if not filename.lower().endswith(STATEMENT_TYPES):
        raise ImportRefused("Upload a bank statement (PDF, JPG, PNG) or CSV file.")
    if not data:
        raise ImportRefused("That file is empty.")
    if len(data) > MAX_BYTES:
        raise ImportRefused("That file is over 10 MB.")
    rows = statement_rows(data, filename, 1 if acct.subtype == "bank" else -1)
    if not rows:
        raise ImportRefused("No transactions were found in that file.")
    doc = Document(filename=filename, content=data, size=len(data), uploaded_by=by, uploaded_at=utcnow(),
                   kind="document", status=STATUS_STORED, account_id=acct.id)
    db.add(doc)
    locked = locked_months(db)
    imported = skipped_locked = 0
    for when, desc, cents in rows:
        if month_key(when) in locked:
            skipped_locked += 1
            continue
        if cents == 0:
            continue
        categorizer.ingest(db, when, desc, cents, acct.id, auto_match=True,
                           activity=[{"kind": "imported", "by": by, "at": utcnow().isoformat(), "text": f"Imported from {filename}"}])
        imported += 1
    db.flush()
    doc.note = f"Imported {imported} transaction{'s' if imported != 1 else ''} into {acct.name}"
    return {"imported": imported, "skipped_locked": skipped_locked, "document_id": doc.id, "account_name": acct.name}


# ---------------------------------------------------------------- Import Journal Entry
def _category(db: Session, text: str) -> Account | None:
    t = (text or "").strip()
    if not t:
        return None
    hit = db.scalar(select(Account).where(Account.code == t))
    if hit is None:
        hit = db.scalar(select(Account).where(func.lower(Account.name) == t.lower()))
    if hit is None:
        m = re.match(r"^(\d{3,})\s*[-–·]?\s*(.+)$", t)
        if m:
            hit = db.scalar(select(Account).where(Account.code == m.group(1)))
    return hit


def journal_preview(db: Session, csv_text: str) -> dict:
    """The entries a journal CSV would book, each checked (balanced, known categories, open month)."""
    from .periods import is_locked

    rows = _rows(csv_text)
    if not rows:
        raise ImportRefused("That CSV has no rows.")
    groups: dict[str, dict] = {}
    for i, r in enumerate(rows, 2):
        number = _pick(r, "journal number", "journal no", "entry", "entry number", "number", "reference", "ref")
        when_text = _pick(r, "date", "journal date")
        key = number or f"{when_text}|{_pick(r, 'memo')}"
        g = groups.setdefault(key, {"number": number, "date": when_text, "memo": _pick(r, "memo"), "lines": [], "errors": []})
        acct = _category(db, _pick(r, "category", "account", "category number", "account number"))
        debit = parse_money(_pick(r, "debit")) or 0.0
        credit = parse_money(_pick(r, "credit")) or 0.0
        line = {"row": i, "category": _pick(r, "category", "account", "category number", "account number"),
                "account_id": acct.id if acct else None, "account_name": acct.name if acct else "",
                "description": _pick(r, "description", "line description")[:300], "party": _pick(r, "party", "name", "vendor", "customer")[:160],
                "debit": round(abs(debit), 2), "credit": round(abs(credit), 2)}
        if acct is None:
            g["errors"].append(f"Row {i}: category “{line['category'] or '(blank)'}” isn't in your Categories.")
        elif acct.active is False:
            g["errors"].append(f"Row {i}: {acct.name} is deactivated.")
        if debit and credit:
            g["errors"].append(f"Row {i}: put the amount in Debit or Credit, not both.")
        g["lines"].append(line)
    entries = []
    for g in groups.values():
        when = parse_date(g["date"])
        if when is None:
            g["errors"].append(f"{g['number'] or 'An entry'}: the date “{g['date']}” couldn't be read. Use YYYY-MM-DD.")
        elif is_locked(db, when):
            g["errors"].append(f"{g['number'] or 'An entry'}: {when:%B %Y} is locked.")
        dr = round(sum(l["debit"] for l in g["lines"]), 2)
        cr = round(sum(l["credit"] for l in g["lines"]), 2)
        if dr != cr:
            g["errors"].append(f"{g['number'] or 'An entry'}: debits (RM {dr:,.2f}) and credits (RM {cr:,.2f}) don't match.")
        if not dr:
            g["errors"].append(f"{g['number'] or 'An entry'}: has no amounts.")
        entries.append({**g, "date": when.isoformat() if when else g["date"], "debit": dr, "credit": cr})
    return {"entries": entries, "ok": all(not e["errors"] for e in entries), "line_count": len(rows)}


def journal_import(db: Session, csv_text: str, by: str) -> dict:
    from .ai.categorizer import get_or_create_party
    from .ledger import post_entry

    preview = journal_preview(db, csv_text)
    if not preview["ok"]:
        raise ImportRefused(next(err for e in preview["entries"] for err in e["errors"]))
    ids = []
    for e in preview["entries"]:
        lines = []
        for l in e["lines"]:
            party = get_or_create_party(db, l["party"], "customer" if l["credit"] and not l["debit"] else "vendor").id if l["party"] else None
            lines.append((l["account_id"], int(round(l["debit"] * 100)), int(round(l["credit"] * 100)), party))
        je = post_entry(db, date.fromisoformat(e["date"]), (e["memo"] or "").strip()[:300], "manual", lines)
        for jl, l in zip([x for x in je.lines], [l for l in e["lines"] if l["debit"] or l["credit"]]):
            jl.description = l["description"]
        je.reference, je.kind, je.created_by = (e["number"] or "")[:120], "journal", by
        ids.append(je.id)
    db.flush()
    return {"created": len(ids), "entry_ids": ids}
