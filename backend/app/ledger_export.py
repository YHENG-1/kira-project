"""Kira' Ledger ⋮ menu (recorded 2026-11-15 in the user's account): Download CSV, Export CSV to Vault and
Download Financial Package… (period, PDF or Excel, General Ledger / Trial Balance / Profit & Loss / Balance Sheet /
Cash Flows / AR Aging / AP Aging, all ticked by default). Everything is worked out from the posted journal lines."""
from __future__ import annotations

import csv
import io
import zipfile
from collections import defaultdict
from datetime import date, timedelta
from xml.sax.saxutils import escape

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .db import utcnow
from .models import Account, Company, JournalEntry, JournalLine, Party

PARTS = ("general_ledger", "trial_balance", "profit_and_loss", "balance_sheet", "cash_flows", "ar_aging", "ap_aging")
PART_TITLES = {
    "general_ledger": "General Ledger", "trial_balance": "Trial Balance", "profit_and_loss": "Profit & Loss",
    "balance_sheet": "Balance Sheet", "cash_flows": "Cash Flows", "ar_aging": "AR Aging", "ap_aging": "AP Aging",
}
DEBIT_NORMAL = ("asset", "expense")


def _money(cents: int) -> float:
    return round(cents / 100, 2)


def _company(db: Session) -> str:
    c = db.scalar(select(Company))
    return c.name if c else "Kira"


def _period_label(start: date, end: date) -> str:
    if start.day == 1 and end == (date(end.year + (end.month == 12), end.month % 12 + 1, 1) - timedelta(days=1)):
        if start.year == end.year and start.month == end.month:
            return start.strftime("%B %Y")
        months = (end.year - start.year) * 12 + end.month - start.month + 1
        if months == 3 and start.month in (1, 4, 7, 10):
            return f"Q{(start.month - 1) // 3 + 1} {start.year}"
        if months == 12 and start.month == 1:
            return str(start.year)
    return f"{start.strftime('%b')} {start.day}, {start.year} – {end.strftime('%b')} {end.day}, {end.year}"


def _entries(db: Session, start: date | None, end: date):
    q = select(JournalEntry).options(selectinload(JournalEntry.lines)).where(JournalEntry.date <= end)
    if start is not None:
        q = q.where(JournalEntry.date >= start)
    return db.scalars(q.order_by(JournalEntry.date, JournalEntry.id)).all()


def _balances(db: Session, end: date, start: date | None = None) -> dict[int, int]:
    """debit - credit per account over the range."""
    out: dict[int, int] = defaultdict(int)
    for e in _entries(db, start, end):
        for l in e.lines:
            out[l.account_id] += l.debit_cents - l.credit_cents
    return out


def _accounts(db: Session) -> dict[int, Account]:
    return {a.id: a for a in db.scalars(select(Account).order_by(Account.code))}


def _parties(db: Session) -> dict[int, str]:
    return {p.id: p.name for p in db.scalars(select(Party))}


# ---------------------------------------------------------------- Download CSV / Export CSV to Vault
LEDGER_COLUMNS = ["Date", "Transaction", "Reference", "Description", "Party", "Category Number", "Category", "Debit", "Credit", "Source"]


def ledger_csv(db: Session, start: date, end: date) -> str:
    accts, parties = _accounts(db), _parties(db)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(LEDGER_COLUMNS)
    for e in _entries(db, start, end):
        for l in e.lines:
            a = accts.get(l.account_id)
            w.writerow([
                e.date.isoformat(), e.id, e.reference or "", (l.description or e.memo or "").strip(), parties.get(l.party_id, ""),
                a.code if a else "", a.name if a else "", f"{l.debit_cents / 100:.2f}" if l.debit_cents else "",
                f"{l.credit_cents / 100:.2f}" if l.credit_cents else "", e.source,
            ])
    return buf.getvalue()


def ledger_filename(start: date, end: date) -> str:
    return f"Ledger {_period_label(start, end)}.csv".replace("/", "-")


# Banks & Cards' account ⋮ (recorded 2026-11-15): one account's lines, newest first, in Kira' columns, named
# "<workspace>_<start>_<end>.csv". Split Category is the other side of the entry (blank number when it has none).
ACCOUNT_COLUMNS = ["Category #", "Category Name", "Split Category #", "Split Category Name", "Party Name", "Date", "Debit",
                   "Credit", "Memo", "Department", "Location"]


def account_csv(db: Session, account_id: int, start: date, end: date) -> str:
    from .models import Dimension

    accts, parties = _accounts(db), _parties(db)
    if account_id not in accts:
        raise ValueError("That category doesn't exist.")
    dims = {d.id: d.name for d in db.scalars(select(Dimension))}
    me = accts[account_id]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(ACCOUNT_COLUMNS)
    entries = sorted(_entries(db, start, end), key=lambda e: (e.date, e.id), reverse=True)
    for e in entries:
        for l in e.lines:
            if l.account_id != account_id:
                continue
            others = [accts.get(o.account_id) for o in e.lines if o.id != l.id and o.account_id != account_id]
            others = [o for o in others if o]
            if len(others) == 1:
                split_no, split_name = others[0].code or "", others[0].name
            elif others:
                split_no, split_name = "", f"Split ({len(others)})"
            else:
                split_no, split_name = "", ""
            party = parties.get(l.party_id) or next((parties.get(o.party_id) for o in e.lines if o.party_id), "") or ""
            w.writerow([
                me.code or "", me.name, split_no, split_name, party, e.date.isoformat(),
                f"{l.debit_cents / 100:.2f}" if l.debit_cents else "", f"{l.credit_cents / 100:.2f}" if l.credit_cents else "",
                (l.description or e.memo or "").strip(), dims.get(l.department_id, ""), dims.get(l.location_id, ""),
            ])
    return buf.getvalue()


def account_filename(db: Session, start: date, end: date) -> str:
    import re

    slug = re.sub(r"[^a-z0-9]+", "-", _company(db).lower()).strip("-") or "kira"
    return f"{slug}_{start.isoformat()}_{end.isoformat()}.csv"


def export_to_vault(db: Session, start: date, end: date, by: str, account_id: int | None = None):
    from .vault import STATUS_STORED
    from .models import Document

    if account_id is None:
        data, name, note = ledger_csv(db, start, end).encode("utf-8-sig"), ledger_filename(start, end), "Exported from the Ledger"
    else:
        data, name = account_csv(db, account_id, start, end).encode("utf-8-sig"), account_filename(db, start, end)
        note = f"Exported from Banks & Cards ({_accounts(db)[account_id].name})"
    doc = Document(filename=name, content=data, size=len(data), uploaded_by=by,
                   uploaded_at=utcnow(), kind="document", status=STATUS_STORED, note=note)
    db.add(doc)
    db.flush()
    return doc


# ---------------------------------------------------------------- the package's sections, as plain tables
def _section(title: str, columns: list[str], rows: list[list], money_cols: set[int], bold_rows: set[int] = frozenset()) -> dict:
    return {"title": title, "columns": columns, "rows": rows, "money": money_cols, "bold": set(bold_rows)}


def general_ledger(db: Session, start: date, end: date) -> dict:
    accts, parties = _accounts(db), _parties(db)
    opening = _balances(db, start - timedelta(days=1))
    lines_by: dict[int, list] = defaultdict(list)
    for e in _entries(db, start, end):
        for l in e.lines:
            lines_by[l.account_id].append((e, l))
    rows, bold = [], set()
    for aid, a in accts.items():
        if aid not in lines_by and not opening.get(aid):
            continue
        sign = 1 if a.type in DEBIT_NORMAL else -1
        bal = opening.get(aid, 0) * sign
        bold.add(len(rows))
        rows.append([f"{a.code} {a.name}", "", "", None, None, None])
        rows.append(["", "", "Opening balance", None, None, _money(bal)])
        for e, l in lines_by.get(aid, []):
            bal += (l.debit_cents - l.credit_cents) * sign
            rows.append([e.date.isoformat(), parties.get(l.party_id, ""), (l.description or e.memo or "").strip(),
                         _money(l.debit_cents) if l.debit_cents else None, _money(l.credit_cents) if l.credit_cents else None, _money(bal)])
        bold.add(len(rows))
        rows.append(["", "", f"Ending balance — {a.name}", None, None, _money(bal)])
    return _section("General Ledger", ["Date", "Party", "Description", "Debit", "Credit", "Balance"], rows, {3, 4, 5}, bold)


def trial_balance(db: Session, start: date, end: date) -> dict:
    accts = _accounts(db)
    bal = _balances(db, end)
    rows, td, tc = [], 0, 0
    for aid, a in accts.items():
        v = bal.get(aid, 0)
        if not v:
            continue
        d, c = (v, 0) if v > 0 else (0, -v)
        td, tc = td + d, tc + c
        rows.append([a.code, a.name, _money(d) if d else None, _money(c) if c else None])
    rows.append(["", "Total", _money(td), _money(tc)])
    return _section("Trial Balance", ["Number", "Category", "Debit", "Credit"], rows, {2, 3}, {len(rows) - 1})


def _pnl_groups(db: Session, start: date | None, end: date):
    accts = _accounts(db)
    bal = _balances(db, end, start)
    groups = [("Revenue", lambda a: a.type == "revenue"), ("Cost of Goods Sold", lambda a: a.type == "expense" and a.subtype == "cogs"),
              ("Operating Expenses", lambda a: a.type == "expense" and a.subtype != "cogs")]
    out = []
    for title, keep in groups:
        rows = [(a, (-bal.get(aid, 0) if a.type == "revenue" else bal.get(aid, 0))) for aid, a in accts.items() if keep(a) and bal.get(aid)]
        out.append((title, rows, sum(v for _, v in rows)))
    return out


def profit_and_loss(db: Session, start: date, end: date) -> dict:
    rows, bold = [], set()
    groups = _pnl_groups(db, start, end)
    for title, items, total in groups:
        bold.add(len(rows))
        rows.append([title, None])
        rows += [[f"   {a.name}", _money(v)] for a, v in items]
        bold.add(len(rows))
        rows.append([f"Total {title}", _money(total)])
    rev, cogs, opex = (g[2] for g in groups)
    for label, v in (("Gross Profit", rev - cogs), ("Net Income", rev - cogs - opex)):
        bold.add(len(rows))
        rows.append([label, _money(v)])
    return _section("Profit & Loss", ["", "Amount"], rows, {1}, bold)


def balance_sheet(db: Session, start: date, end: date) -> dict:
    accts = _accounts(db)
    bal = _balances(db, end)
    # Revenue and expenses since the books began, not yet closed to equity: credit minus debit.
    net_income = -sum(bal.get(aid, 0) for aid, a in accts.items() if a.type in ("revenue", "expense"))
    rows, bold, totals = [], set(), {}
    for t, title in (("asset", "Assets"), ("liability", "Liabilities"), ("equity", "Equity")):
        bold.add(len(rows))
        rows.append([title, None])
        total = 0
        for aid, a in accts.items():
            if a.type != t or not bal.get(aid):
                continue
            v = bal[aid] if t == "asset" else -bal[aid]
            total += v
            rows.append([f"   {a.name}", _money(v)])
        if t == "equity":
            rows.append(["   Net Income (Retained Earnings)", _money(net_income)])
            total += net_income
        totals[t] = total
        bold.add(len(rows))
        rows.append([f"Total {title}", _money(total)])
    bold.add(len(rows))
    rows.append(["Total Liabilities & Equity", _money(totals["liability"] + totals["equity"])])
    return _section("Balance Sheet", ["", f"As of {end:%b} {end.day}, {end.year}"], rows, {1}, bold)


def cash_flows(db: Session, start: date, end: date) -> dict:
    from .reports import cash_flow

    cf = cash_flow(db, start, end)
    rows, bold = [], set()
    for block in cf["blocks"]:
        if block["type"] == "section":
            bold.add(len(rows))
            rows.append([block["title"], None])
            rows += [[f"   {r['name']}", r["total"]] for r in block["rows"]]
            bold.add(len(rows))
            rows.append([f"Total {block['title']}", block["total"]])
        else:
            bold.add(len(rows))
            value = block["values"][0] if block["key"] == "beginning_cash" else block["values"][-1] if block["key"] == "ending_cash" else block["total"]
            rows.append([block["title"], value])
    return _section("Cash Flows", ["", "Amount"], rows, {1}, bold)


def _aging(db: Session, kind: str, end: date) -> dict:
    from .aging import BUCKETS, aging

    data = aging(db, kind, end)
    rows, bold = [], set()
    for p in data["parties"]:
        for r in p["rows"]:
            vals = [None] * 5
            vals[r["bucket"]] = r["amount"]
            rows.append([p["name"], r["number"], r["date"], r["due_date"], *vals])
        bold.add(len(rows))
        rows.append([f"Total {p['name']}", "", "", "", *[t or None for t in p["totals"]]])
    bold.add(len(rows))
    rows.append(["Total", "", "", "", *[b["amount"] or None for b in data["buckets"]]])
    title = "AR Aging" if kind == "ar" else "AP Aging"
    return _section(title, ["Party", "Number", "Date", "Due Date", *BUCKETS], rows, {4, 5, 6, 7, 8}, bold)


BUILDERS = {
    "general_ledger": general_ledger, "trial_balance": trial_balance, "profit_and_loss": profit_and_loss,
    "balance_sheet": balance_sheet, "cash_flows": cash_flows,
    "ar_aging": lambda db, s, e: _aging(db, "ar", e), "ap_aging": lambda db, s, e: _aging(db, "ap", e),
}


def package(db: Session, start: date, end: date, parts: list[str], fmt: str) -> tuple[bytes, str, str]:
    parts = [p for p in PARTS if p in parts]
    if not parts:
        raise ValueError("Choose at least one report.")
    if fmt not in ("pdf", "xlsx"):
        raise ValueError("Choose PDF or Excel.")
    if end < start:
        raise ValueError("The period's end is before its start.")
    sections = [BUILDERS[p](db, start, end) for p in parts]
    label, company = _period_label(start, end), _company(db)
    name = f"{company} Financial Package {label}".replace("/", "-")
    if fmt == "pdf":
        return _pdf(sections, company, label), f"{name}.pdf", "application/pdf"
    return _xlsx(sections, company, label), f"{name}.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


# ---------------------------------------------------------------- PDF (reportlab)
def _fmt(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float) or isinstance(v, int) and not isinstance(v, bool):
        return f"-RM {abs(v):,.2f}" if v < 0 else f"RM {v:,.2f}"
    return str(v)


def _pdf(sections: list[dict], company: str, label: str) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=40, rightMargin=40, topMargin=40, bottomMargin=40,
                            title=f"{company} Financial Package {label}", author="Kira")
    st = getSampleStyleSheet()
    navy = colors.HexColor("#32497f")
    story = [Paragraph(f"<font color='#32497f'>{escape(company)}</font>", st["Title"]),
             Paragraph(f"<font color='#5b6d99'>Financial Package · {escape(label)}</font>", st["Heading3"]), Spacer(1, 18)]
    story += [Paragraph(f"<font color='#32497f'>• {escape(s['title'])}</font>", st["Normal"]) for s in sections]
    for s in sections:
        story += [PageBreak(), Paragraph(f"<font color='#32497f'>{escape(s['title'])}</font>", st["Heading2"]),
                  Paragraph(f"<font color='#5b6d99'>{escape(company)} · {escape(label)}</font>", st["Normal"]), Spacer(1, 10)]
        data = [s["columns"]] + [[_fmt(v) for v in r] for r in s["rows"]]
        if len(data) == 1:
            data.append(["No activity in this period."] + [""] * (len(s["columns"]) - 1))
        t = Table(data, repeatRows=1, hAlign="LEFT")
        style = [("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8), ("FONT", (0, 1), (-1, -1), "Helvetica", 8),
                 ("TEXTCOLOR", (0, 0), (-1, -1), navy), ("LINEBELOW", (0, 0), (-1, 0), 0.6, navy),
                 ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f5f6f9")), ("VALIGN", (0, 0), (-1, -1), "TOP")]
        for c in s["money"]:
            style.append(("ALIGN", (c, 0), (c, -1), "RIGHT"))
        for r in s["bold"]:
            style.append(("FONT", (0, r + 1), (-1, r + 1), "Helvetica-Bold", 8))
        t.setStyle(TableStyle(style))
        story.append(t)
    doc.build(story)
    return buf.getvalue()


# ---------------------------------------------------------------- Excel (.xlsx written directly: a zip of XML)
def _col(n: int) -> str:
    s = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def _sheet_xml(section: dict, company: str, label: str) -> str:
    rows = [[company], [f"{section['title']} · {label}"], [], section["columns"]] + section["rows"]
    bold_rows = {0, 1, 3} | {r + 4 for r in section["bold"]}
    out = []
    for i, row in enumerate(rows):
        cells = []
        for j, v in enumerate(row):
            if v is None or v == "":
                continue
            ref = f"{_col(j)}{i + 1}"
            money = i >= 4 and j in section["money"] and isinstance(v, (int, float))
            style = (2 if i in bold_rows else 1) if money else (3 if i in bold_rows else 0)
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                cells.append(f'<c r="{ref}" s="{style}"><v>{v}</v></c>')
            else:
                cells.append(f'<c r="{ref}" s="{style}" t="inlineStr"><is><t xml:space="preserve">{escape(str(v))}</t></is></c>')
        out.append(f'<row r="{i + 1}">{"".join(cells)}</row>')
    widths = "".join(f'<col min="{j + 1}" max="{j + 1}" width="{40 if j in (0, 2) and len(section["columns"]) > 3 else 22}" customWidth="1"/>' for j in range(len(section["columns"])))
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            f'<cols>{widths}</cols><sheetData>{"".join(out)}</sheetData></worksheet>')


def _xlsx(sections: list[dict], company: str, label: str) -> bytes:
    names = [s["title"].replace("&", "and")[:31] for s in sections]
    ct = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
          '<Default Extension="xml" ContentType="application/xml"/>'
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
          + "".join(f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in range(len(sections)))
          + '</Types>')
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            '</Relationships>')
    wb = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
          + "".join(f'<sheet name="{escape(n)}" sheetId="{i + 1}" r:id="rId{i + 1}"/>' for i, n in enumerate(names))
          + '</sheets></workbook>')
    wb_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
               '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
               + "".join(f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i + 1}.xml"/>' for i in range(len(sections)))
               + f'<Relationship Id="rId{len(sections) + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
               '</Relationships>')
    styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
              '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
              '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;RM &quot;#,##0.00;-&quot;RM &quot;#,##0.00"/></numFmts>'
              '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
              '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
              '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
              '<cellXfs count="4"><xf/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/><xf fontId="1" applyFont="1"/></cellXfs>'
              '</styleSheet>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("_rels/.rels", rels)
        z.writestr("xl/workbook.xml", wb)
        z.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        z.writestr("xl/styles.xml", styles)
        for i, s in enumerate(sections):
            z.writestr(f"xl/worksheets/sheet{i + 1}.xml", _sheet_xml(s, company, label))
    return buf.getvalue()
