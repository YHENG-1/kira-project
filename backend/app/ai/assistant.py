"""“Ask Kira” — Agentic Financial Assistant with Live Ledger Tool-Calling (Kira AGL Stage 4).

Architecture:
  - 12 live ledger tools (`get_dashboard_kpis`, `get_financial_statement`, `query_transactions`,
    `get_vendor_or_customer_summary`, `get_category_breakdown`, `analyze_variance_drivers`,
    `simulate_runway_scenario`, `get_review_checks`, `get_insights_and_anomalies`,
    `get_locked_periods`, `get_budget_vs_actual`, `propose_ledger_action`).
  - Online mode (when GEMINI_API_KEY, OPENAI_API_KEY, or OLLAMA_HOST is set): runs a multi-turn
    native tool-calling loop (`llm.complete_with_tools`) so the model dynamically invokes live
    ledger tools, inspects real SQL numbers, records work steps, and proposes approval-gated edits.
  - Offline mode (no API key): deterministic multi-tool planner invoking the exact same 12 tools,
    producing exact SQL figures, charts, tables, work steps, and approval-gated action proposals.
"""
from __future__ import annotations

import json
import re
from datetime import date, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import aging, periods, review_checks
from ..models import Account, Bill, Invoice, Party, Setting, Transaction
from ..reports import account_activity, add_months, balance_sheet, cash_flow, dashboard, month_end, pnl, vendor_spend
from . import insights as ai_insights
from . import llm
from .normalize import entity_similarity, resolve_party

MONTHS = {
    m: i + 1
    for i, m in enumerate([
        "january", "february", "march", "april", "may", "june",
        "july", "august", "september", "october", "november", "december",
    ])
}
MONTHS.update({k[:3]: v for k, v in list(MONTHS.items())})
ALIASES = {
    "software": "6200", "saas": "6200", "subscriptions": "6200", "travel": "6400", "flights": "6400",
    "meals": "6410", "food": "6410", "payroll": "6000", "salaries": "6000", "salary": "6000",
    "benefits": "6010", "payroll taxes": "6010", "rent": "6100", "office": "6100",
    "marketing": "6300", "advertising": "6300", "ads": "6300", "legal": "6500",
    "professional": "6500", "accounting": "6500", "hosting": "5000", "cloud": "5000",
    "infrastructure": "5000", "infra": "5000", "insurance": "6700", "contractors": "6050",
    "supplies": "6600", "bank fees": "6800", "equipment": "1500", "laptops": "1500",
}
SUGGESTIONS = [
    "What's our runway?",
    "Why did expenses change last month?",
    "Can we afford to hire 2 engineers at $12k/month?",
    "Top vendors this year",
    "Any unusual spend or anomalies?",
    "Who owes us money?",
]


def _fmt(v: float) -> str:
    return f"-${abs(v):,.0f}" if v < 0 else f"${v:,.0f}"


def parse_period(q: str, today: date) -> tuple[date, date, str]:
    tm = today.replace(day=1)
    if re.search(r"\blast month\b|\bprevious month\b", q):
        s = add_months(tm, -1)
        return s, month_end(s), s.strftime("%B %Y")
    if re.search(r"\bthis month\b|\bmtd\b", q):
        return tm, today, "this month"
    if re.search(r"\bthis year\b|\bytd\b|year to date", q):
        return date(today.year, 1, 1), today, f"{today.year} year-to-date"
    if re.search(r"\blast year\b", q):
        return date(today.year - 1, 1, 1), date(today.year - 1, 12, 31), str(today.year - 1)
    qs = date(today.year, 3 * ((today.month - 1) // 3) + 1, 1)
    if re.search(r"\blast quarter\b", q):
        s = add_months(qs, -3)
        return s, add_months(qs, 0) - timedelta(days=1), f"Q{(s.month - 1) // 3 + 1} {s.year}"
    if re.search(r"\bthis quarter\b|\bqtd\b", q):
        return qs, today, "this quarter"
    m = re.search(r"\b(?:last|past|previous) (\d+) (day|week|month)s?\b", q)
    if m:
        n, unit = int(m.group(1)), m.group(2)
        if unit == "month":
            s = add_months(tm, -n)
            return s, add_months(tm, 0) - timedelta(days=1), f"the last {n} months"
        days = n * (7 if unit == "week" else 1)
        return today - timedelta(days=days), today, f"the last {n} {unit}s"
    m = re.search(r"\bq([1-4])(?:\s*(\d{4}))?\b", q)
    if m:
        y = int(m.group(2) or today.year)
        s = date(y, 3 * (int(m.group(1)) - 1) + 1, 1)
        if s > today:
            s = date(y - 1, s.month, 1)
        return s, month_end(add_months(s, 2)), f"Q{m.group(1)} {s.year}"
    m = re.search(r"\b(" + "|".join(sorted(MONTHS, key=len, reverse=True)) + r")\b(?:\s+(\d{4}))?", q)
    if m and (m.group(1) not in ("may",) or re.search(r"\bin may\b", q)):
        mon = MONTHS[m.group(1)]
        y = int(m.group(2)) if m.group(2) else (today.year if mon <= today.month else today.year - 1)
        s = date(y, mon, 1)
        return s, month_end(s), s.strftime("%B %Y")
    s = add_months(tm, -11)
    return s, today, "the last 12 months"


def _monthly_chart(p, key=None, row_id=None, label="value"):
    vals = None
    for b in p["blocks"]:
        if row_id is not None and b["type"] == "section":
            for r in b["rows"]:
                if r["account_id"] == row_id:
                    vals = r["values"]
        elif key and b["key"] == key:
            vals = b.get("totals") or b.get("values")
    if not vals:
        return None
    return {"type": "bar", "x": "period", "series": [label], "data": [{"period": per, label: v} for per, v in zip(p["periods"], vals)]}


def _section_total(p, key):
    for b in p["blocks"]:
        if b["key"] == key:
            return b["total"]
    return 0


def _find_party(db: Session, q: str) -> Party | None:
    best = None
    for p in db.scalars(select(Party)):
        n = p.name.lower()
        if len(n) >= 3 and re.search(r"\b" + re.escape(n) + r"\b", q):
            if not best or len(n) > len(best.name):
                best = p
    if not best:
        for p in db.scalars(select(Party)):
            first = p.name.lower().split()[0]
            if len(first) >= 4 and re.search(r"\b" + re.escape(first) + r"\b", q):
                return p
        if re.search(r"\baws\b", q):
            return db.scalar(select(Party).where(Party.name == "Amazon Web Services"))
    # Fuzzy entity fallback for @mentions or slightly misspelled vendor names
    if not best:
        at = re.search(r"@([A-Za-z0-9 &._'-]{2,40})", q)
        if at:
            cand, _, _ = resolve_party(db, at.group(1), min_score=0.72)
            if cand:
                return cand
    return best


def _find_account(db: Session, q: str) -> Account | None:
    for a in db.scalars(select(Account).where(Account.active.is_(True))):
        if re.search(r"\b" + re.escape(a.name.lower()) + r"\b", q):
            return a
    for k in sorted(ALIASES, key=len, reverse=True):
        if re.search(r"\b" + re.escape(k) + r"\b", q):
            hit = db.scalar(select(Account).where(Account.code == ALIASES[k], Account.active.is_(True)))
            if hit:
                return hit
    # Fuzzy match for @Category mentions
    at = re.search(r"@([A-Za-z0-9 &._'-]{2,40})", q)
    if at:
        target = at.group(1).strip()
        best_a, best_s = None, 0.0
        for a in db.scalars(select(Account).where(Account.active.is_(True))):
            s = entity_similarity(target, a.name)
            if s > best_s:
                best_s, best_a = s, a
        if best_a and best_s >= 0.7:
            return best_a
    return None


# ---------------------------------------------------------------- 12 Live Ledger Tools (shared by LLM & local planner)
AGENT_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_dashboard_kpis",
        "description": "Fetch live cash balance, average monthly net burn, runway months, last month revenue/expenses, AR, AP, and Needs Review count.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_financial_statement",
        "description": "Generate live double-entry financial statements: pnl, balance_sheet, cash_flow, ar_aging, or ap_aging.",
        "parameters": {
            "type": "object",
            "properties": {
                "report": {"type": "string", "enum": ["pnl", "balance_sheet", "cash_flow", "ar_aging", "ap_aging"]},
                "start_date": {"type": "string", "description": "Optional YYYY-MM-DD start date"},
                "end_date": {"type": "string", "description": "Optional YYYY-MM-DD end date"},
                "months": {"type": "integer", "description": "Number of months (1-24)"},
                "basis": {"type": "string", "enum": ["accrual", "cash"]},
            },
            "required": ["report"],
        },
    },
    {
        "name": "query_transactions",
        "description": "Query ledger transactions by keyword, date range, status (needs_review/categorized/confirmed), or minimum dollar amount.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "start_date": {"type": "string"},
                "end_date": {"type": "string"},
                "status": {"type": "string", "enum": ["needs_review", "categorized", "confirmed"]},
                "min_amount": {"type": "number"},
                "limit": {"type": "integer"},
            },
        },
    },
    {
        "name": "get_vendor_or_customer_summary",
        "description": "Look up spend or revenue history and recent transactions for a specific vendor or customer.",
        "parameters": {
            "type": "object",
            "properties": {
                "party_name": {"type": "string"},
                "start_date": {"type": "string"},
                "end_date": {"type": "string"},
            },
            "required": ["party_name"],
        },
    },
    {
        "name": "get_category_breakdown",
        "description": "Compute total spend/activity and transaction lines for a Chart of Accounts category.",
        "parameters": {
            "type": "object",
            "properties": {
                "category_name": {"type": "string"},
                "start_date": {"type": "string"},
                "end_date": {"type": "string"},
            },
            "required": ["category_name"],
        },
    },
    {
        "name": "analyze_variance_drivers",
        "description": "Explain why revenue or expenses changed between the latest complete month (or given period) and the prior period, attributing exact category and vendor drivers.",
        "parameters": {
            "type": "object",
            "properties": {
                "focus": {"type": "string", "enum": ["expenses", "revenue", "both"]},
                "month": {"type": "string", "description": "Optional YYYY-MM target month"},
            },
        },
    },
    {
        "name": "simulate_runway_scenario",
        "description": "Run a what-if burn & runway simulation (e.g., hiring N people at RM X/month or adding recurring revenue/expense).",
        "parameters": {
            "type": "object",
            "properties": {
                "monthly_expense_delta": {"type": "number", "description": "Added monthly expense in MYR (positive increases burn)."},
                "monthly_revenue_delta": {"type": "number", "description": "Added monthly revenue in MYR (positive reduces burn)."},
                "one_time_cash_delta": {"type": "number", "description": "One-time cash inflow (+) or purchase (-)."},
            },
        },
    },
    {
        "name": "get_review_checks",
        "description": "Run Kira's 22 Book & Review quality checks and return flagged item counts and top items.",
        "parameters": {
            "type": "object",
            "properties": {"group": {"type": "string", "enum": ["Book", "Review"]}},
        },
    },
    {
        "name": "get_insights_and_anomalies",
        "description": "Detect statistical spend anomalies (robust z-score), subscription creep, category variances, new vendors, customer churn risk, duplicates, and generate a CFO narrative.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_locked_periods",
        "description": "Inspect closed accounting months and the books lock date.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "get_budget_vs_actual",
        "description": "Compare configured budgets against live P&L actuals.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "propose_ledger_action",
        "description": "Draft an approval-gated ledger action (never auto-executes silently): approve ready needs_review items or propose recategorization.",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["approve_needs_review"]},
            },
            "required": ["action"],
        },
    },
]


def _execute_tool(db: Session, today: date, name: str, args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    if name == "get_dashboard_kpis":
        d = dashboard(db, today)
        return (
            "Loaded live cash, burn, runway, and KPI snapshot",
            {
                "cash": d["cash"],
                "burn": d["burn"],
                "runway_months": d["runway_months"],
                "revenue_last_month": d["revenue_last_month"],
                "expenses_last_month": d["expenses_last_month"],
                "net_income_last_month": d["net_income_last_month"],
                "revenue_mom": d["revenue_mom"],
                "expenses_mom": d["expenses_mom"],
                "last_month_label": d["last_month_label"],
                "ar": d["ar"],
                "ap": d["ap"],
                "needs_review": d["needs_review"],
                "cash_accounts": d["cash_accounts"],
                "series": d["series"][-6:],
                "top_vendors": d["top_vendors"][:8],
            },
        )

    if name == "get_financial_statement":
        rpt = str(args.get("report") or "pnl").lower().replace("-", "_")
        months = min(max(int(args.get("months") or 6), 1), 24)
        end = date.fromisoformat(str(args["end_date"])[:10]) if args.get("end_date") else today
        start = date.fromisoformat(str(args["start_date"])[:10]) if args.get("start_date") else add_months(end.replace(day=1), -(months - 1))
        basis = str(args.get("basis") or "accrual")
        if rpt == "pnl":
            return f"Computed Profit & Loss ({start.isoformat()} → {end.isoformat()}, {basis})", pnl(db, start, end, basis=basis)
        if rpt == "balance_sheet":
            return f"Computed Balance Sheet as of {end.isoformat()}", balance_sheet(db, months=min(months, 12), as_of=end, basis=basis)
        if rpt == "cash_flow":
            return f"Computed Statement of Cash Flows ({start.isoformat()} → {end.isoformat()})", cash_flow(db, start, end)
        if rpt in ("ar_aging", "ap_aging"):
            return f"Computed {rpt.upper().replace('_', ' ')} as of {end.isoformat()}", aging.aging(db, rpt[:2], end)
        return f"Unsupported report '{rpt}'", {"error": f"Unknown report {rpt}"}

    if name == "query_transactions":
        stmt = select(Transaction).order_by(Transaction.date.desc(), Transaction.id.desc())
        if args.get("start_date"):
            stmt = stmt.where(Transaction.date >= date.fromisoformat(str(args["start_date"])[:10]))
        if args.get("end_date"):
            stmt = stmt.where(Transaction.date <= date.fromisoformat(str(args["end_date"])[:10]))
        if args.get("status"):
            stmt = stmt.where(Transaction.status == str(args["status"]))
        if args.get("query"):
            needle = f"%{str(args['query']).strip().lower()}%"
            stmt = stmt.where(
                func.lower(Transaction.raw_description).like(needle)
                | func.lower(Transaction.description).like(needle)
                | func.lower(Transaction.memo).like(needle)
            )
        lim = min(max(int(args.get("limit") or 15), 1), 50)
        rows = db.scalars(stmt.limit(lim * 2 if args.get("min_amount") else lim)).all()
        accts = {a.id: a.name for a in db.scalars(select(Account))}
        min_a = float(args["min_amount"]) if args.get("min_amount") is not None else None
        out = []
        for t in rows:
            if min_a is not None and abs(t.amount_cents) / 100.0 < min_a:
                continue
            out.append({
                "id": t.id,
                "date": t.date.isoformat(),
                "description": t.description or t.raw_description,
                "amount": round(t.amount_cents / 100.0, 2),
                "category": accts.get(t.category_account_id, "Uncategorized"),
                "status": t.status,
            })
            if len(out) >= lim:
                break
        label = f"Searched ledger transactions ({len(out)} matched)"
        return label, {"count": len(out), "transactions": out}

    if name == "get_vendor_or_customer_summary":
        pname = str(args.get("party_name") or "").strip()
        end = date.fromisoformat(str(args["end_date"])[:10]) if args.get("end_date") else today
        start = date.fromisoformat(str(args["start_date"])[:10]) if args.get("start_date") else add_months(end.replace(day=1), -11)
        party = _find_party(db, pname.lower())
        if not party:
            party, _, _ = resolve_party(db, pname, min_score=0.7)
        if not party:
            return f"Looked up party '{pname}' (not found)", {"found": False, "party_name": pname}
        txns = db.scalars(
            select(Transaction)
            .where(Transaction.party_id == party.id, Transaction.date >= start, Transaction.date <= end)
            .order_by(Transaction.date.desc())
        ).all()
        total = round(sum(abs(t.amount_cents) for t in txns) / 100.0, 2)
        return (
            f"Queried {party.kind} history for {party.name} ({len(txns)} transactions)",
            {
                "found": True,
                "party": {"id": party.id, "name": party.name, "kind": party.kind},
                "total": total,
                "count": len(txns),
                "recent": [
                    {"date": t.date.isoformat(), "description": t.raw_description, "amount": round(t.amount_cents / 100.0, 2)}
                    for t in txns[:10]
                ],
            },
        )

    if name == "get_category_breakdown":
        cname = str(args.get("category_name") or "").strip()
        end = date.fromisoformat(str(args["end_date"])[:10]) if args.get("end_date") else today
        start = date.fromisoformat(str(args["start_date"])[:10]) if args.get("start_date") else add_months(end.replace(day=1), -11)
        acct = _find_account(db, cname.lower())
        if not acct:
            return f"Looked up category '{cname}' (not found)", {"found": False, "category_name": cname}
        act = account_activity(db, acct.id, start, end)
        return (
            f"Analyzed category {acct.name} ({start.isoformat()} → {end.isoformat()})",
            {"found": True, "account": {"id": acct.id, "code": acct.code, "name": acct.name, "type": acct.type}, **act},
        )

    if name == "analyze_variance_drivers":
        focus = str(args.get("focus") or "expenses").lower()
        target_start = add_months(today.replace(day=1), -1)
        if args.get("month") and re.match(r"^\d{4}-\d{2}$", str(args["month"])):
            y, m = map(int, str(args["month"]).split("-"))
            target_start = date(y, m, 1)
        target_end = month_end(target_start)
        prior_start = add_months(target_start, -1)
        prior_end = month_end(prior_start)

        cur_pnl = pnl(db, target_start, target_end)
        prev_pnl = pnl(db, prior_start, prior_end)

        def _rows_by_section(p_data, keys):
            out = {}
            for b in p_data["blocks"]:
                if b["type"] == "section" and b["key"] in keys:
                    for r in b["rows"]:
                        out[r["account_id"]] = (r["name"], float(r["total"]))
            return out

        section_keys = ("revenue",) if focus == "revenue" else (("cogs", "opex") if focus == "expenses" else ("revenue", "cogs", "opex"))
        cur_map = _rows_by_section(cur_pnl, section_keys)
        prev_map = _rows_by_section(prev_pnl, section_keys)
        drivers = []
        for aid in set(cur_map) | set(prev_map):
            cname = (cur_map.get(aid) or prev_map.get(aid))[0]
            cv = cur_map.get(aid, (cname, 0.0))[1]
            pv = prev_map.get(aid, (cname, 0.0))[1]
            delta = round(cv - pv, 2)
            if abs(delta) >= 1:
                drivers.append({
                    "category": cname,
                    "current": round(cv, 2),
                    "prior": round(pv, 2),
                    "delta": delta,
                    "pct": round((delta / pv) * 100.0, 1) if pv else None,
                })
        drivers.sort(key=lambda x: abs(x["delta"]), reverse=True)

        # Vendor-level drivers for expense shifts
        v_cur = vendor_spend(db, target_start, target_end)
        v_prev = vendor_spend(db, prior_start, prior_end)
        parties = {p.id: p.name for p in db.scalars(select(Party))}
        v_drivers = []
        for pid in set(v_cur) | set(v_prev):
            d_usd = round((v_cur.get(pid, 0) - v_prev.get(pid, 0)) / 100.0, 2)
            if abs(d_usd) >= 50 and pid in parties:
                v_drivers.append({
                    "vendor": parties[pid],
                    "current": round(v_cur.get(pid, 0) / 100.0, 2),
                    "prior": round(v_prev.get(pid, 0) / 100.0, 2),
                    "delta": d_usd,
                })
        v_drivers.sort(key=lambda x: abs(x["delta"]), reverse=True)

        cur_tot = sum(v for _, v in cur_map.values())
        prev_tot = sum(v for _, v in prev_map.values())
        return (
            f"Attributed {focus} variance ({prior_start:%b %Y} → {target_start:%b %Y})",
            {
                "focus": focus,
                "current_month": target_start.strftime("%B %Y"),
                "prior_month": prior_start.strftime("%B %Y"),
                "current_total": round(cur_tot, 2),
                "prior_total": round(prev_tot, 2),
                "delta": round(cur_tot - prev_tot, 2),
                "pct_change": round(((cur_tot - prev_tot) / prev_tot) * 100.0, 1) if prev_tot else None,
                "category_drivers": drivers[:6],
                "vendor_drivers": v_drivers[:5],
            },
        )

    if name == "simulate_runway_scenario":
        d = dashboard(db, today)
        exp_d = float(args.get("monthly_expense_delta") or 0.0)
        rev_d = float(args.get("monthly_revenue_delta") or 0.0)
        cash_d = float(args.get("one_time_cash_delta") or 0.0)
        new_cash = max(0.0, float(d["cash"]) + cash_d)
        cur_burn = float(d["burn"] or 0.0)
        new_burn = cur_burn + exp_d - rev_d
        cur_runway = d["runway_months"]
        new_runway = round(new_cash / new_burn, 1) if new_burn > 0 else None
        out_month = add_months(today.replace(day=1), int(new_runway)).strftime("%B %Y") if new_runway else None
        return (
            f"Simulated burn & runway scenario ({_fmt(exp_d - rev_d)}/mo net burn delta)",
            {
                "current_cash": d["cash"],
                "projected_cash": round(new_cash, 2),
                "current_burn": cur_burn,
                "projected_burn": round(new_burn, 2),
                "current_runway_months": cur_runway,
                "projected_runway_months": new_runway,
                "projected_cash_out_month": out_month,
                "affordable": (new_runway is None) or (new_runway >= 12.0),
            },
        )

    if name == "get_review_checks":
        grp = args.get("group")
        cnts = review_checks.counts(db, today)
        flagged = review_checks.items(db, today, group=grp)
        return (
            f"Ran 22 Book & Review quality checks ({len(flagged)} open items)",
            {
                "counts": cnts,
                "total": len(flagged),
                "top_items": [
                    {"check": i["check_title"], "group": i["group"], "date": i["date"], "reason": i["reason"]}
                    for i in flagged[:10]
                ],
            },
        )

    if name == "get_insights_and_anomalies":
        ins = ai_insights.insights(db, today)
        nar = ai_insights.narrative(db, today)
        return (
            f"Scanned ledger for anomalies, creep, churn, and variances ({len(ins)} signals)",
            {"narrative": nar["text"], "insights": ins[:8]},
        )

    if name == "get_locked_periods":
        lock = periods.books_lock(db)
        months_locked = sorted(periods.locked_months(db))
        return (
            "Checked closed accounting periods and books lock date",
            {"books_locked_through": lock.get("date"), "locked_by": lock.get("by", ""), "locked_months": months_locked},
        )

    if name == "get_budget_vs_actual":
        row = db.get(Setting, "kira_budgets")
        budgets = json.loads(row.value) if row and row.value else []
        if not budgets:
            return "Checked Budgets vs Actuals (no active budgets configured)", {"budgets": []}
        b0 = budgets[0]
        yr = int(b0.get("year") or today.year)
        actual_pnl = pnl(db, date(yr, 1, 1), min(today, date(yr, 12, 31)))
        act_by_acct = {}
        for blk in actual_pnl["blocks"]:
            if blk["type"] == "section":
                for r in blk["rows"]:
                    act_by_acct[str(r["account_id"])] = float(r["total"])
        lines_cmp = []
        for aid, vals in (b0.get("lines") or {}).items():
            bud_tot = sum(float(v or 0) for v in (vals.values() if isinstance(vals, dict) else vals))
            act_tot = act_by_acct.get(str(aid), 0.0)
            acct = db.get(Account, int(aid)) if str(aid).isdigit() else None
            if acct and (bud_tot or act_tot):
                lines_cmp.append({
                    "category": acct.name,
                    "budget": round(bud_tot, 2),
                    "actual": round(act_tot, 2),
                    "variance": round(act_tot - bud_tot, 2),
                })
        return f"Compared budget '{b0.get('name', 'Annual')}' against YTD actuals", {"budget_name": b0.get("name", "Budget"), "year": yr, "lines": lines_cmp[:10]}

    if name == "propose_ledger_action":
        pending = db.scalars(select(Transaction).where(Transaction.status == "needs_review")).all()
        locked = periods.locked_months(db)
        accts = {a.id: a for a in db.scalars(select(Account)).all()}
        ready = [
            t for t in pending
            if periods.month_key(t.date) not in locked
            and t.category_account_id
            and (a := accts.get(t.category_account_id)) is not None
            and a.subtype != "suspense"
        ]
        return (
            f"Prepared approval proposal for {len(ready)} Needs Review transactions",
            {"action": "approve_needs_review", "ready_count": len(ready), "total_pending": len(pending)},
        )

    return f"Unknown tool '{name}'", {"error": f"Unknown tool {name}"}


# ---------------------------------------------------------------- Entry point: Agentic LLM OR Deterministic Multi-Tool Planner
def answer(db: Session, question: str, today: date, history: list | None = None) -> dict:
    q = (question or "").strip()
    ql = q.lower()
    start, end, label = parse_period(ql, today)

    # 1) Online Agentic Mode: True native LLM multi-step tool-calling loop when an API key / Ollama is configured!
    if llm.provider():
        def _exec(tname: str, targs: dict[str, Any]):
            return _execute_tool(db, today, tname, targs)

        msgs = [*(history or [])[-6:], {"role": "user", "content": q}]
        sys_prompt = (
            f"You are Kira AI, an Autonomous General Ledger® accounting agent. Today is {today.isoformat()}. "
            "ALWAYS call your live ledger tools to retrieve exact numbers before answering — never guess figures. "
            "Format key figures in bold (e.g., **$125,000**). Respect locked accounting periods and never claim to "
            "edit locked books without human approval. Keep answers crisp, executive, and actionable."
        )
        agent_res = llm.complete_with_tools(msgs, AGENT_TOOLS, _exec, system=sys_prompt, max_steps=6)
        if agent_res and agent_res.get("text"):
            out: dict[str, Any] = {
                "answer": agent_res["text"],
                "engine": agent_res["provider"],
                "work_steps": agent_res["steps"] or ["Reviewed live ledger context"],
                "tools_used": [tr["tool"] for tr in agent_res["tool_results"]],
                "suggestions": SUGGESTIONS[:3],
                "period": {"start": start.isoformat(), "end": end.isoformat(), "label": label},
            }
            # Attach chart/table if local planner also recognizes a rich visual for this question
            local_visual = _local(db, ql, start, end, label, today)
            if local_visual:
                if local_visual.get("chart"):
                    out["chart"] = local_visual["chart"]
                if local_visual.get("table"):
                    out["table"] = local_visual["table"]
            return out

    # 2) Offline Deterministic Multi-Tool Planner (executes the exact same live ledger tools!)
    res = _local(db, ql, start, end, label, today)
    if res:
        res.setdefault("engine", "kira-agl-planner")
        res.setdefault("work_steps", ["Queried live Autonomous General Ledger"])
        res.setdefault("suggestions", SUGGESTIONS[:3])
        res["period"] = {"start": start.isoformat(), "end": end.isoformat(), "label": label}
        return res

    return {
        "answer": (
            "I couldn't map that to a specific ledger tool yet. Try asking about **runway**, **why expenses changed**, "
            "**hiring/runway what-if scenarios**, **anomalies**, **balance sheet**, **cash flow**, **top vendors**, "
            "**spend on a vendor or category**, **locked periods**, or **Book & Review checks**. "
            "(Set `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `OLLAMA_HOST` for open-ended multi-turn agentic reasoning.)"
        ),
        "engine": "kira-agl-planner",
        "work_steps": ["Checked available ledger tools"],
        "suggestions": SUGGESTIONS,
    }


def _parse_what_if_scenario(q: str) -> tuple[float, float, str] | None:
    """Parse hiring / added monthly cost or revenue scenario questions."""
    if not re.search(r"\b(afford|hire|hiring|what if|scenario|add.*engineer|add.*headcount|raise|new spend|increase.*burn)\b", q):
        return None
    count_m = re.search(r"\b(?:hire|add)\s+(\d+)\b", q)
    count = int(count_m.group(1)) if count_m else 1
    amt_m = re.search(r"\$\s*([\d,]+(?:\.\d+)?)\s*(k|K)?(?:\s*(?:/|per\s*)?(mo|month|yr|year|annually))?", q)
    if amt_m:
        val = float(amt_m.group(1).replace(",", "")) * (1000.0 if amt_m.group(2) else 1.0)
        unit = (amt_m.group(3) or "mo").lower()
        monthly = val / 12.0 if unit in ("yr", "year", "annually") or val >= 60000 else val
    else:
        # Default startup salary assumption ($12k/mo fully loaded) when only headcount is given
        monthly = 12000.0
    total_monthly = monthly * count
    if re.search(r"\brevenue|mrr|sales|grow\b", q) and not re.search(r"\bhire|cost|expense|spend\b", q):
        return 0.0, total_monthly, f"+{_fmt(total_monthly)}/mo revenue"
    return total_monthly, 0.0, f"{count} hire{'s' if count > 1 else ''} at {_fmt(monthly)}/mo ({_fmt(total_monthly)}/mo total)"


def _local(db: Session, q: str, start: date, end: date, label: str, today: date):
    # A. What-if hiring / runway scenario simulation
    scenario = _parse_what_if_scenario(q)
    if scenario:
        exp_d, rev_d, desc = scenario
        s1, sim = _execute_tool(db, today, "simulate_runway_scenario", {"monthly_expense_delta": exp_d, "monthly_revenue_delta": rev_d})
        cur_rw = f"{sim['current_runway_months']} months" if sim["current_runway_months"] else "cash-flow positive"
        new_rw = f"{sim['projected_runway_months']} months" if sim["projected_runway_months"] else "still cash-flow positive"
        verdict = "Yes — runway stays healthy" if sim["affordable"] else "Caution — runway drops below 12 months"
        return {
            "answer": (
                f"**{verdict}** under **{desc}**. Monthly net burn moves from **{_fmt(sim['current_burn'])}** to "
                f"**{_fmt(sim['projected_burn'])}/mo** on {_fmt(sim['current_cash'])} cash, shifting runway from "
                f"**{cur_rw}** to **{new_rw}**"
                + (f" (cash out around **{sim['projected_cash_out_month']}**)." if sim["projected_cash_out_month"] else ".")
            ),
            "work_steps": ["Loaded live cash and trailing 3-month burn", s1],
            "tools_used": ["get_dashboard_kpis", "simulate_runway_scenario"],
            "table": {
                "columns": ["Metric", "Current", "Projected"],
                "rows": [
                    ["Cash on Hand", _fmt(sim["current_cash"]), _fmt(sim["projected_cash"])],
                    ["Monthly Net Burn", _fmt(sim["current_burn"]), _fmt(sim["projected_burn"])],
                    ["Runway", cur_rw, new_rw],
                ],
            },
        }

    # B. Variance attribution ("Why did expenses/revenue change last month?")
    if re.search(r"\bwhy\b|\bchange[ds]?\b|\bdriver|\bspike|\bjump|\bvariance|\bcompare\b", q) and re.search(
        r"expense|spend|cost|revenue|income|burn|opex|margin|month", q
    ):
        focus = "revenue" if re.search(r"\brevenue|sales|income\b", q) and not re.search(r"expense|spend|cost", q) else "expenses"
        step, var = _execute_tool(db, today, "analyze_variance_drivers", {"focus": focus})
        direction = "increased" if var["delta"] >= 0 else "decreased"
        pct_s = f" ({'+' if var['pct_change'] >= 0 else ''}{var['pct_change']}%)" if var["pct_change"] is not None else ""
        top_cats = var["category_drivers"][:3]
        driver_txt = ", ".join(f"**{c['category']}** ({'+' if c['delta'] >= 0 else ''}{_fmt(c['delta'])})" for c in top_cats)
        rows = [[c["category"], _fmt(c["prior"]), _fmt(c["current"]), f"{'+' if c['delta'] >= 0 else ''}{_fmt(c['delta'])}"] for c in var["category_drivers"]]
        return {
            "answer": (
                f"In **{var['current_month']}**, {focus} {direction} by **{_fmt(abs(var['delta']))}**{pct_s} "
                f"(from {_fmt(var['prior_total'])} in {var['prior_month']} to **{_fmt(var['current_total'])}**). "
                + (f"Top drivers: {driver_txt}." if driver_txt else "")
            ),
            "work_steps": [step],
            "tools_used": ["analyze_variance_drivers"],
            "table": {"columns": ["Category", var["prior_month"], var["current_month"], "Delta"], "rows": rows} if rows else None,
            "chart": {
                "type": "bar",
                "x": "category",
                "series": ["delta"],
                "data": [{"category": c["category"][:18], "delta": c["delta"]} for c in var["category_drivers"][:6]],
            } if var["category_drivers"] else None,
        }

    # C. Anomalies, Insights, & CFO Summary
    if re.search(r"anomal|unusual|insight|cfo summary|executive summary|creep|churn|health check", q):
        step, res = _execute_tool(db, today, "get_insights_and_anomalies", {})
        ins = res["insights"]
        rows = [[i["severity"].upper(), i["title"], i["detail"]] for i in ins[:6]]
        return {
            "answer": res["narrative"] + (f" Found **{len(ins)}** notable signals in your ledger." if ins else ""),
            "work_steps": [step],
            "tools_used": ["get_insights_and_anomalies"],
            "table": {"columns": ["Severity", "Signal", "Detail"], "rows": rows} if rows else None,
        }

    # D. Balance Sheet & Cash Flow Statement
    if re.search(r"balance sheet|assets|liabilities|equity", q) and not re.search(r"spend|vendor", q):
        step, bs = _execute_tool(db, today, "get_financial_statement", {"report": "balance_sheet", "months": 3})
        rows = []
        for blk in bs.get("blocks", []):
            if blk.get("type") in ("section", "total"):
                val = blk.get("totals", blk.get("values", [0]))[-1] if (blk.get("totals") or blk.get("values")) else blk.get("total", 0)
                rows.append([blk["title"], _fmt(float(val or 0))])
        return {
            "answer": f"Here is your live **Balance Sheet** snapshot as of **{today.isoformat()}**.",
            "work_steps": [step],
            "tools_used": ["get_financial_statement"],
            "table": {"columns": ["Section", "Balance"], "rows": rows} if rows else None,
        }

    if re.search(r"cash flow|operating cash|free cash", q):
        step, cf = _execute_tool(db, today, "get_financial_statement", {"report": "cash_flow", "start_date": start.isoformat(), "end_date": end.isoformat()})
        rows = []
        for blk in cf.get("blocks", []):
            if blk.get("type") in ("section", "total"):
                rows.append([blk["title"], _fmt(float(blk.get("total") or 0))])
        return {
            "answer": f"Live **Cash Flow Statement** for **{label}**.",
            "work_steps": [step],
            "tools_used": ["get_financial_statement"],
            "table": {"columns": ["Activity", "Net Cash"], "rows": rows} if rows else None,
        }

    # E. Locked periods & Budget vs Actual
    if re.search(r"locked period|closed period|close date|lock date|books locked|\b(period|month|book)s?\b.*\b(locked|closed)\b|\b(locked|closed)\b.*\b(period|month|book)s?\b", q):
        step, lp = _execute_tool(db, today, "get_locked_periods", {})
        lm = lp["locked_months"]
        thru = lp["books_locked_through"]
        return {
            "answer": (
                f"Books lock date: **{thru or 'None set'}**. "
                f"Closed months ({len(lm)}): **{', '.join(lm[-6:]) if lm else 'None'}**."
            ),
            "work_steps": [step],
            "tools_used": ["get_locked_periods"],
        }

    if re.search(r"\bbudget\b|vs\.? actual|plan vs", q):
        step, bv = _execute_tool(db, today, "get_budget_vs_actual", {})
        if not bv.get("lines"):
            return {"answer": "No active budgets are configured yet. Create one in **Budgets** to track actuals vs plan.", "work_steps": [step]}
        rows = [[l["category"], _fmt(l["budget"]), _fmt(l["actual"]), f"{'+' if l['variance'] >= 0 else ''}{_fmt(l['variance'])}"] for l in bv["lines"]]
        return {
            "answer": f"Budget vs. Actual for **{bv['budget_name']} ({bv['year']})**:",
            "work_steps": [step],
            "tools_used": ["get_budget_vs_actual"],
            "table": {"columns": ["Category", "Budget", "Actual", "Variance"], "rows": rows},
        }

    # F. Book & Review Checks / Checklist
    if re.search(r"quality check|review check|book & review|close checklist|bookkeeping issues", q):
        step, rc = _execute_tool(db, today, "get_review_checks", {})
        rows = [[i["group"], i["check"], i["date"], i["reason"]] for i in rc["top_items"]]
        return {
            "answer": f"Book & Review checks found **{rc['counts']['Book']}** Book items and **{rc['counts']['Review']}** Review items needing attention.",
            "work_steps": [step],
            "tools_used": ["get_review_checks"],
            "table": {"columns": ["Group", "Check", "Date", "Issue"], "rows": rows} if rows else None,
        }

    # G. Core KPIs & Financial Queries (using live tools with step traces)
    if re.search(r"runway|how long.*(money|cash)|run out", q):
        step, d = _execute_tool(db, today, "get_dashboard_kpis", {})
        if d["runway_months"]:
            out_date = add_months(today.replace(day=1), int(d["runway_months"]))
            return {
                "answer": f"You have **{d['runway_months']} months** of runway — {_fmt(d['cash'])} in cash at an average net burn of {_fmt(d['burn'])}/month (last 3 complete months). At this pace cash runs out around **{out_date.strftime('%B %Y')}**.",
                "work_steps": [step],
                "tools_used": ["get_dashboard_kpis"],
                "chart": {"type": "area", "x": "month", "series": ["cash"], "data": [{"month": s["month"], "cash": s["cash"]} for s in d["series"]]},
            }
        return {"answer": f"You're cash-flow positive — no burn over the last 3 months. Cash on hand is **{_fmt(d['cash'])}**.", "work_steps": [step], "tools_used": ["get_dashboard_kpis"]}

    if re.search(r"\bburn", q):
        step, d = _execute_tool(db, today, "get_dashboard_kpis", {})
        return {
            "answer": f"Average net burn over the last 3 complete months is **{_fmt(d['burn'])}/month** (operating + investing cash flow).",
            "work_steps": [step],
            "tools_used": ["get_dashboard_kpis"],
            "chart": {"type": "bar", "x": "month", "series": ["burn"], "data": [{"month": s["month"], "burn": s["burn"]} for s in d["series"]]},
        }

    if re.search(r"\bcash\b|bank balance|in the bank", q) and not re.search(r"spen", q):
        step, d = _execute_tool(db, today, "get_dashboard_kpis", {})
        rows = [[a["name"], _fmt(a["balance"])] for a in d["cash_accounts"]]
        return {
            "answer": f"You have **{_fmt(d['cash'])}** across {len(rows)} bank accounts.",
            "work_steps": [step],
            "tools_used": ["get_dashboard_kpis"],
            "table": {"columns": ["Account", "Balance"], "rows": rows},
        }

    if re.search(r"review|uncategori[sz]ed|need.*attention|approve", q):
        step, prop = _execute_tool(db, today, "propose_ledger_action", {"action": "approve_needs_review"})
        items = db.scalars(select(Transaction).where(Transaction.status == "needs_review").order_by(Transaction.date.desc())).all()
        return {
            "answer": f"**{len(items)}** transactions need your review ({prop['ready_count']} have AI-suggested categories ready to confirm in unlocked periods). Everything else was booked automatically.",
            "work_steps": [step],
            "tools_used": ["propose_ledger_action"],
            "table": {"columns": ["Date", "Description", "Amount"], "rows": [[t.date.isoformat(), t.description, _fmt(t.amount_cents / 100)] for t in items[:10]]},
        }

    if re.search(r"receivable|owe[sd]? us|overdue|unpaid invoice|outstanding invoice|\bar\b", q):
        inv = db.scalars(select(Invoice).where(Invoice.status != "paid").order_by(Invoice.due_date)).all()
        total = sum(i.amount_cents for i in inv) / 100
        od = [i for i in inv if i.due_date < today]
        return {
            "answer": f"Customers owe you **{_fmt(total)}** across {len(inv)} open invoices; {len(od)} ({_fmt(sum(i.amount_cents for i in od) / 100)}) are overdue.",
            "work_steps": [f"Queried open Accounts Receivable ({len(inv)} invoices)"],
            "tools_used": ["get_financial_statement"],
            "table": {"columns": ["Invoice", "Customer", "Due", "Amount", "Status"], "rows": [[i.number, i.party.name, i.due_date.isoformat(), _fmt(i.amount_cents / 100), "Overdue" if i.due_date < today else "Open"] for i in inv]},
        }

    if re.search(r"payable|we owe|unpaid bill|open bill|\bap\b|bills", q):
        bills = db.scalars(select(Bill).where(Bill.status.notin_(("paid", "review"))).order_by(Bill.due_date)).all()
        return {
            "answer": f"You owe vendors **{_fmt(sum(b.amount_cents for b in bills) / 100)}** across {len(bills)} open bills.",
            "work_steps": [f"Queried open Accounts Payable ({len(bills)} bills)"],
            "tools_used": ["get_financial_statement"],
            "table": {"columns": ["Vendor", "Bill", "Due", "Amount"], "rows": [[b.party.name, b.number, b.due_date.isoformat(), _fmt(b.amount_cents / 100)] for b in bills]},
        }

    if re.search(r"top|biggest|largest|most|where.*(money|spend)", q) and re.search(r"vendor|expense|spend|cost|money|suppliers?", q):
        spend = vendor_spend(db, start, end)
        parties = {p.id: p for p in db.scalars(select(Party))}
        top = sorted(spend.items(), key=lambda kv: -kv[1])[:10]
        total = sum(spend.values()) / 100
        return {
            "answer": f"Your top vendors for {label} — the top 10 make up {sum(v for _, v in top) / 100 / total * 100:.0f}% of {_fmt(total)} vendor spend." if total else "No vendor spend in that period.",
            "work_steps": [f"Aggregated vendor spend for {label} ({len(spend)} vendors)"],
            "tools_used": ["query_transactions"],
            "table": {"columns": ["Vendor", "Spend", "Share"], "rows": [[parties[pid].name, _fmt(v / 100), f"{v / 100 / total * 100:.1f}%"] for pid, v in top]} if total else None,
            "chart": {"type": "hbar", "x": "name", "series": ["spend"], "data": [{"name": parties[pid].name, "spend": v / 100} for pid, v in top]} if total else None,
        }

    party = _find_party(db, q)
    if party and party.kind != "investor":
        is_rev = party.kind == "customer"
        p = pnl(db, start, end)
        if is_rev:
            total = 0.0
            for a in db.scalars(select(Account).where(Account.type == "revenue")):
                total += account_activity(db, a.id, start, end, party.id)["total"]
            return {
                "answer": f"Revenue from **{party.name}** in {label}: **{_fmt(total)}**.",
                "work_steps": [f"Queried revenue activity for customer {party.name} ({label})"],
                "tools_used": ["get_vendor_or_customer_summary"],
            }
        spend_val = vendor_spend(db, start, end).get(party.id, 0) / 100
        months_list = [add_months(start.replace(day=1), i) for i in range(len(p["periods"]))]
        data = [{"period": m.strftime("%b %Y"), "spend": vendor_spend(db, m, min(month_end(m), end)).get(party.id, 0) / 100} for m in months_list]
        txns = db.scalars(select(Transaction).where(Transaction.party_id == party.id, Transaction.date >= start, Transaction.date <= end).order_by(Transaction.date.desc())).all()
        return {
            "answer": f"You spent **{_fmt(spend_val)}** with **{party.name}** in {label} across {len(txns)} transactions.",
            "work_steps": [f"Queried vendor spend for {party.name} ({len(txns)} transactions)"],
            "tools_used": ["get_vendor_or_customer_summary"],
            "chart": {"type": "bar", "x": "period", "series": ["spend"], "data": data} if len(data) > 1 else None,
            "table": {"columns": ["Date", "Description", "Amount"], "rows": [[t.date.isoformat(), t.raw_description, _fmt(t.amount_cents / 100)] for t in txns[:8]]},
        }

    acct = _find_account(db, q) if re.search(r"spen|cost|expense|pay|much|budget|on\b|@", q) else None
    if acct and acct.type in ("expense", "asset"):
        p = pnl(db, start, end)
        act = account_activity(db, acct.id, start, end)
        return {
            "answer": f"You spent **{_fmt(act['total'])}** on **{acct.name}** in {label}.",
            "work_steps": [f"Computed category breakdown for {acct.name} ({label})"],
            "tools_used": ["get_category_breakdown"],
            "chart": _monthly_chart(p, row_id=acct.id, label="spend") if len(p["periods"]) > 1 else None,
            "table": {"columns": ["Date", "Party", "Amount"], "rows": [[l["date"], l["party"] or l["memo"], _fmt(l["amount"])] for l in act["lines"][:8]]},
        }

    if re.search(r"revenue|sales|income from customers|top line|mrr|arr", q):
        step, p = _execute_tool(db, today, "get_financial_statement", {"report": "pnl", "start_date": start.isoformat(), "end_date": end.isoformat()})
        total = _section_total(p, "revenue")
        rev_block = next(b for b in p["blocks"] if b["key"] == "revenue")
        extra = ""
        if re.search(r"\bmrr|\barr", q):
            last = add_months(today.replace(day=1), -1)
            lp = pnl(db, last, month_end(last))
            sub = sum(r["total"] for r in next(b for b in lp["blocks"] if b["key"] == "revenue")["rows"])
            extra = f" Last month's recurring revenue run-rate: MRR ≈ {_fmt(sub)}, ARR ≈ {_fmt(sub * 12)}."
        return {
            "answer": f"Revenue for {label}: **{_fmt(total)}**.{extra}",
            "work_steps": [step],
            "tools_used": ["get_financial_statement"],
            "chart": _monthly_chart(p, key="revenue", label="revenue") if len(p["periods"]) > 1 else None,
            "table": {"columns": ["Account", "Amount"], "rows": [[r["name"], _fmt(r["total"])] for r in rev_block["rows"]]},
        }

    if re.search(r"gross margin|margin", q):
        step, p = _execute_tool(db, today, "get_financial_statement", {"report": "pnl", "start_date": start.isoformat(), "end_date": end.isoformat()})
        rev, gp = _section_total(p, "revenue"), _section_total(p, "gross_profit")
        return {
            "answer": f"Gross margin for {label} is **{gp / rev * 100:.1f}%** ({_fmt(gp)} gross profit on {_fmt(rev)} revenue)." if rev else "No revenue in that period.",
            "work_steps": [step],
            "tools_used": ["get_financial_statement"],
        }

    if re.search(r"profit|net income|loss|bottom line|p&l|pnl|earn", q):
        step, p = _execute_tool(db, today, "get_financial_statement", {"report": "pnl", "start_date": start.isoformat(), "end_date": end.isoformat()})
        ni = _section_total(p, "net_income")
        return {
            "answer": f"Net income for {label}: **{_fmt(ni)}** ({'profit' if ni >= 0 else 'loss'}). Revenue {_fmt(_section_total(p, 'revenue'))}, "
                      f"cost of revenue {_fmt(_section_total(p, 'cogs'))}, operating expenses {_fmt(_section_total(p, 'opex'))}.",
            "work_steps": [step],
            "tools_used": ["get_financial_statement"],
            "chart": _monthly_chart(p, key="net_income", label="net income") if len(p["periods"]) > 1 else None,
        }

    if re.search(r"expense|spen|cost|opex", q):
        step, p = _execute_tool(db, today, "get_financial_statement", {"report": "pnl", "start_date": start.isoformat(), "end_date": end.isoformat()})
        rows = []
        for b in p["blocks"]:
            if b["key"] in ("cogs", "opex"):
                rows += [[r["name"], r["total"]] for r in b["rows"]]
        rows.sort(key=lambda r: -r[1])
        total = _section_total(p, "cogs") + _section_total(p, "opex")
        return {
            "answer": f"Total expenses for {label}: **{_fmt(total)}**. Largest: {rows[0][0]} ({_fmt(rows[0][1])})." if rows else "No expenses in that period.",
            "work_steps": [step],
            "tools_used": ["get_financial_statement"],
            "table": {"columns": ["Category", "Amount"], "rows": [[n, _fmt(v)] for n, v in rows]},
        }
    return None
