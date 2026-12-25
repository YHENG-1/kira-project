"""AR and AP Aging, as Kira shows them (recorded from Kira with test bills, Nov 2026).

What customers still owe on invoices (AR) or the company still owes on bills (AP), sorted by how
many days past due each one is on the "as of" day: Current (due that day or later), 1-30 Days,
31-60 Days, 61-90 Days, Older. Only documents dated on or before that day count, and only while
unpaid then; a document dated later is left out even when the period shown runs past it.

The detail lists each customer (vendor) in name order, its documents oldest first, a total line
for each, then the total outstanding and each bucket's share of it.
"""
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .ledger import dollars
from .models import Bill, Invoice

BUCKETS = ["Current", "1-30 Days", "31-60 Days", "61-90 Days", "Older"]


class UnknownKind(ValueError):
    pass


def bucket(days_overdue: int) -> int:
    if days_overdue <= 0:
        return 0
    if days_overdue <= 30:
        return 1
    if days_overdue <= 60:
        return 2
    if days_overdue <= 90:
        return 3
    return 4


def aging(db: Session, kind: str, as_of: date) -> dict:
    if kind not in ("ar", "ap"):
        raise UnknownKind(kind)
    if kind == "ar":
        # Draft and voided invoices aren't posted receivables; approved and sent invoices post to AR (matching Kira).
        docs = [
            (d, d.issue_date)
            for d in db.scalars(select(Invoice).where(Invoice.issue_date <= as_of, Invoice.status.not_in(("draft", "voided"))))
        ]
    else:
        # Bills still in review or pending approval aren't in the books yet (Kira counts approved bills only).
        docs = [
            (d, d.bill_date)
            for d in db.scalars(select(Bill).where(Bill.bill_date <= as_of, Bill.status.not_in(("review", "pending_approval"))))
        ]
    open_docs = [(d, day) for d, day in docs if d.status != "paid" or (d.paid_date is not None and d.paid_date > as_of)]

    totals = [0] * 5
    parties: dict[int, dict] = {}
    for doc, day in open_docs:
        b = bucket((as_of - doc.due_date).days)
        totals[b] += doc.amount_cents
        p = parties.setdefault(doc.party_id, {"id": doc.party_id, "name": doc.party.name, "color": doc.party.color, "rows": [], "totals": [0] * 5})
        p["totals"][b] += doc.amount_cents
        p["rows"].append({"id": doc.id, "number": doc.number, "date": day, "due_date": doc.due_date, "bucket": b, "amount": doc.amount_cents})

    grand = sum(totals)
    out_parties = []
    for p in sorted(parties.values(), key=lambda p: (p["name"].lower(), p["id"])):
        p["rows"].sort(key=lambda r: (r["date"], r["number"]))
        out_parties.append({
            "id": p["id"],
            "name": p["name"],
            "color": p["color"],
            "rows": [{**r, "date": r["date"].isoformat(), "due_date": r["due_date"].isoformat(), "amount": dollars(r["amount"])} for r in p["rows"]],
            "totals": [dollars(t) for t in p["totals"]],
            "total": dollars(sum(p["totals"])),
        })
    return {
        "kind": kind,
        "as_of": as_of.isoformat(),
        "buckets": [{"name": n, "amount": dollars(t)} for n, t in zip(BUCKETS, totals)],
        "total": dollars(grand),
        # Each bucket's share of the whole, as whole percents (Kira: 0% 14% 21% 29% 36% 100%).
        "shares": [round(t * 100 / grand) if grand else 0 for t in totals],
        "parties": out_parties,
    }
