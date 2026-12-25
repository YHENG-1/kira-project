"""Kira' report builder, as Kira keeps it (read from Kira' ReportsDetails and measured on a live draft
2026-11-20): a report's cover options and its pages. Every page is a layout section — rows of one to four
components, as on Kira' dashboard — so the Executive Summary (Text, Revenue/Expenses Analysis, the metric charts,
lists, statement summaries, KPIs) and each statement page (a full Profit & Loss, Balance Sheet or Cash Flow with
Kira' options: drill down by department or location, Rounded / Decimal, trendline, monthly breakdown, month over
month, total, % of income, % of total, year over year, year to date) are the same thing.
"""
from __future__ import annotations

import copy
import uuid
from datetime import date, timedelta

from fastapi import HTTPException
from sqlalchemy.orm import Session

from . import reports, settings
from .dashboard_layout import WIDGETS as DASHBOARD_WIDGETS

COVERS = ("abstract", "industry", "cityscape", "scenic", "pink")
PREPARED_BY = ("author", "firm", "none")
STATEMENTS = {"StatementProfitAndLoss": "profit_and_loss", "StatementBalanceSheet": "balance_sheet", "StatementCashFlow": "cash_flow"}
STATEMENT_WIDGET = {v: k for k, v in STATEMENTS.items()}
PAGE_TITLES = {"profit_and_loss": "Profit & Loss", "balance_sheet": "Balance Sheet", "cash_flow": "Cash Flow"}
EXTRA = ("KPI",)  # Kira' custom tab: KPI (a value and a label)
TYPES = set(DASHBOARD_WIDGETS) | set(STATEMENTS) | set(EXTRA)
STATEMENT_OPTIONS = {"drill_by": "", "drill_ids": [], "hide_other": False, "hide_unassigned": False, "number_format": "rounded",
                     "trendline": False, "monthly_breakdown": False, "mom": False, "show_total": False, "pct_income": False,
                     "pct_total": False, "yoy": False, "ytd": False, "collapsed": []}
# Which options each statement offers (Kira' page Options): the P&L all of them, the others fewer.
OFFERED = {
    "profit_and_loss": set(STATEMENT_OPTIONS),
    "balance_sheet": {"number_format", "trendline", "monthly_breakdown", "mom", "pct_total", "yoy", "collapsed"},
    "cash_flow": {"number_format", "trendline", "monthly_breakdown", "mom", "yoy", "ytd", "collapsed"},
}
MAX_SECTIONS, MAX_ROWS, MAX_PER_ROW, MAX_TEXT, MAX_TITLE = 20, 40, 4, 4000, 120
MAX_BREAKDOWN = 24  # months a Monthly Breakdown spreads over (Last 10 Years / All Time stay one column)
# Kira' Time Period menu on a report component (relative to today, as on Kira); "" is the report's own period.
PRESETS = ("This Month", "Last Month", "Last 3 Months", "Last 12 Months", "This Quarter", "Last Quarter", "This Year",
           "Last Year", "Year to Date", "Last 10 Years", "All Time")
PERIOD_KEYS = {"type": str, "year": int, "value": int, "count": int, "allTime": bool, "ytd": bool}


def new_id() -> str:
    return uuid.uuid4().hex


def widget(type_: str, **extra) -> dict:
    w = {"id": new_id(), "type": type_, "title": "", "text": ""}
    if type_ in STATEMENTS:
        w["options"] = copy.deepcopy(STATEMENT_OPTIONS)
    if type_ == "KPI":
        w["value"] = ""
    w.update(extra)
    return w


def row(*types: str) -> dict:
    return {"id": new_id(), "widgets": [widget(t) for t in types]}


def statement_page(kind: str) -> dict:
    return {"id": new_id(), "title": PAGE_TITLES[kind], "rows": [row(STATEMENT_WIDGET[kind])]}


def summary_page(title: str = "Executive Summary") -> dict:
    """Kira' default Executive Summary: a text block, the two analyses, then Total Cash / Net Burn / Runway."""
    return {"id": new_id(), "title": title,
            "rows": [row("Text"), row("RevenueAnalysis"), row("ExpensesAnalysis"), row("TotalCash", "NetBurn", "RunwayChart")]}


def default_layout(kinds: list[str], firm: bool, disclaimer: str) -> dict:
    return {"cover": {"title": "", "prepared_by": "firm" if firm else "author", "custom_footer": disclaimer,
                      "show_account_numbers": "auto", "cover": "scenic"},
            "sections": [summary_page()] + [statement_page(k) for k in kinds if k in PAGE_TITLES]}


def _clean_options(raw: dict | None) -> dict:
    o = {**STATEMENT_OPTIONS, **(raw or {})}
    out = {}
    for k, default in STATEMENT_OPTIONS.items():
        v = o.get(k)
        if isinstance(default, list):
            out[k] = [x for x in (v or []) if isinstance(x, (int, str))][:50]
        elif isinstance(default, bool):
            out[k] = bool(v)
        else:
            out[k] = str(v or "")
    out["drill_by"] = out["drill_by"] if out["drill_by"] in ("", "department", "location") else ""
    out["number_format"] = "decimal" if out["number_format"] == "decimal" else "rounded"
    return out


def _clean_period(raw) -> dict | None:
    """A component's own Time Period: the preset, its dates, and the app's period object for the graphs."""
    if not isinstance(raw, dict) or raw.get("preset") not in PRESETS:
        return None
    try:
        start, end = date.fromisoformat(str(raw.get("start"))), date.fromisoformat(str(raw.get("end")))
    except ValueError:
        return None
    if start > end or start.year < 1990 or end.year > 2100:
        return None
    p = raw.get("p") if isinstance(raw.get("p"), dict) else {}
    p = {k: t(p[k]) for k, t in PERIOD_KEYS.items() if k in p and p[k] is not None}
    if p.get("type") not in ("month", "quarter", "year"):
        p = {}
    return {"preset": raw["preset"], "start": start.isoformat(), "end": end.isoformat(), "p": p}


def widget_range(w: dict, start: date, end: date) -> tuple[date, date]:
    """The dates a component covers: its own Time Period, else the report's."""
    period = _clean_period(w.get("period"))
    return (date.fromisoformat(period["start"]), date.fromisoformat(period["end"])) if period else (start, end)


def clean_layout(layout: dict, before: dict | None = None) -> dict:
    """Keep only what the builder knows, within bounds (the saved version's frozen figures are kept)."""
    if not isinstance(layout, dict):
        raise HTTPException(422, "Unable to update report. Please try again.")
    frozen = {w["id"]: w.get("frozen") for s in (before or {}).get("sections", []) for r in s.get("rows", [])
              for w in r.get("widgets", []) if w.get("frozen")}
    c = layout.get("cover") or {}
    cover = {"title": str(c.get("title") or "")[:MAX_TITLE],
             "prepared_by": c.get("prepared_by") if c.get("prepared_by") in PREPARED_BY else "author",
             "custom_footer": str(c.get("custom_footer") if c.get("custom_footer") is not None else "")[:600],
             "show_account_numbers": "off" if c.get("show_account_numbers") == "off" else "auto",
             "cover": c.get("cover") if c.get("cover") in COVERS else "scenic"}
    sections = []
    for s in (layout.get("sections") or [])[:MAX_SECTIONS]:
        rows = []
        for r in (s.get("rows") or [])[:MAX_ROWS]:
            ws = []
            for w in (r.get("widgets") or [])[:MAX_PER_ROW]:
                t = w.get("type")
                if t not in TYPES:
                    continue
                out = {"id": str(w.get("id") or new_id())[:40], "type": t, "title": str(w.get("title") or "")[:MAX_TITLE],
                       "text": str(w.get("text") or "")[:MAX_TEXT]}
                if t == "KPI":
                    out["value"] = str(w.get("value") or "")[:40]
                if t in STATEMENTS:
                    out["options"] = _clean_options(w.get("options"))
                if t not in ("Text", "KPI") and _clean_period(w.get("period")):
                    out["period"] = _clean_period(w.get("period"))
                if out["id"] in frozen:
                    out["frozen"] = frozen[out["id"]]
                ws.append(out)
            if ws:
                rows.append({"id": str(r.get("id") or new_id())[:40], "widgets": ws})
        sections.append({"id": str(s.get("id") or new_id())[:40], "title": str(s.get("title") or "")[:MAX_TITLE], "rows": rows})
    return {"cover": cover, "sections": sections}


# ---------------------------------------------------------------- a statement page, with Kira' options
def _shift(d: date, months: int) -> date:
    y, m = divmod(d.month - 1 + months, 12)
    return date(d.year + y, m + 1, 1)


def _month_end(d: date) -> date:
    return _shift(d, 1) - timedelta(days=1)


def _run(db: Session, kind: str, start: date, end: date, months_bs: int = 1) -> dict:
    if kind == "profit_and_loss":
        return reports.pnl(db, start, end)
    if kind == "cash_flow":
        return reports.cash_flow(db, start, end)
    return reports.balance_sheet(db, end, months=months_bs)


def _key(block: dict, r: dict) -> str:
    return f"{block['key']}|{r.get('account_id') or r.get('name')}"


def _period_values(kind: str, st: dict) -> dict:
    """One value per row/summary for the whole run: a P&L or Cash Flow's total, a Balance Sheet's last column."""
    last = kind == "balance_sheet"
    out = {}
    for b in st["blocks"]:
        if b["type"] == "section":
            for r in b["rows"]:
                out[_key(b, r)] = (r["values"][-1] if r["values"] else None) if last else r["total"]
            out[f"{b['key']}|__total"] = (b["totals"][-1] if b["totals"] else None) if last else b["total"]
        else:
            out[f"{b['key']}|__total"] = (b["values"][-1] if b["values"] else None) if last else b["total"]
    return out


def _monthly_values(st: dict) -> dict:
    out = {}
    for b in st["blocks"]:
        if b["type"] == "section":
            for r in b["rows"]:
                out[_key(b, r)] = r["values"]
            out[f"{b['key']}|__total"] = b["totals"]
        else:
            out[f"{b['key']}|__total"] = b["values"]
    return out


def _pct(a, b):
    if a is None or not b:
        return None
    return round((a - b) / abs(b) * 100, 1)


def _shape(st: dict, values_for) -> list[dict]:
    out = []
    for b in st["blocks"]:
        if b["type"] == "section":
            rows = [{"key": _key(b, r), "code": r.get("code") or "", "name": r["name"], "values": values_for(_key(b, r), r)}
                    for r in b["rows"]]
            out.append({"type": "section", "key": b["key"], "title": b["title"], "rows": rows,
                        "values": values_for(f"{b['key']}|__total", b)})
        else:
            out.append({"type": "summary", "key": b["key"], "title": b["title"], "highlight": b.get("highlight", False),
                        "values": values_for(f"{b['key']}|__total", b)})
    return out


def statement_view(db: Session, kind: str, start: date, end: date, options: dict | None) -> dict:
    """The table a statement page shows: its columns (values, comparisons, percentages) and rows."""
    o = _clean_options(options)
    o = {k: (v if k in OFFERED[kind] else STATEMENT_OPTIONS[k]) for k, v in o.items()}
    months = reports.months_between(start, end)
    if kind == "profit_and_loss" and o["drill_by"]:
        chosen = [int(x) for x in o["drill_ids"] if str(x).isdigit()] or None
        st = reports.pnl_by_dimension(db, start, end, o["drill_by"], chosen, o["hide_unassigned"],
                                      other=bool(chosen) and not o["hide_other"], total=True, rollup=False)
        columns = [{"label": p, "kind": "value"} for p in st["periods"]]
        blocks = _shape(st, lambda k, src: list(src.get("values") if "rows" not in src else (src.get("totals") or [])))
        return {"columns": columns, "blocks": blocks, "drill_by": o["drill_by"]}

    breakdown = o["monthly_breakdown"] and 1 < len(months) <= MAX_BREAKDOWN
    base = _run(db, kind, start, end, months_bs=len(months) if breakdown else 1)
    main = _period_values(kind, base)
    columns: list[dict] = []
    series: list[dict] = []
    if breakdown:
        mv = _monthly_values(base)
        for i, m in enumerate(months):
            columns.append({"label": _month_end(m).strftime("%b %d, %Y") if kind == "balance_sheet" else m.strftime("%b %Y"), "kind": "value"})
            series.append({k: (v[i] if i < len(v) else None) for k, v in mv.items()})
        if o["show_total"] and kind != "balance_sheet":
            columns.append({"label": "Total", "kind": "value"})
            series.append(main)
    else:
        if kind == "balance_sheet":
            label = end.strftime("%b %d, %Y")
        elif len(months) == 1:
            label = months[0].strftime("%b %Y")
        else:
            label = f"{months[0].strftime('%b')} – {months[-1].strftime('%b %Y')}"
        columns.append({"label": label, "kind": "value"})
        series.append(main)
    span = len(months)
    if o["mom"]:
        prev = _period_values(kind, _run(db, kind, _shift(start, -span), start - timedelta(days=1)))
        columns += [{"label": "Prior Period", "kind": "value"}, {"label": "Change", "kind": "pct"}]
        series += [prev, {k: _pct(main.get(k), prev.get(k)) for k in main}]
    if o["yoy"]:
        yr = _period_values(kind, _run(db, kind, date(start.year - 1, start.month, 1), _month_end(date(end.year - 1, end.month, 1))))
        columns += [{"label": "Prior Year", "kind": "value"}, {"label": "YoY", "kind": "pct"}]
        series += [yr, {k: _pct(main.get(k), yr.get(k)) for k in main}]
    if o["ytd"] and kind != "balance_sheet":
        fy = settings.fiscal_year_began(end, settings.fiscal_year_start(db))
        columns.append({"label": "Year to Date", "kind": "value"})
        series.append(_period_values(kind, _run(db, kind, fy, end)))
    if o["pct_income"] and kind == "profit_and_loss":
        income = main.get("revenue|__total") or 0
        columns.append({"label": "% of Income", "kind": "pct"})
        series.append({k: (round(v / income * 100, 1) if income and v is not None else None) for k, v in main.items()})
    if o["pct_total"]:
        pct = {}
        for b in base["blocks"]:
            total = main.get("assets|__total") if kind == "balance_sheet" else main.get(f"{b['key']}|__total")
            keys = [_key(b, r) for r in b.get("rows", [])] + [f"{b['key']}|__total"]
            for k in keys:
                v = main.get(k)
                pct[k] = round(v / total * 100, 1) if total and v is not None else None
        columns.append({"label": "% of Total", "kind": "pct"})
        series.append(pct)
    trend = _monthly_values(_run(db, kind, _shift(end.replace(day=1), -11), end, months_bs=12)) if o["trendline"] else {}
    blocks = _shape(base, lambda k, src: [s.get(k) for s in series])
    if trend:
        for b in blocks:
            b["trend"] = trend.get(f"{b['key']}|__total")
            for r in b.get("rows", []):
                r["trend"] = trend.get(r["key"])
    return {"columns": columns, "blocks": blocks, "drill_by": ""}


# ---------------------------------------------------------------- the Statements page (Kira' Statement Options)
STEP = {"month": 1, "quarter": 3, "year": 12}
NAMES = {"month": ("Monthly", "month", "Month"), "quarter": ("Quarterly", "quarter", "Quarter"), "year": ("Yearly", "year", "Year")}
TABLE_OPTIONS = {"drill_by": "", "drill_ids": [], "hide_other": False, "hide_unassigned": False, "number_format": "rounded",
                 "trendline": True, "breakdown": True, "count": 3, "variance": "average", "pop": False, "show_total": False,
                 "pct_income": False, "pct_total": False, "yoy": False, "ytd": False}


def _period_label(kind: str, interval: str, start: date, end: date) -> str:
    """Kira' column headings: Aug '26 (Aug 31 '26 on a balance sheet), Q3 '26, 2026."""
    yy = start.strftime("%y")
    if interval == "quarter":
        return f"Q{(start.month - 1) // 3 + 1} ’{yy}".replace("’", "'")
    if interval == "year":
        return str(start.year)
    if kind == "balance_sheet":
        return end.strftime("%b %d ") + "'" + end.strftime("%y")
    return start.strftime("%b ") + "'" + yy


def clean_table_options(raw: dict | None) -> dict:
    o = {**TABLE_OPTIONS, **(raw or {})}
    out = {}
    for k, default in TABLE_OPTIONS.items():
        v = o.get(k)
        if isinstance(default, list):
            out[k] = [int(x) for x in (v or []) if str(x).isdigit()][:50]
        elif isinstance(default, bool):
            out[k] = bool(v)
        elif isinstance(default, int):
            try:
                out[k] = max(1, min(int(v), 12))
            except (TypeError, ValueError):
                out[k] = default
        else:
            out[k] = str(v or "")
    out["drill_by"] = out["drill_by"] if out["drill_by"] in ("", "department", "location") else ""
    out["number_format"] = "decimal" if out["number_format"] == "decimal" else "rounded"
    out["variance"] = out["variance"] if out["variance"] in ("none", "percent", "average") else "average"
    return out


def _add_ids(blocks: list[dict], st: dict) -> None:
    """Rows keep their category's id, for opening its transactions from a cell."""
    ids = {_key(b, r): r.get("account_id") for b in st["blocks"] if b["type"] == "section" for r in b["rows"]}
    for b in blocks:
        for r in b.get("rows", []):
            r["account_id"] = ids.get(r["key"])


def statement_table(db: Session, kind: str, interval: str, period_start: date, options: dict | None, basis: str = "accrual") -> dict:
    """Kira' statement for a period: one column per month / quarter / year (its Breakdown and # of periods) or one
    for the period, then the variance, period over period, total, % of income, % of total, prior year and YTD
    columns its Statement Options turn on. Every value column carries its dates (a cell opens its transactions)."""
    if kind not in PAGE_TITLES or interval not in STEP:
        raise HTTPException(422, "Unknown statement.")
    o = clean_table_options(options)
    step = STEP[interval]
    unit, noun, Noun = NAMES[interval]
    first = period_start.replace(day=1)

    def bounds(i: int) -> tuple[date, date]:  # i periods before the chosen one
        s = _shift(first, -step * i)
        return s, _shift(s, step) - timedelta(days=1)

    def run(s: date, e: date) -> dict:
        if kind == "profit_and_loss":
            return reports.pnl(db, s, e, basis=basis)
        if kind == "cash_flow":
            return reports.cash_flow(db, s, e)
        return reports.balance_sheet(db, e, months=1, basis=basis)

    start, end = bounds(0)
    labels = {"breakdown": f"{unit} Breakdown", "count": f"# of {noun}s", "average": f"{unit} Average", "pop": f"{Noun} over {Noun}"}
    if kind == "profit_and_loss" and o["drill_by"]:
        chosen = o["drill_ids"] or None
        st = reports.pnl_by_dimension(db, start, end, o["drill_by"], chosen, o["hide_unassigned"], basis=basis,
                                      other=bool(chosen) and not o["hide_other"], total=True, rollup=False)
        cols = [{"label": p, "kind": "value", "start": start.isoformat(), "end": end.isoformat()} for p in st["periods"]]
        blocks = _shape(st, lambda k, src: list(src.get("values") if "rows" not in src else (src.get("totals") or [])))
        _add_ids(blocks, st)
        return {"columns": cols, "blocks": blocks, "drill_by": o["drill_by"], "options": o, "start": start.isoformat(), "end": end.isoformat(), "labels": labels}

    count = o["count"] if o["breakdown"] else 1
    periods = [bounds(i) for i in range(count - 1, -1, -1)]
    runs = [run(s, e) for s, e in periods]
    base = runs[-1]
    vals = [_period_values(kind, r) for r in runs]
    main = vals[-1]
    columns: list[dict] = [{"label": _period_label(kind, interval, s, e), "kind": "value", "start": s.isoformat(), "end": e.isoformat()} for s, e in periods]
    series: list[dict] = list(vals)
    keys = set().union(*[set(v) for v in vals])

    def change(a: dict, b: dict) -> dict:
        return {k: _pct(a.get(k), b.get(k)) for k in keys}

    if count >= 2 and o["variance"] != "none":
        if o["variance"] == "average":
            avg = {k: (sum(v.get(k) or 0 for v in vals[:-1]) / (len(vals) - 1)) for k in keys}
            columns.append({"label": "Δ Avg (%)", "kind": "pct"})
            series.append(change(main, avg))
        else:
            columns.append({"label": "Δ (%)", "kind": "pct"})
            series.append(change(main, vals[-2]))
    if o["pop"]:
        prior_start, prior_end = bounds(1)
        prior = vals[-2] if count >= 2 else _period_values(kind, run(prior_start, prior_end))
        if count < 2:
            columns.append({"label": _period_label(kind, interval, prior_start, prior_end), "kind": "value",
                            "start": prior_start.isoformat(), "end": prior_end.isoformat()})
            series.append(prior)
        columns.append({"label": f"{Noun[0]}o{Noun[0]} (%)", "kind": "pct"})
        series.append(change(main, prior))
    if o["show_total"] and kind != "balance_sheet" and count >= 2:
        columns.append({"label": "Total", "kind": "value", "start": periods[0][0].isoformat(), "end": end.isoformat()})
        series.append({k: sum(v.get(k) or 0 for v in vals) for k in keys})
    if o["pct_income"] and kind == "profit_and_loss":
        income = main.get("revenue|__total") or 0
        columns.append({"label": "% of Income", "kind": "pct"})
        series.append({k: (round(v / income * 100, 1) if income and v is not None else None) for k, v in main.items()})
    if o["pct_total"] and kind != "cash_flow":
        pct = {}
        for b in base["blocks"]:
            total = main.get("assets|__total") if kind == "balance_sheet" else main.get(f"{b['key']}|__total")
            for k in [_key(b, r) for r in b.get("rows", [])] + [f"{b['key']}|__total"]:
                v = main.get(k)
                pct[k] = round(v / total * 100, 1) if total and v is not None else None
        columns.append({"label": "% of Total", "kind": "pct"})
        series.append(pct)
    if o["yoy"]:
        ys, ye = date(start.year - 1, start.month, 1), _month_end(date(end.year - 1, end.month, 1))
        yr = _period_values(kind, run(ys, ye))
        columns += [{"label": _period_label(kind, interval, ys, ye), "kind": "value", "start": ys.isoformat(), "end": ye.isoformat()},
                    {"label": "YoY (%)", "kind": "pct"}]
        series += [yr, change(main, yr)]
    if o["ytd"] and kind != "balance_sheet":
        fy = settings.fiscal_year_began(end, settings.fiscal_year_start(db))
        columns.append({"label": "YTD", "kind": "value", "start": fy.isoformat(), "end": end.isoformat()})
        series.append(_period_values(kind, run(fy, end)))
    blocks = _shape(base, lambda k, src: [s.get(k) for s in series])
    _add_ids(blocks, base)
    if o["trendline"]:
        trend = _monthly_values(_run(db, kind, _shift(end.replace(day=1), -11), end, months_bs=12))
        for b in blocks:
            b["trend"] = trend.get(f"{b['key']}|__total")
            for r in b.get("rows", []):
                r["trend"] = trend.get(r["key"])
    return {"columns": columns, "blocks": blocks, "drill_by": "", "options": o, "start": start.isoformat(), "end": end.isoformat(), "labels": labels}


from pydantic import BaseModel as _BaseModel  # noqa: E402


class TableBody(_BaseModel):
    kind: str
    interval: str = "month"
    period_start: date
    basis: str = "accrual"
    options: dict = {}


def table_router():
    from fastapi import APIRouter, Depends

    from .db import get_db

    router = APIRouter(prefix="/api/statements", tags=["statements"])

    @router.post("/table")
    def table(body: TableBody, db: Session = Depends(get_db)):
        if body.basis not in ("accrual", "cash"):
            raise HTTPException(400, "Accounting basis must be accrual or cash.")
        return statement_table(db, body.kind, body.interval, body.period_start, body.options, basis=body.basis)

    return router
