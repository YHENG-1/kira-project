"""Read a bank statement PDF on this computer, with rules rather than an outside service.

Layouts differ by bank, so this reads what it reasonably can: the summary figures, and
any line with a date and an amount. Reconfigure is there for what it gets wrong. Scanned
statements have no text to read and are refused.
"""
import re
from datetime import date, datetime

import pymupdf

MAX_BYTES = 10_000_000
MAX_PAGES = 50
ANY_YEAR = 2000  # For asking whether a line has a date at all, when the year doesn't matter.

_MONTH = r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?"
_DATE_FORMS = [
    (re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b"), "ymd"),
    (re.compile(r"\b(\d{1,2})/(\d{1,2})/(\d{2,4})\b"), "mdy"),
    (re.compile(rf"\b({_MONTH})\s+(\d{{1,2}}),?\s+(\d{{4}})\b", re.I), "Mdy"),
    (re.compile(rf"\b(\d{{1,2}})[\s-]({_MONTH})[\s-](\d{{4}})\b", re.I), "dMy"),
    (re.compile(rf"\b({_MONTH})\s+(\d{{1,2}})\b", re.I), "Md"),
    (re.compile(r"\b(\d{1,2})/(\d{1,2})\b"), "md"),
]
_MONEY = re.compile(r"(?<![\w.,])([+-]?)\s?(\(?)\$?\s?([+-]?)(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(\)?)\s?(CR|DR)?(?![\w%])", re.I)
_LABELS = {
    "opening": ("opening balance", "beginning balance", "starting balance", "previous balance", "balance forward"),
    "closing": ("closing balance", "ending balance", "new balance"),
    "deposits": ("total deposits", "deposits and credits", "deposits", "total credits", "money in"),
    "withdrawals": ("total withdrawals", "withdrawals and debits", "withdrawals", "total debits", "money out"),
}
_NOT_A_TRANSACTION = re.compile(
    r"opening balance|beginning balance|starting balance|previous balance|balance forward|closing balance"
    r"|ending balance|new balance|^total\b|statement period|account statement|page \d",
    re.I,
)
_STATUS_WORDS = re.compile(r"\b(settled|posted|pending|completed)\b", re.I)
_OUT_HEADINGS = re.compile(r"withdrawal|debit|money out|payments?\b", re.I)
_IN_HEADINGS = re.compile(r"deposit|credit|money in", re.I)


class UnreadablePdf(Exception):
    """The file can't be read as a statement, and the message says why."""


class NothingFound(UnreadablePdf):
    """It's a fine document, but these rules found nothing in it. An AI reader might."""


PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
JPEG_MAGIC = b"\xff\xd8\xff"


def as_pdf(data: bytes) -> bytes:
    """Photos and scans become one-page PDFs, so everything after this handles one format."""
    if len(data) > MAX_BYTES:
        raise UnreadablePdf("That file is over 10 MB.")
    kind = "png" if data.startswith(PNG_MAGIC) else "jpeg" if data.startswith(JPEG_MAGIC) else None
    if kind is None:
        return data
    try:
        with pymupdf.open(stream=data, filetype=kind) as image:
            return image.convert_to_pdf()
    except Exception as exc:
        raise UnreadablePdf("That image couldn't be opened.") from exc


def adds_up(parsed: dict, natural_sign: int) -> bool:
    """Whether the statement's figures agree with each other, so it was probably read right."""
    figures = parsed["figures"]
    rows = parsed["rows"]
    if not rows:
        return False
    closing = figures.get("closing", rows[-1]["balance_cents"])
    if closing is None:
        return False
    if any(r["amount_cents"] == 0 for r in rows):
        return False
    if "opening" not in figures:
        # With no opening balance to check against, the running balance has to be there instead.
        return all(r["balance_cents"] is not None for r in rows)
    return figures["opening"] + natural_sign * sum(r["amount_cents"] for r in rows) == closing


def _month_number(text: str) -> int:
    return datetime.strptime(text[:3].title(), "%b").month


def _dates_in(text: str, year: int | None) -> list[tuple[int, int, date]]:
    """(start, end, date) for each date in the text, full forms taking precedence."""
    found: list[tuple[int, int, date]] = []
    taken: list[tuple[int, int]] = []
    for pattern, form in _DATE_FORMS:
        for m in pattern.finditer(text):
            if any(m.start() < e and s < m.end() for s, e in taken):
                continue
            g = m.groups()
            try:
                if form == "ymd":
                    when = date(int(g[0]), int(g[1]), int(g[2]))
                elif form == "mdy":
                    y = int(g[2])
                    when = date(y + 2000 if y < 100 else y, int(g[0]), int(g[1]))
                elif form == "Mdy":
                    when = date(int(g[2]), _month_number(g[0]), int(g[1]))
                elif form == "dMy":
                    when = date(int(g[2]), _month_number(g[1]), int(g[0]))
                elif year is None:
                    continue
                elif form == "Md":
                    when = date(year, _month_number(g[0]), int(g[1]))
                else:
                    when = date(year, int(g[0]), int(g[1]))
            except ValueError:
                continue
            found.append((m.start(), m.end(), when))
            taken.append((m.start(), m.end()))
    return sorted(found)


def _money_in(text: str) -> list[dict]:
    out = []
    for m in _MONEY.finditer(text):
        lead, opening_paren, inner, whole, cents, closing_paren, suffix = m.groups()
        value = int(whole.replace(",", "")) * 100 + int(cents)
        sign = None
        if lead == "-" or inner == "-" or (opening_paren and closing_paren) or (suffix or "").upper() == "DR":
            sign = -1
        elif lead == "+" or inner == "+" or (suffix or "").upper() == "CR":
            sign = 1
        out.append({"start": m.start(), "end": m.end(), "cents": value, "sign": sign})
    return out


def _lines(page: pymupdf.Page) -> list[dict]:
    """The page's words grouped into visual lines, top to bottom."""
    words = sorted(page.get_text("words"), key=lambda w: ((w[1] + w[3]) / 2, w[0]))
    rows: list[list] = []
    for word in words:
        middle = (word[1] + word[3]) / 2
        if rows and abs((rows[-1][0][1] + rows[-1][0][3]) / 2 - middle) <= 3:
            rows[-1].append(word)
        else:
            rows.append([word])
    lines = []
    for row in rows:
        row.sort(key=lambda w: w[0])
        text = ""
        spans = []
        for word in row:
            if text:
                text += " "
            spans.append((len(text), len(text) + len(word[4]), word))
            text += word[4]
        lines.append({"text": text, "spans": spans, "rect": (row[0][0], min(w[1] for w in row), row[-1][2], max(w[3] for w in row))})
    return lines


def _x_at(line: dict, offset: int) -> float:
    for start, end, word in line["spans"]:
        if start <= offset < end:
            return word[0]
    return line["rect"][0]


def _rect_of(line: dict, start: int, end: int) -> tuple[float, float, float, float]:
    words = [w for s, e, w in line["spans"] if s < end and start < e] or [w for _, _, w in line["spans"]]
    return (min(w[0] for w in words), min(w[1] for w in words), max(w[2] for w in words), max(w[3] for w in words))


def _statement_year(text: str) -> int | None:
    years = [d.year for _, _, d in _dates_in(text, None)]
    return max(set(years), key=years.count) if years else None


def _read_summary(pages: list[list[dict]]) -> tuple[dict, list[tuple]]:
    """Summary figures, whether beside their labels or in a row beneath them."""
    figures: dict[str, int] = {}
    marks = []
    for page_index, lines in enumerate(pages):
        for i, line in enumerate(lines):
            lower = line["text"].lower()
            for name, labels in _LABELS.items():
                if name in figures:
                    continue
                label = next((l for l in labels if l in lower), None)
                if label is None:
                    continue
                at = lower.index(label)
                rest = at + len(label)
                # The value is beside this label, unless another label comes first.
                later = [lower.find(other, rest) for names in _LABELS.values() for other in names]
                next_label = min((p for p in later if p >= 0), default=None)
                same = [m for m in _money_in(line["text"]) if m["start"] >= rest]
                if same and (next_label is None or same[0]["start"] < next_label):
                    figures[name] = same[0]["cents"] * (same[0]["sign"] or 1)
                    marks.append((page_index, _rect_of(line, same[0]["start"], same[0]["end"]), "summary", None))
                    continue
                # Otherwise it's in a row beneath, unless that row is a transaction
                # and these labels are just the headings of a table.
                below = lines[i + 1] if i + 1 < len(lines) else None
                if below and _money_in(below["text"]) and not _dates_in(below["text"], ANY_YEAR):
                    x = _x_at(line, at)
                    nearest = min(_money_in(below["text"]), key=lambda m: abs(_x_at(below, m["start"]) - x))
                    figures[name] = nearest["cents"] * (nearest["sign"] or 1)
                    marks.append((page_index, _rect_of(below, nearest["start"], nearest["end"]), "summary", None))
    return figures, marks


def _column_sign(line: dict, money: dict, headings: dict | None) -> int | None:
    if not headings:
        return None
    x = _x_at(line, money["start"])
    return -1 if abs(x - headings["out"]) < abs(x - headings["in"]) else 1


def _find_headings(line: dict) -> dict | None:
    out = _OUT_HEADINGS.search(line["text"])
    money_in = _IN_HEADINGS.search(line["text"])
    if out and money_in and "date" in line["text"].lower():
        return {"out": _x_at(line, out.start()), "in": _x_at(line, money_in.start())}
    return None


def _read_rows(pages: list[list[dict]], year: int | None) -> list[dict]:
    rows = []
    for page_index, lines in enumerate(pages):
        headings = None
        for line in lines:
            headings = _find_headings(line) or headings
            text = line["text"]
            if _NOT_A_TRANSACTION.search(text):
                continue
            dates = _dates_in(text, year)
            money = _money_in(text)
            if not dates or not money:
                continue
            start, end, when = dates[0]
            money = [m for m in money if not (m["start"] < end and start < m["end"])]
            if not money:
                continue
            amount = money[-2] if len(money) >= 2 else money[-1]
            balance = money[-1]["cents"] * (money[-1]["sign"] or 1) if len(money) >= 2 else None
            name = text
            for m in sorted(money + [{"start": start, "end": end}], key=lambda m: -m["start"]):
                name = name[: m["start"]] + " " + name[m["end"]:]
            name = _STATUS_WORDS.sub(" ", name)
            name = " ".join(name.split()).strip(" -")
            rows.append({
                "date": when.isoformat(),
                "party": name,
                "cents": amount["cents"],
                "sign": amount["sign"] or _column_sign(line, amount, headings),
                "balance_cents": balance,
                "page": page_index,
                "rect": line["rect"],
            })
    return rows


def _settle_signs(rows: list[dict], opening: int | None, natural_sign: int) -> None:
    """Rows with no sign of their own get one from how the balance moved."""
    if rows and len(rows) > 1 and rows[0]["date"] > rows[-1]["date"]:
        rows.reverse()
    previous = opening
    for row in rows:
        if row["sign"] is None and previous is not None and row["balance_cents"] is not None:
            row["sign"] = 1 if natural_sign * (row["balance_cents"] - previous) >= 0 else -1
        if row["balance_cents"] is not None:
            previous = row["balance_cents"]
    for row in rows:
        row["amount_cents"] = row["cents"] * (row["sign"] or 1)


def read(data: bytes, natural_sign: int) -> dict:
    """natural_sign is 1 for a bank account and -1 for a card, where the balance is what's owed."""
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise UnreadablePdf("That file isn't a readable PDF.") from exc
    with doc:
        if doc.needs_pass:
            raise UnreadablePdf("That PDF is password protected.")
        if doc.page_count > MAX_PAGES:
            raise UnreadablePdf(f"That PDF has more than {MAX_PAGES} pages.")
        page_sizes = [(page.rect.width, page.rect.height) for page in doc]
        pages = [_lines(page) for page in doc]
    all_text = "\n".join(line["text"] for lines in pages for line in lines)
    if not all_text.strip():
        raise NothingFound("This statement has no text to read, so it looks scanned. Enter its figures with Start Manually.")

    figures, summary_marks = _read_summary(pages)
    rows = _read_rows(pages, _statement_year(all_text))
    if not rows and "closing" not in figures:
        raise NothingFound("No transactions or balances found in this statement. Enter its figures with Start Manually.")
    _settle_signs(rows, figures.get("opening"), natural_sign)

    def fraction(page: int, rect: tuple) -> dict:
        width, height = page_sizes[page]
        return {
            "page": page,
            "x": rect[0] / width,
            "y": rect[1] / height,
            "w": (rect[2] - rect[0]) / width,
            "h": (rect[3] - rect[1]) / height,
        }

    marks = [{**fraction(p, r), "kind": kind} for p, r, kind, _ in summary_marks]
    for row in rows:
        marks.append({**fraction(row["page"], row["rect"]), "kind": "row", "date": row["date"], "cents": row["amount_cents"]})
    if "withdrawals" in figures:
        figures["withdrawals"] = abs(figures["withdrawals"])
    return {
        "rows": [
            {"date": r["date"], "party": r["party"], "amount_cents": r["amount_cents"], "balance_cents": r["balance_cents"]}
            for r in rows
        ],
        "figures": figures,
        "pages": len(pages),
        "marks": marks,
        "reader": "rules",
    }


def document_text(data: bytes) -> str:
    try:
        with pymupdf.open(stream=data, filetype="pdf") as doc:
            if doc.needs_pass:
                raise UnreadablePdf("That PDF is password protected.")
            return "\n".join(page.get_text() for page in doc[:MAX_PAGES])
    except UnreadablePdf:
        raise
    except Exception as exc:
        raise UnreadablePdf("That file isn't a readable PDF.") from exc


def heading_text(data: bytes) -> str:
    """The first page above its first transaction, where a statement says whose it is.

    Transactions are left out because they name other accounts: a checking statement
    lists its payments to the credit card.
    """
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        if not doc.page_count:
            return ""
        lines = _lines(doc[0])
    heading = []
    for line in lines:
        if _dates_in(line["text"], ANY_YEAR) and _money_in(line["text"]):
            break
        heading.append(line["text"])
    return "\n".join(heading)


def render_page(data: bytes, index: int) -> bytes | None:
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        if not 0 <= index < doc.page_count:
            return None
        return doc[index].get_pixmap(dpi=110).tobytes("png")
