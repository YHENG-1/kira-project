"""Charts of accounts: the one Kira creates ("Start Fresh"), and importing an existing one.

Kira' import (recorded 2026-11-15 from its setup code): you upload "a PDF, spreadsheet, image, or document"; its
servers read it in the background (status Previewing) into accounts {name, number, description, type, parent}; you
review the preview and Import (approveChartOfAccountsImport → categoryCount). Kira reads CSV and Excel files itself,
PDFs by their text, and PDFs or images with the AI reader when an AI key is set (as Kira reads any document).
Every account's type is mapped onto Kira' eight groups and detailed subtypes, from the type the old system gave it
(QuickBooks, Xero, Bukku or Kira wording) and, within its group, from its name.
"""
from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from dataclasses import dataclass, field
from xml.etree import ElementTree as ET

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import coa_default, subtypes
from .models import Account, CategoryGroup


class ImportRefused(ValueError):
    pass


# ---------------------------------------------------------------- Start Fresh
def kira_kind(detail: str, name: str = "") -> tuple[str, str]:
    """Kira's (type, subtype) for a detailed subtype. The first Uncategorized Income / Expense are where money waits."""
    _, _, _, type_, subtype = subtypes.BY_KEY[detail]
    if detail == "uncategorized_expenses" or (detail == "uncategorized_income"):
        subtype = "suspense"
    return type_, subtype


def apply_fresh(db: Session) -> int:
    """Create Kira' default chart (only on empty books)."""
    if db.scalar(select(Account.id).limit(1)):
        raise ImportRefused("These books already have categories.")
    for key, code, description in coa_default.GROUPS:
        row = db.get(CategoryGroup, key) or CategoryGroup(key=key)
        row.code, row.description = code, description
        db.add(row)
    by_number: dict[str, Account] = {}
    for number, name, detail, parent, description in coa_default.CATEGORIES:
        type_, subtype = kira_kind(detail, name)
        acct = Account(code=number, name=name, type=type_, subtype=subtype, description=description, detail=detail,
                       is_system=subtype == "suspense", parent_id=by_number[parent].id if parent else None)
        db.add(acct)
        db.flush()
        by_number[number] = acct
    return len(coa_default.CATEGORIES)


# ---------------------------------------------------------------- reading a file
def read_xlsx(data: bytes) -> list[list[str]]:
    """The first worksheet of an .xlsx file, as rows of text (no spreadsheet library needed)."""
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", ns):
                shared.append("".join(t.text or "" for t in si.iter(f"{{{ns['m']}}}t")))
        sheets = sorted(n for n in z.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml"))
        if not sheets:
            return []
        root = ET.fromstring(z.read(sheets[0]))
    rows: list[list[str]] = []
    for r in root.iter(f"{{{ns['m']}}}row"):
        cells: dict[int, str] = {}
        for c in r.findall("m:c", ns):
            ref = c.get("r", "")
            col = 0
            for ch in re.match(r"[A-Z]+", ref).group(0) if re.match(r"[A-Z]+", ref) else "":
                col = col * 26 + ord(ch) - 64
            v = c.find("m:v", ns)
            text = ""
            if c.get("t") == "s" and v is not None:
                text = shared[int(v.text)]
            elif c.get("t") == "inlineStr":
                text = "".join(t.text or "" for t in c.iter(f"{{{ns['m']}}}t"))
            elif v is not None:
                text = v.text or ""
            cells[max(col, 1) - 1] = text.strip()
        if cells:
            rows.append([cells.get(i, "") for i in range(max(cells) + 1)])
    return rows


def read_table(filename: str, data: bytes) -> list[list[str]]:
    name = filename.lower()
    if name.endswith((".xlsx", ".xlsm")):
        return read_xlsx(data)
    if name.endswith((".csv", ".txt", ".tsv")):
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("cp1252", errors="replace")  # a CSV saved by Excel on Windows
        # Excel writes ";" between columns where the comma is the decimal mark (its regional settings), so the
        # separator is whichever of tab, ";" and "," splits the header line most.
        head = next((line for line in text.splitlines() if line.strip()), "")
        sep = "\t" if name.endswith(".tsv") else max(("\t", ";", ","), key=lambda c: (head.count(c), c == ","))
        return [[c.strip() for c in row] for row in csv.reader(io.StringIO(text), csv.excel, delimiter=sep)]
    if name.endswith(".pdf"):
        return _pdf_rows(data)
    raise ImportRefused("That file type isn’t supported. Upload a PDF, spreadsheet, image, or document")


def _pdf_rows(data: bytes) -> list[list[str]]:
    """A PDF chart printout: each line split where the columns are (2+ spaces or tab)."""
    import pymupdf

    rows = []
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        for page in doc:
            for line in page.get_text("text").splitlines():
                parts = [p.strip() for p in re.split(r"\s{2,}|\t", line) if p.strip()]
                if parts:
                    rows.append(parts)
    return rows


HEAD_WORDS = {
    "number": ("code", "*code", "account code", "account number", "number", "acct", "account #", "no", "no.", "account no", "display number", "category #", "category number"),
    "name": ("name", "*name", "account", "account name", "category", "category name", "full name", "title"),
    "type": ("type", "*type", "account type", "class", "category type", "group", "classification"),
    "detail": ("detail type", "subtype", "sub type", "system type", "detail"),
    "description": ("description", "memo", "notes"),
    "parent": ("parent", "parent account", "parent code", "sub-account of", "subaccount of", "parent category", "parent number"),
}


def _header_map(row: list[str]) -> dict[str, int]:
    found: dict[str, int] = {}
    for i, cell in enumerate(row):
        c = cell.strip().lower()
        for field_, words in HEAD_WORDS.items():
            if c in words and field_ not in found:
                found[field_] = i
                break
    return found


@dataclass
class SourceAccount:
    number: str
    name: str
    type_text: str = ""
    detail_text: str = ""
    description: str = ""
    parent: str = ""  # the parent's number or name, as the file gives it
    balance: float | None = None
    extra: dict = field(default_factory=dict)


def rows_to_accounts(rows: list[list[str]]) -> list[SourceAccount]:
    """Find the header row (it names the columns), then read each account under it. QuickBooks' "Parent:Child"
    names and indented children are understood too."""
    head_at, cols = None, {}
    for i, row in enumerate(rows[:30]):
        m = _header_map(row)
        if "name" in m and len(m) >= 2:
            head_at, cols = i, m
            break
    out: list[SourceAccount] = []
    if head_at is None:
        # No header: "1000 Cash at Bank Bank" style lines.
        for row in rows:
            text = " ".join(row)
            m = re.match(r"^\s*(\d[\d\-.]{1,11})\s+(.+?)\s*$", text)
            if m:
                out.append(SourceAccount(number=m.group(1), name=m.group(2)))
        return out
    for row in rows[head_at + 1:]:
        get = lambda k: (row[cols[k]].strip() if k in cols and cols[k] < len(row) else "")
        name = get("name")
        if not name or name.lower() in ("total", "totals"):
            continue
        number = get("number")
        if not number:
            m = re.match(r"^(\d[\d\-.]{1,11})\s+(.+)$", name)
            if m:
                number, name = m.group(1), m.group(2)
        parent = get("parent")
        if ":" in name and not parent:  # QuickBooks "Parent:Child"
            parent, _, name = name.rpartition(":")
            parent = parent.split(":")[-1].strip()
        out.append(SourceAccount(number=number, name=name.strip(), type_text=get("type"), detail_text=get("detail"),
                                 description=get("description"), parent=parent.strip()))
    return out


def ai_read(filename: str, data: bytes) -> list[SourceAccount] | None:
    """PDFs and images read by the AI reader (as Kira reads any document), when an AI key is set."""
    from .ai import llm

    if not llm.provider():
        return None
    images: list[bytes]
    if filename.lower().endswith(".pdf"):
        import pymupdf

        with pymupdf.open(stream=data, filetype="pdf") as doc:
            images = [page.get_pixmap(dpi=110).tobytes("png") for page in list(doc)[:6]]
    else:
        images = [data]
    out = llm.complete_with_images(
        "This is a chart of accounts. Return JSON {\"accounts\": [{\"number\": str, \"name\": str, \"type\": str, \"parent\": str, \"description\": str}]}"
        " with every account in order; type is the account type as written (e.g. Bank, Current Asset, Expense); parent is the parent account's"
        " number or name if it is a sub-account, else empty. Do not invent accounts.",
        images,
    )
    if not out or not isinstance(out.get("accounts"), list):
        return None
    return [SourceAccount(number=str(a.get("number") or "").strip(), name=str(a.get("name") or "").strip(), type_text=str(a.get("type") or ""),
                          parent=str(a.get("parent") or ""), description=str(a.get("description") or "")) for a in out["accounts"] if a.get("name")]


def read_file(filename: str, data: bytes) -> list[SourceAccount]:
    name = filename.lower()
    if name.endswith((".png", ".jpg", ".jpeg", ".webp", ".gif", ".heic")):
        found = ai_read(filename, data)
        if found is None:
            raise ImportRefused("We couldn’t read that document. Please try uploading again (images need the AI reader: add an AI key in Settings).")
        return found
    accounts = rows_to_accounts(read_table(filename, data))
    if name.endswith(".pdf") and len(accounts) < 3:
        accounts = ai_read(filename, data) or accounts
    if not accounts:
        raise ImportRefused("We couldn’t read that document. Please try uploading again")
    return accounts


# ---------------------------------------------------------------- what kind each account is
# The other system's type wording -> Kira detail key (QuickBooks, Xero, Bukku, Kira, plain words).
TYPE_WORDS: list[tuple[tuple[str, ...], str]] = [
    (("my_epf_expense", "my_socso_expense", "my_eis_expense", "my_salary_expense", "payroll", "payroll expenses"), "payroll_expenses"),
    (("bank_cash", "bank", "cash", "bankaccounts", "cash and cash equivalents", "bank accounts"), "bank_accounts"),
    (("accounts_receivable", "accounts receivable", "accounts receivable (a/r)", "a/r", "receivable", "trade debtors", "debtors"), "accounts_receivable"),
    (("accounts_payable", "accounts payable", "accounts payable (a/p)", "a/p", "payable", "trade creditors", "creditors"), "accounts_payable"),
    (("credit_card", "credit card", "creditcards", "credit cards"), "credit_cards"),
    (("inventory", "stock"), "inventory"),
    (("prepayment", "prepaid", "prepaidexpenses"), "prepaid_expenses"),
    (("fixed_assets", "fixed asset", "fixed assets", "property, plant and equipment", "ppe", "fixedassets"), "fixed_assets"),
    (("depreciation", "depreciatn"), "depreciation_amortization"),
    (("current_assets", "current asset", "other current assets", "other current asset", "current", "othercurrentassets"), "other_current_assets"),
    (("non_current_assets", "non-current asset", "noncurrent", "non current asset", "other_assets", "other assets", "other asset", "long term assets", "otherlongtermassets"), "other_long_term_assets"),
    (("current_liabilities", "current liability", "currliab", "other current liabilities", "other current liability", "liability", "othercurrentliabilities"), "other_current_liabilities"),
    (("non_current_liabilities", "non-current liability", "termliab", "long term liabilities", "long-term liabilities", "long term liability", "longtermdebt"), "long_term_debt"),
    (("equity", "owner's equity", "owners equity", "capital", "ownersequity"), "owners_equity"),
    (("income", "revenue", "sales", "salesrevenue"), "sales_revenue"),
    (("other_income", "other income", "otherincome"), "other_misc_income"),
    (("cost_of_sales", "cost of sales", "cost of goods sold", "directcosts", "direct costs", "cogs", "costofgoodssold"), "cost_of_goods"),
    (("other expense", "other expenses", "otherexpenses"), "other_misc_expenses"),
    (("taxation", "tax", "taxes", "income tax"), "taxes"),
    (("expenses", "expense", "overhead", "overheads", "operating expenses"), "general_operations"),
]


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip().lower())


def classify(acct: SourceAccount) -> str:
    """The detailed subtype (Kira detail key) for an imported account."""
    def lookup(text: str) -> str:
        text = _norm(text)
        if not text:
            return ""
        compact = text.replace(" ", "").replace("_", "")
        for keys, key in TYPE_WORDS:
            if text in keys or compact in {k.replace(" ", "").replace("_", "") for k in keys}:
                return key
        return ""

    by_detail, by_type = lookup(acct.detail_text), lookup(acct.type_text)
    detail = by_detail or by_type
    # A system/detail type that would move the account to another kind (an asset tagged "depreciation") gives way to its type.
    if by_detail and by_type and subtypes.BY_KEY[by_detail][3] != subtypes.BY_KEY[by_type][3]:
        detail = by_type
    name = _norm(acct.name)
    if not detail:
        # No type given: guess from the number range (1 assets … 9 other expenses) and the name.
        first = (acct.number or "0")[:1]
        detail = {"1": "other_current_assets", "2": "other_current_liabilities", "3": "owners_equity", "4": "sales_revenue",
                  "5": "cost_of_goods", "6": "general_operations", "7": "general_operations", "8": "other_misc_income",
                  "9": "other_misc_expenses"}.get(first, "general_operations")
    # Within its group, the name narrows it (e.g. "Rent" under expenses is Facilities).
    if detail == "depreciation_amortization" and subtypes.BY_KEY.get(detail) is None:
        detail = "other_misc_expenses"
    if "accumulated depreciation" in name or "accumulated amortization" in name:
        detail = "fixed_assets" if "amortization" not in name else "intangible_assets"
    elif "retained earnings" in name:
        detail = "retained_earnings"
    elif "uncategori" in name or "suspense" in name or "ask my accountant" in name:
        group = subtypes.BY_KEY[detail][2]
        detail = {"asset": "uncategorized_assets", "equity": "uncategorized_equity", "revenue": "uncategorized_income",
                  "opex": "uncategorized_expenses", "cogs": "uncategorized_expenses"}.get(group, detail)
    type_, subtype = subtypes.BY_KEY[detail][3], subtypes.BY_KEY[detail][4]
    hinted = subtypes.default_detail(type_, subtype, acct.name)
    if hinted and subtypes.BY_KEY[hinted][2] == subtypes.BY_KEY[detail][2] and detail in (
        "general_operations", "other_current_assets", "other_current_liabilities", "owners_equity", "sales_revenue", "cost_of_goods", "other_long_term_assets"
    ):
        detail = hinted
    return detail


# ---------------------------------------------------------------- the preview Kira shows, and importing it
def preview(accounts: list[SourceAccount]) -> list[dict]:
    """Kira' ChartOfAccountsImportPreview.accounts: id, name, description, displayNumber, parentCategoryId, type
    (Kira adds the detailed subtype and its group so the review can show them)."""
    seen, out = set(), []
    keys = {}
    for i, a in enumerate(accounts):
        key = f"a{i + 1}"
        keys.setdefault(_norm(a.number), key) if a.number else None
        keys.setdefault(_norm(a.name), key)
    for i, a in enumerate(accounts):
        key = f"a{i + 1}"
        ident = (_norm(a.number), _norm(a.name))
        if ident in seen:
            continue
        seen.add(ident)
        detail = classify(a)
        parent_key = keys.get(_norm(a.parent)) if a.parent else None
        if parent_key == key:
            parent_key = None
        out.append({
            "id": key, "name": a.name[:120], "number": a.number[:12], "description": a.description[:300], "detail": detail,
            "group": subtypes.BY_KEY[detail][2], "type_label": subtypes.BY_KEY[detail][1], "parent_id": parent_key,
            "source_type": a.type_text, "balance": a.balance,
        })
    return out


REQUIRED = [  # what Kira's books need, whatever the old chart had: (detail, name, number)
    ("accounts_receivable", "Accounts Receivable", "12000"),
    ("accounts_payable", "Accounts Payable", "21000"),
    ("retained_earnings", "Retained Earnings", "38000"),
    ("uncategorized_income", "Uncategorized Income", "49999"),
    ("uncategorized_expenses", "Uncategorized Expense", "69999"),
]


def apply_import(db: Session, accounts: list[dict]) -> int:
    """Create the previewed accounts as categories (parents first), keeping their numbers where free, then add what
    Kira's books need if the old chart lacked it. Returns how many categories were created."""
    from .main import _next_code

    if db.scalar(select(Account.id).limit(1)):
        raise ImportRefused("These books already have categories.")
    for key, code, description in coa_default.GROUPS:
        row = db.get(CategoryGroup, key) or CategoryGroup(key=key)
        row.code, row.description = code, description
        db.add(row)
    made: dict[str, Account] = {}
    used: set[str] = set()
    pending = list(accounts)
    suspense_done = {"expense": False, "revenue": False}
    created = 0
    for _ in range(len(pending) + 1):
        later = []
        for a in pending:
            if a.get("parent_id") and a["parent_id"] not in made and any(p["id"] == a["parent_id"] for p in accounts):
                later.append(a)
                continue
            detail = a["detail"]
            type_, subtype = subtypes.BY_KEY[detail][3], subtypes.BY_KEY[detail][4]
            if detail in ("uncategorized_expenses", "uncategorized_income") and not suspense_done[type_]:
                subtype, suspense_done[type_] = "suspense", True
            parent = made.get(a.get("parent_id") or "")
            if parent is not None and parent.type != type_:
                parent = None
            code = re.sub(r"\s+", "", a.get("number") or "")[:12]
            if not code or code in used:
                db.flush()
                code = _next_code(db, type_, subtype)
            used.add(code)
            acct = Account(code=code, name=a["name"][:120] or code, type=type_, subtype=subtype, description=a.get("description", "")[:300],
                           detail=detail, is_system=subtype == "suspense", parent_id=parent.id if parent else None)
            db.add(acct)
            db.flush()
            made[a["id"]] = acct
            created += 1
        if not later:
            break
        pending = later
    kinds = {(acc.detail, acc.subtype) for acc in made.values()}
    have = {d for d, _ in kinds}
    for detail, name, number in REQUIRED:
        type_, subtype = kira_kind(detail)
        needed = detail in have if subtype != "suspense" else any(acc.subtype == "suspense" and acc.type == type_ for acc in made.values())
        if not needed:
            code = number if number not in used else _next_code(db, type_, subtype)
            db.add(Account(code=code, name=name, type=type_, subtype=subtype, detail=detail, is_system=subtype == "suspense",
                           description="Added by Kira: every ledger needs one."))
            used.add(code)
            created += 1
    db.flush()
    return created


def to_json(accounts: list[SourceAccount]) -> str:
    return json.dumps([a.__dict__ for a in accounts])


def from_json(text: str) -> list[SourceAccount]:
    return [SourceAccount(**a) for a in json.loads(text or "[]")]
