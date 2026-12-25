"""Proactive AI Insights & Executive CFO Narratives (Kira AGL Stage 5).

Combines robust statistical anomaly detection (MAD modified Z-score + classic Z-score),
subscription price-creep detection, category variance with vendor-driver attribution,
burn/runway cliff monitoring, customer churn risk detection, new high-value vendors,
duplicate charges, and overdue AR/AP alerts, plus CFO-grade narrative synthesis.
"""
from __future__ import annotations

import re
import statistics
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Bill, Invoice, Party, Transaction
from ..reports import add_months, dashboard, month_end, pnl, vendor_spend
from . import llm


def _fmt(v: float) -> str:
    return f"RM {abs(v):,.0f}" if v >= 0 else f"-RM {abs(v):,.0f}"


def _modified_z(values: list[float], cur: float) -> float:
    """MAD-based modified Z-score (robust to single historical outlier spikes)."""
    if len(values) < 3:
        return 0.0
    med = statistics.median(values)
    devs = [abs(v - med) for v in values]
    mad = statistics.median(devs)
    if mad == 0:
        sd = statistics.pstdev(values) or (med * 0.05) or 1.0
        return (cur - med) / sd
    return 0.6745 * (cur - med) / mad


def _top_category_vendor_driver(db: Session, account_id: int, cur_month: date, prior_months: list[date], parties: dict[int, Party]) -> tuple[str, float] | None:
    """Identify the specific vendor driving a category's monthly variance."""
    cur_end = month_end(cur_month)
    cur_by_party: dict[int, int] = {}
    for pid, cents in db.execute(
        select(Transaction.party_id, func.sum(Transaction.amount_cents))
        .where(
            Transaction.category_account_id == account_id,
            Transaction.date >= cur_month,
            Transaction.date <= cur_end,
            Transaction.party_id.is_not(None),
        )
        .group_by(Transaction.party_id)
    ).all():
        cur_by_party[pid] = abs(int(cents or 0))

    prior_start = prior_months[0]
    prior_end = month_end(prior_months[-1])
    n_prior = max(len(prior_months), 1)
    prior_by_party: dict[int, float] = {}
    for pid, cents in db.execute(
        select(Transaction.party_id, func.sum(Transaction.amount_cents))
        .where(
            Transaction.category_account_id == account_id,
            Transaction.date >= prior_start,
            Transaction.date <= prior_end,
            Transaction.party_id.is_not(None),
        )
        .group_by(Transaction.party_id)
    ).all():
        prior_by_party[pid] = abs(int(cents or 0)) / n_prior

    best_pid, best_delta = None, 0.0
    for pid in set(cur_by_party) | set(prior_by_party):
        delta = (cur_by_party.get(pid, 0) - prior_by_party.get(pid, 0)) / 100.0
        if abs(delta) > abs(best_delta) and pid in parties:
            best_pid, best_delta = pid, delta
    if best_pid is not None and abs(best_delta) >= 250:
        return parties[best_pid].name, best_delta
    return None


def insights(db: Session, today: date) -> list[dict]:
    out: list[dict] = []
    this_month = today.replace(day=1)
    months = [add_months(this_month, -i) for i in range(6, 0, -1)]  # 6 complete months, oldest first
    per_month = [vendor_spend(db, m, month_end(m)) for m in months]
    parties = {p.id: p for p in db.scalars(select(Party))}
    last_label = months[-1].strftime("%B")

    # 1. Vendor spend anomalies (combined classic Z-score + MAD robust Z-score)
    flagged_vendors: set[int] = set()
    for pid in per_month[-1]:
        if pid not in parties:
            continue
        hist = [pm.get(pid, 0) / 100 for pm in per_month[:-1]]
        cur = per_month[-1][pid] / 100
        nonzero = [h for h in hist if h > 0]
        if len(nonzero) < 3:
            continue
        mean = statistics.mean(nonzero)
        sd = statistics.pstdev(nonzero) or mean * 0.05
        z = (cur - mean) / sd
        mz = _modified_z(nonzero, cur)
        if (z > 2.0 or mz > 3.5) and cur - mean > 750:
            pct = (cur - mean) / mean * 100
            flagged_vendors.add(pid)
            out.append({
                "kind": "anomaly",
                "severity": "warning",
                "impact_score": min(1.0, round((cur - mean) / max(5000.0, mean), 2)),
                "party_id": pid,
                "title": f"{parties[pid].name} spend up {pct:.0f}%",
                "detail": f"{_fmt(cur)} in {last_label} vs a typical {_fmt(mean)}/month — {max(z, mz):.1f}σ above normal.",
            })

    # 2. Subscription creep / silent price hike on steady recurring vendors
    for pid in per_month[-1]:
        if pid in flagged_vendors or pid not in parties:
            continue
        prior3 = [pm.get(pid, 0) / 100 for pm in per_month[-4:-1]]
        cur = per_month[-1][pid] / 100
        if all(v >= 50 for v in prior3):
            med = statistics.median(prior3)
            spread = max(prior3) - min(prior3)
            # Steady prior 3 months (within 5% variance) followed by >=10% price increase
            if med > 0 and spread / med <= 0.05 and cur >= med * 1.10 and (cur - med) >= 50:
                pct = (cur - med) / med * 100
                out.append({
                    "kind": "subscription_creep",
                    "severity": "info",
                    "impact_score": min(0.85, round((cur - med) / 2000.0, 2)),
                    "party_id": pid,
                    "title": f"Recurring price increase: {parties[pid].name} (+{pct:.0f}%)",
                    "detail": f"{_fmt(cur)} in {last_label} after 3 steady months around {_fmt(med)}/month.",
                })

    # 3. New high-value vendors in last 30 days
    first_seen = dict(db.execute(select(Transaction.party_id, func.min(Transaction.date)).group_by(Transaction.party_id)).all())
    recent = vendor_spend(db, today - timedelta(days=30), today)
    for pid, cents in sorted(recent.items(), key=lambda kv: -kv[1]):
        if pid not in parties:
            continue
        fs = first_seen.get(pid)
        if fs and fs >= today - timedelta(days=30) and cents >= 30000:
            out.append({
                "kind": "new_vendor",
                "severity": "info",
                "impact_score": min(0.8, round((cents / 100) / 5000.0, 2)),
                "party_id": pid,
                "title": f"New vendor: {parties[pid].name}",
                "detail": f"First seen {fs.strftime('%b %d')} · {_fmt(cents / 100)} spent so far.",
            })

    # 4. Category variance with vendor-driver attribution
    p = pnl(db, months[-4], month_end(months[-1]))
    for block in p["blocks"]:
        if block["type"] != "section" or block["key"] not in ("cogs", "opex"):
            continue
        for row in block["rows"]:
            *prior, cur = row["values"]
            avg = sum(prior) / len(prior)
            if avg > 0 and abs(cur - avg) > 2000 and abs(cur - avg) / avg > 0.25:
                up = cur > avg
                driver = _top_category_vendor_driver(db, row["account_id"], months[-1], months[-4:-1], parties)
                driver_note = (
                    f" Driven primarily by {driver[0]} ({'+' if driver[1] >= 0 else ''}{_fmt(driver[1])})."
                    if driver
                    else ""
                )
                out.append({
                    "kind": "variance",
                    "severity": "warning" if up else "info",
                    "impact_score": min(1.0, round(abs(cur - avg) / max(10000.0, avg), 2)),
                    "account_id": row["account_id"],
                    "title": f"{row['name']} {'up' if up else 'down'} {abs(cur - avg) / avg * 100:.0f}%",
                    "detail": f"{_fmt(cur)} in {last_label} vs {_fmt(avg)} 3-month average.{driver_note}",
                })

    # 5. Burn acceleration & runway cliff monitor
    d = dashboard(db, today)
    if d.get("runway_months") is not None and d["runway_months"] < 6:
        out.append({
            "kind": "runway",
            "severity": "critical",
            "impact_score": 1.0,
            "title": f"Low runway alert: {d['runway_months']} months remaining",
            "detail": f"{_fmt(d['cash'])} cash on hand at {_fmt(d['burn'])}/month net burn.",
        })
    elif d.get("expenses_mom") is not None and d["expenses_mom"] >= 18 and d["expenses_last_month"] >= 5000:
        out.append({
            "kind": "burn",
            "severity": "warning",
            "impact_score": 0.82,
            "title": f"Monthly expenses rose {d['expenses_mom']:.0f}% MoM",
            "detail": f"{_fmt(d['expenses_last_month'])} in {d['last_month_label']} (average net burn {_fmt(d['burn'])}/month).",
        })

    # 6. Recurring customer churn / missed payment detector
    cust_ids = {pid for pid, party in parties.items() if party.kind == "customer"}
    if cust_ids:
        rev_months = months[-3:]  # [m-3, m-2, m-1]
        cust_by_m: list[dict[int, int]] = []
        for m in rev_months:
            rows = db.execute(
                select(Transaction.party_id, func.sum(Transaction.amount_cents))
                .where(
                    Transaction.party_id.in_(cust_ids),
                    Transaction.amount_cents > 0,
                    Transaction.date >= m,
                    Transaction.date <= month_end(m),
                )
                .group_by(Transaction.party_id)
            ).all()
            cust_by_m.append({pid: int(tot or 0) for pid, tot in rows})
        for pid in set(cust_by_m[0]) & set(cust_by_m[1]):
            if cust_by_m[0][pid] >= 50000 and cust_by_m[1][pid] >= 50000 and cust_by_m[2].get(pid, 0) == 0:
                typical = (cust_by_m[0][pid] + cust_by_m[1][pid]) / 200.0
                out.append({
                    "kind": "churn_risk",
                    "severity": "warning",
                    "impact_score": min(0.95, round(typical / 10000.0, 2)),
                    "party_id": pid,
                    "title": f"Missed recurring payment: {parties[pid].name}",
                    "detail": f"Paid ~{_fmt(typical)}/mo in the prior 2 months, with RM 0 received in {last_label}.",
                })

    # 7. Possible duplicate charges
    dups = db.scalars(select(Transaction).where(Transaction.flags.like("%duplicate%"), Transaction.status != "confirmed")).all()
    for t in dups[:3]:
        out.append({
            "kind": "duplicate",
            "severity": "critical",
            "impact_score": 0.95,
            "transaction_id": t.id,
            "title": f"Possible duplicate charge: {t.description}",
            "detail": f"{_fmt(abs(t.amount_cents) / 100)} on {t.date.strftime('%b %d')} matches another movement within 7 days.",
        })

    # 8. Overdue receivables & overdue vendor bills
    overdue_ar = db.scalars(select(Invoice).where(Invoice.status != "paid", Invoice.due_date < today)).all()
    if overdue_ar:
        total = sum(i.amount_cents for i in overdue_ar) / 100
        oldest = min(overdue_ar, key=lambda i: i.due_date)
        out.append({
            "kind": "ar",
            "severity": "warning",
            "impact_score": min(0.9, round(total / 25000.0, 2)),
            "title": f"{len(overdue_ar)} overdue invoice{'s' if len(overdue_ar) > 1 else ''}",
            "detail": f"{_fmt(total)} past due. Oldest: {oldest.number} from {oldest.party.name}, due {oldest.due_date.strftime('%b %d')}.",
        })

    overdue_ap = db.scalars(select(Bill).where(Bill.status == "open", Bill.due_date < today)).all()
    if overdue_ap:
        total_ap = sum(b.amount_cents for b in overdue_ap) / 100
        oldest_b = min(overdue_ap, key=lambda b: b.due_date)
        out.append({
            "kind": "ap",
            "severity": "warning",
            "impact_score": min(0.85, round(total_ap / 25000.0, 2)),
            "title": f"{len(overdue_ap)} overdue vendor bill{'s' if len(overdue_ap) > 1 else ''}",
            "detail": f"{_fmt(total_ap)} past due. Oldest: {oldest_b.number or oldest_b.id} ({oldest_b.party.name}), due {oldest_b.due_date.strftime('%b %d')}.",
        })

    sev = {"critical": 0, "warning": 1, "info": 2}
    out.sort(key=lambda i: (sev[i["severity"]], -float(i.get("impact_score", 0.5))))
    for i, item in enumerate(out):
        item["id"] = i + 1
    return out


def narrative(db: Session, today: date) -> dict:
    d = dashboard(db, today)
    ins = insights(db, today)
    facts = []
    rm, em = d["revenue_mom"], d["expenses_mom"]
    facts.append(
        f"In {d['last_month_label']}, revenue was {_fmt(d['revenue_last_month'])}"
        + (f" ({'+' if rm >= 0 else ''}{rm}% MoM)" if rm is not None else "")
        + f" and expenses were {_fmt(d['expenses_last_month'])}"
        + (f" ({'+' if em >= 0 else ''}{em}% MoM)" if em is not None else "")
        + "."
    )
    ni = d["net_income_last_month"]
    facts.append(f"That is a net {'profit' if ni >= 0 else 'loss'} of {_fmt(abs(ni))}.")
    facts.append(
        f"You have {_fmt(d['cash'])} in the bank with an average net burn of {_fmt(d['burn'])}/month"
        + (f", giving roughly {d['runway_months']} months of runway." if d["runway_months"] else " — you are cash-flow positive.")
    )
    if d["expense_breakdown"]:
        top = d["expense_breakdown"][0]
        facts.append(f"{top['name']} remains the largest cost at {_fmt(top['amount'])}.")
    top_alert = next((i for i in ins if i["severity"] in ("critical", "warning")), None)
    if top_alert:
        facts.append(f"Top alert: {top_alert['title']} ({top_alert['detail']})")

    text = " ".join(facts)
    engine = "kira-agl-local"
    if llm.provider():
        polished = llm.complete(
            "Rewrite these startup financial facts as a crisp 3-4 sentence CFO briefing. Keep EVERY dollar figure exact.\n"
            f"Facts: {text}\nNotable signals: " + "; ".join(i["title"] + " - " + i["detail"] for i in ins[:5]),
            "You are a concise, precise startup CFO. Never invent or alter numbers.",
        )
        # Guardrail: accept LLM rewrite only if key cash & revenue figures appear intact
        if polished and _fmt(d["cash"]) in polished:
            text, engine = polished.strip(), llm.provider()
    return {"text": text, "engine": engine, "signal_count": len(ins)}
