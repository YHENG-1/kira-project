"""Opening balances from a trial balance — how Kira does it (recorded 2026-11-15 from its setup code).

Kira reads the uploaded trial balance (TrialBalancePreview: status, asOfDate, lines, changes): each line
{accountName, accountNumber, debit, credit} is matched to one of the business's categories, and where the trial
balance has an account the chart doesn't, or names one differently, it proposes a change — `addAccount` ("Added from
trial balance", with a type and subtype; you can Remove Account) or `reviseAccountName` ("Renamed from <current>";
you can Revert Account Name). Accepted changes are applied (amendChartOfAccountsFromTrialBalance → createdCount,
renamedCount) and the preview is read again; Save Opening Balances books one entry (approveOpeningBalances), allowed
only when debits equal credits.

Kira matches by account number, then the exact name, then a close name, and — when an AI key is set — asks the AI to
place what's left among the existing categories (never inventing one). What still has no home becomes an addAccount.
"""
from __future__ import annotations

import difflib
import json
import re
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import coa_import, subtypes
from .ledger import post_entry
from .models import Account

CLOSE_MATCH = 0.86


class TrialBalanceRefused(ValueError):
    pass


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def _money(text: str) -> float:
    t = (text or "").strip().replace(",", "").replace("RM", "").replace("$", "").replace("MYR", "").strip()
    neg = t.startswith("(") and t.endswith(")") or t.startswith("-")
    t = t.strip("()-").strip()
    try:
        v = float(t) if t else 0.0
    except ValueError:
        return 0.0
    return -v if neg else v


DATE_PAT = re.compile(r"(?:as\s+(?:of|at)|ending|ended)\s+([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4})", re.I)


def _parse_date(text: str) -> date | None:
    from datetime import datetime

    for fmt in ("%B %d, %Y", "%b %d, %Y", "%B %d %Y", "%b %d %Y", "%d %B %Y", "%d %b %Y", "%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y"):
        try:
            return datetime.strptime(text.replace(".", "").strip(), fmt).date()
        except ValueError:
            continue
    return None


def read(filename: str, data: bytes) -> tuple[list[dict], date | None]:
    """Rows {name, number, debit, credit} and the as-of date the trial balance states, if any."""
    rows = coa_import.read_table(filename, data)
    as_of = None
    for row in rows[:12]:
        m = DATE_PAT.search(" ".join(row))
        if m:
            as_of = _parse_date(m.group(1))
            if as_of:
                break
    head_at, cols = None, {}
    for i, row in enumerate(rows[:30]):
        lower = [c.strip().lower() for c in row]
        if any(c in ("debit", "debits", "dr", "debit (rm)", "debit amount") for c in lower) and any(c in ("credit", "credits", "cr", "credit (rm)", "credit amount") for c in lower):
            head_at = i
            for j, c in enumerate(lower):
                if c.startswith("debit") or c == "dr":
                    cols.setdefault("debit", j)
                elif c.startswith("credit") or c == "cr":
                    cols.setdefault("credit", j)
                elif c in ("account", "account name", "name", "category", "description", "particulars"):
                    cols.setdefault("name", j)
                elif c in ("code", "account code", "number", "account number", "no", "no.", "acct", "account no"):
                    cols.setdefault("number", j)
            break
    if head_at is None:
        raise TrialBalanceRefused("We couldn’t find Debit and Credit columns in that trial balance. Please try uploading again.")
    cols.setdefault("name", 0 if cols.get("number") != 0 else 1)
    out = []
    for row in rows[head_at + 1:]:
        cell = lambda k: row[cols[k]].strip() if k in cols and cols[k] < len(row) else ""
        name, number = cell("name"), cell("number")
        if not name or _norm(name) in ("total", "totals", "grand total", "net"):
            continue
        if not number:
            m = re.match(r"^(\d[\d\-.]{1,11})\s+(.+)$", name)
            if m:
                number, name = m.group(1), m.group(2)
        dr, cr = _money(cell("debit")), _money(cell("credit"))
        if dr < 0:
            dr, cr = 0.0, cr - dr
        if cr < 0:
            cr, dr = 0.0, dr - cr
        if not dr and not cr:
            continue
        out.append({"name": name, "number": number, "debit": round(dr, 2), "credit": round(cr, 2)})
    if not out:
        raise TrialBalanceRefused("That trial balance has no balances to bring forward.")
    return out, as_of


def _ai_place(names: list[str], accounts: list[Account]) -> dict[str, int]:
    """Ask the AI (when a key is set) which existing category each unmatched trial balance account is."""
    from .ai import llm

    if not names or not llm.provider():
        return {}
    catalog = [{"id": a.id, "number": a.code, "name": a.name, "kind": subtypes.BY_KEY.get(a.detail or "", ("", "", "", "", ""))[1]} for a in accounts]
    out = llm.complete_json(
        "Match each trial balance account to the existing category it is, by meaning. Only use ids from the list; use null if none fits.\n"
        f"Trial balance accounts: {json.dumps(names)}\nCategories: {json.dumps(catalog)}\n"
        'Answer JSON {"matches": {"<trial balance account>": <category id or null>}}'
    )
    ids = {a.id for a in accounts}
    matches = (out or {}).get("matches") or {}
    return {k: v for k, v in matches.items() if isinstance(v, int) and v in ids}


def preview(db: Session, lines: list[dict], as_of: date | None) -> dict:
    """Kira' TrialBalancePreview: lines matched to categories, and the changes the chart needs."""
    accounts = list(db.scalars(select(Account).where(Account.active.is_(True))))
    by_code = {a.code: a for a in accounts}
    by_name = {_norm(a.name): a for a in accounts}
    out_lines, changes, unmatched = [], [], []
    for i, line in enumerate(lines):
        key = f"l{i + 1}"
        hit = by_code.get(re.sub(r"\s+", "", line.get("number") or "")) if line.get("number") else None
        if hit is not None and _norm(hit.name) != _norm(line["name"]):
            changes.append({"id": f"c{len(changes) + 1}", "kind": "reviseAccountName", "category_id": hit.id, "current_name": hit.name,
                            "suggested_name": line["name"][:120], "line_id": key})
        if hit is None:
            hit = by_name.get(_norm(line["name"]))
        if hit is None:
            close = difflib.get_close_matches(_norm(line["name"]), list(by_name), n=1, cutoff=CLOSE_MATCH)
            hit = by_name[close[0]] if close else None
        out_lines.append({"id": key, "account_name": line["name"], "account_number": line.get("number", ""), "category_id": hit.id if hit else None,
                          "debit": line["debit"], "credit": line["credit"]})
        if hit is None:
            unmatched.append(out_lines[-1])
    placed = _ai_place([l["account_name"] for l in unmatched], accounts)
    for line in unmatched:
        if line["account_name"] in placed:
            line["category_id"] = placed[line["account_name"]]
            line["matched_by"] = "ai"
            continue
        detail = coa_import.classify(coa_import.SourceAccount(number=line["account_number"], name=line["account_name"]))
        changes.append({"id": f"c{len(changes) + 1}", "kind": "addAccount", "name": line["account_name"][:120], "number": line["account_number"][:12],
                        "detail": detail, "type_label": subtypes.BY_KEY[detail][1], "group": subtypes.BY_KEY[detail][2], "line_id": line["id"]})
    names = {a.id: a for a in accounts}
    for line in out_lines:
        a = names.get(line.get("category_id"))
        line["category"] = {"id": a.id, "name": a.name, "number": a.code, "group": subtypes.group_key(a.type, a.subtype)} if a else None
    debit = round(sum(l["debit"] for l in out_lines), 2)
    credit = round(sum(l["credit"] for l in out_lines), 2)
    return {"status": "ready", "as_of": as_of.isoformat() if as_of else "", "lines": out_lines, "changes": changes,
            "totals": {"debit": debit, "credit": credit, "balanced": debit == credit and debit != 0}}


def apply_changes(db: Session, changes: list[dict], accepted: set[str]) -> dict:
    """Kira' amendChartOfAccountsFromTrialBalance: create the accepted new categories, rename the accepted ones."""
    from .main import _next_code

    created = renamed = 0
    for ch in changes:
        if ch["id"] not in accepted:
            continue
        if ch["kind"] == "reviseAccountName":
            acct = db.get(Account, ch["category_id"])
            if acct:
                acct.name = ch["suggested_name"][:120]
                renamed += 1
        elif ch["kind"] == "addAccount":
            type_, subtype = coa_import.kira_kind(ch["detail"])
            if subtype == "suspense" and db.scalar(select(Account.id).where(Account.subtype == "suspense", Account.type == type_)):
                subtype = subtypes.BY_KEY[ch["detail"]][4]
            code = re.sub(r"\s+", "", ch.get("number") or "")
            if not code or db.scalar(select(Account.id).where(Account.code == code)):
                code = _next_code(db, type_, subtype)
            db.add(Account(code=code, name=ch["name"], type=type_, subtype=subtype, detail=ch["detail"], description="Added from trial balance"))
            db.flush()
            created += 1
    return {"created_count": created, "renamed_count": renamed}


def approve(db: Session, lines: list[dict], start: date, by: str) -> int:
    """Kira' approveOpeningBalances: one entry, the day before the start date, that must balance."""
    total_dr = round(sum(float(l.get("debit") or 0) for l in lines), 2)
    total_cr = round(sum(float(l.get("credit") or 0) for l in lines), 2)
    if total_dr != total_cr or not total_dr:
        raise TrialBalanceRefused("Opening balance totals must be equal: debits and credits need to match.")
    entry_lines = []
    for l in lines:
        acct = db.get(Account, int(l["category_id"])) if l.get("category_id") else None
        if acct is None:
            raise TrialBalanceRefused("Every line needs a category before the opening balances can be saved.")
        entry_lines.append((acct.id, round(float(l.get("debit") or 0) * 100), round(float(l.get("credit") or 0) * 100), None))
    entry = post_entry(db, start - timedelta(days=1), "Opening balances", "opening", entry_lines)
    entry.kind, entry.created_by = "journal", by
    db.flush()
    return entry.id


def from_bukku(db: Session, source: list[coa_import.SourceAccount]) -> list[dict]:
    """Bukku's own balances (as it reports them now), as trial balance lines on the imported categories."""
    by_code = {a.code: a for a in db.scalars(select(Account))}
    lines = []
    for s in source:
        if s.balance in (None, 0):
            continue
        acct = by_code.get(re.sub(r"\s+", "", s.number))
        debit_normal = acct.type in ("asset", "expense") if acct else coa_import.kira_kind(coa_import.classify(s))[0] in ("asset", "expense")
        amount = abs(s.balance)
        positive = s.balance > 0
        dr = amount if positive == debit_normal else 0.0
        cr = 0.0 if dr else amount
        lines.append({"name": s.name, "number": s.number, "debit": round(dr, 2), "credit": round(cr, 2)})
    return lines
