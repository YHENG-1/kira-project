"""The dashboard's layout: which widgets it shows, in which rows, under which named sections.

It is laid out as Kira lays out its dashboard: sections (the first is the dashboard itself,
named "Overview" until someone renames it), each a list of rows, each row holding one to four
widgets that share its width. It is kept as one company-wide setting; anyone signed in can
read it, and only an admin can change it ("Ask a business admin to add charts and lists to
this dashboard" is what Kira tells everyone else).
"""
import uuid

from sqlalchemy.orm import Session

from .settings import _read, _write

KEY = "dashboard_layout"
MAX_PER_ROW = 4
MAX_TITLE = 24
MAX_TEXT = 4000
MAX_ROWS = 60

# Every widget there is, by the side panel tab it is offered under.
WIDGETS: dict[str, str] = {
    # Metrics
    "CashSummaryChart": "metrics",
    "TotalCash": "metrics",
    "RunwayChart": "metrics",
    "NetBurn": "metrics",
    "GrossBurn": "metrics",
    "GrossIncome": "metrics",
    "GrossProfit": "metrics",
    "NetIncome": "metrics",
    "NetOtherIncome": "metrics",
    "NetOperatingIncome": "metrics",
    "ARAging": "metrics",
    "APAging": "metrics",
    # Statements
    "ProfitAndLoss": "statements",
    "BalanceSheet": "statements",
    "CashFlowStatement": "statements",
    # Lists
    "TopExpenseCategories": "lists",
    "TopVendors": "lists",
    "TopIncomeCategories": "lists",
    "TopCustomers": "lists",
    "ShrinkingExpenseCategories": "lists",
    "GrowingIncomeCategories": "lists",
    "GrowingExpenseCategories": "lists",
    "ShrinkingIncomeCategories": "lists",
    "TopExpenseTransactions": "lists",
    "TopIncomeTransactions": "lists",
    # Custom
    "RevenueAnalysis": "custom",
    "ExpensesAnalysis": "custom",
    "Text": "custom",
    # Dimensions (offered once there are departments or locations)
    "ByDepartment": "dimensions",
    "ByLocation": "dimensions",
}


class LayoutRefused(ValueError):
    """A layout that can't be saved as given; the message is safe to show."""


def _id() -> str:
    return uuid.uuid4().hex[:12]


def default_layout() -> dict:
    """What the dashboard shows until someone edits it: the same widgets, in the same rows, as
    a new Kira dashboard."""

    def row(*types: str) -> dict:
        return {"id": _id(), "widgets": [{"id": _id(), "type": t, "text": "", "lookback": None} for t in types]}

    return {
        "sections": [
            {
                "id": _id(),
                "title": "Overview",
                "rows": [
                    row("ExpensesAnalysis", "RevenueAnalysis"),
                    row("TotalCash"),
                    row("GrossIncome", "NetBurn", "RunwayChart"),
                    row("CashSummaryChart", "TopExpenseCategories"),
                ],
            }
        ]
    }


def read(db: Session) -> dict:
    saved = _read(db, KEY, None)
    if not saved:
        return default_layout()
    try:
        return clean(saved)
    except LayoutRefused:
        return default_layout()


def save(db: Session, layout: dict) -> dict:
    tidy = clean(layout)
    _write(db, KEY, tidy)
    return tidy


def clean(layout: dict) -> dict:
    """The layout as it will be kept: names trimmed, empty rows dropped, every rule checked."""
    sections = layout.get("sections") or []
    if not sections:
        raise LayoutRefused("A dashboard needs at least one section.")
    out, seen = [], set()
    for section in sections:
        title = (section.get("title") or "").strip()
        if not title:
            raise LayoutRefused("Give the dashboard a name.")
        if len(title) > MAX_TITLE:
            raise LayoutRefused(f"A dashboard name can be at most {MAX_TITLE} characters.")
        rows = []
        for row in section.get("rows") or []:
            widgets = row.get("widgets") or []
            if not widgets:
                continue
            if len(widgets) > MAX_PER_ROW:
                raise LayoutRefused(f"A row holds at most {MAX_PER_ROW} widgets.")
            kept = []
            for widget in widgets:
                kind = widget.get("type")
                if kind not in WIDGETS:
                    raise LayoutRefused(f"There is no widget called {kind}.")
                wid = str(widget.get("id") or _id())[:40]
                if wid in seen:
                    raise LayoutRefused("The same widget appears twice.")
                seen.add(wid)
                text = widget.get("text") or ""
                if len(text) > MAX_TEXT:
                    raise LayoutRefused(f"A text widget holds at most {MAX_TEXT} characters.")
                lookback = widget.get("lookback")
                if kind != "RunwayChart" or lookback not in (1, 3, 6):
                    lookback = None
                kept.append({"id": wid, "type": kind, "text": text if kind == "Text" else "", "lookback": lookback})
            rows.append({"id": str(row.get("id") or _id())[:40], "widgets": kept})
        if len(rows) > MAX_ROWS:
            raise LayoutRefused(f"A dashboard holds at most {MAX_ROWS} rows.")
        out.append({"id": str(section.get("id") or _id())[:40], "title": title, "rows": rows})
    return {"sections": out}
