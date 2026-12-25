"""Upload Bill, as Kira does it (recorded 2026-11-12 with a test invoice):

1. A supplier's invoice is uploaded; the file is kept in the Vault.
2. It is read (see ai/bill_reader) into a bill "In Review": vendor, email, invoice number, dates,
   lines and total, each field marked as read from the document. The vendor is created if it is
   new, and marked NEW. Every line gets the same suggested category. Nothing is in the books yet.
3. The bill is checked and corrected. A NEW vendor's profile has to be completed before the bill
   can be approved ("Complete the vendor profile before approving."). Kira' profile also asks
   for a payment destination; Kira pays nothing itself, so it asks only for the vendor's details.
4. Approving posts it: each line to its category, the total to Accounts Payable, on the invoice
   date. It is then "Awaiting Payment" and counts in AP Aging.
"""
import base64
import json
import re
from collections import Counter
from datetime import datetime, date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import settings, vault
from .db import utcnow
from .ai import bill_reader, categorizer
from .ai.categorizer import get_or_create_party
from .ai.normalize import resolve_party
from .ai.vector import INDEX
from .ledger import delete_entry, dollars, post_entry
from .models import Account, Bill, Document, Party, User
from .periods import is_locked

TYPES = (".pdf", ".png", ".jpg", ".jpeg")
FIELDS = ("vendor", "number", "bill_date", "due_date", "lines", "total")
# Words in category names that say nothing about what was bought.
GENERIC = {"and", "the", "expense", "expenses", "other", "general", "misc", "miscellaneous", "costs", "cost", "fees", "uncategorized"}


class BillRefused(ValueError):
    """Something the person can fix; the message is safe to show."""


def _cents(v: float) -> int:
    return int(round(float(v) * 100))


def _guess_account(db: Session, party: Party, text: str) -> Account:
    """One category for every line, as Kira picks: what this vendor's bills went to before,
    else the expense category most like the lines, else the default bill category."""
    past = Counter(
        b.expense_account_id
        for b in db.scalars(select(Bill).where(Bill.party_id == party.id, Bill.status.not_in(("review", "pending_approval"))))
    )
    if past:
        return db.get(Account, past.most_common(1)[0][0])
    # The expense category whose name the lines use most ("Office supplies (pens…)" → Office Supplies).
    words = set(re.findall(r"[a-z]{3,}", text.lower())) - GENERIC
    best, best_score = None, 0
    for account in db.scalars(select(Account).where(Account.type == "expense", Account.active.is_(True)).order_by(Account.code)):
        name_words = set(re.findall(r"[a-z]{3,}", account.name.lower())) - GENERIC
        if not name_words:
            continue
        hits = sum(1 for w in name_words if w in words or (w.endswith("s") and w[:-1] in words) or w + "s" in words)
        score = hits / len(name_words) + hits * 0.01
        if hits and score > best_score:
            best, best_score = account, score
    if best is not None:
        return best
    # Consult Kira's full 6-layer AGL categorizer (merchant graph + dense vectors + ML classifier)
    try:
        bank = db.scalar(select(Account).where(Account.subtype.in_(("bank", "credit_card")), Account.active.is_(True)))
        src_id = bank.id if bank else 0
        sugg = categorizer.categorize(db, text, -10000, src_id, use_llm=False)
        if sugg.account_id and sugg.confidence >= 0.45:
            acct = db.get(Account, sugg.account_id)
            if acct and acct.type == "expense" and acct.active:
                return acct
    except Exception:
        pass
    try:
        vote = INDEX.vote(text, -1)
    except Exception:
        vote = None
    if vote and vote[1] >= 0.3:
        account = db.get(Account, vote[0])
        if account and account.type == "expense" and account.active:
            return account
    return settings.ledger_account(db, "bill", "expense")


def upload(db: Session, filename: str, data: bytes, user_name: str, today: date) -> Bill:
    filename = (filename or "").strip()[:200] or "bill"
    if not filename.lower().endswith(TYPES):
        raise BillRefused("Upload a PDF, PNG or JPG of the bill.")
    if not data:
        raise BillRefused("That file is empty.")
    if len(data) > vault.MAX_BYTES:
        raise BillRefused("That file is over 10 MB.")
    doc = Document(filename=filename, content=data, size=len(data), kind="bill", status="stored", uploaded_by=user_name)
    db.add(doc)
    db.flush()

    found, how = bill_reader.read(filename, data)
    read = []
    name = found.get("vendor_name") or "Unknown Vendor"
    resolved, _, _ = resolve_party(db, name, sign=-1)
    existing = resolved or db.scalar(select(Party).where(Party.name == name))
    party = existing or get_or_create_party(db, name, "vendor")
    if "vendor_name" in found:
        read.append("vendor")
    email = found.get("vendor_email", "")
    if email and not party.email:
        party.email = email

    lines = found.get("lines") or []
    total = found.get("total")
    if total is not None:
        read.append("total")
    if lines:
        read.append("lines")
    if total is None and lines:
        total = round(sum(l["amount"] for l in lines), 2)
    account = _guess_account(db, party, " ".join([name] + [l["description"] for l in lines]))
    if not lines:
        lines = [{"description": f"{name} - {found.get('number', '')}".strip(" -"), "qty": 1, "price": total or 0, "amount": total or 0}]
    bill_date = found.get("bill_date") or today
    due = found.get("due_date") or bill_date + timedelta(days=30)
    for key, field in (("number", "number"), ("bill_date", "bill_date"), ("due_date", "due_date")):
        if key in found:
            read.append(field)
    bill = Bill(
        number=(found.get("number") or "")[:40],
        party_id=party.id,
        bill_date=bill_date,
        due_date=due,
        amount_cents=_cents(total or 0),
        expense_account_id=account.id,
        status="review",
        memo="",
        source="upload",
        document_id=doc.id,
        lines=json.dumps([{"description": l["description"], "qty": l["qty"], "price": l["price"], "account_id": account.id} for l in lines]),
        read_fields=json.dumps(read),
        vendor_email=email,
        vendor_new=existing is None,
    )
    db.add(bill)
    db.flush()
    doc.note = f"Bill {bill.number or bill.id}, read by {how}"
    return bill


def create(db: Session, changes: dict, by: str, today: date) -> Bill:
    """Kira' Create Bill (/bill/draft): a bill typed in by hand. Nothing is stored until it's saved;
    saving keeps it In Review (Save / Save Draft & Close), approving saves it first.

    changes: the draft's fields (vendor_name, number, reference, bill_date, due_date, memo, lines) plus the
    vendor's profile when it was added as a new vendor (vendor_kind, vendor_email) and the approver picked
    on the bill (approver_set, approver_id)."""
    name = (changes.get("vendor_name") or "").strip()[:160] or "Unknown Vendor"
    existing = db.scalar(select(Party).where(Party.name == name))
    party = existing or get_or_create_party(db, name, "vendor")
    email = (changes.get("vendor_email") or "").strip()[:160]
    if email and not party.email:
        party.email = email
    bill_date = date.fromisoformat(changes["bill_date"]) if changes.get("bill_date") else today
    due = date.fromisoformat(changes["due_date"]) if changes.get("due_date") else bill_date + timedelta(days=30)
    default = settings.ledger_account(db, "bill", "expense")
    bill = Bill(
        number="",
        party_id=party.id,
        bill_date=bill_date,
        due_date=due,
        amount_cents=0,
        expense_account_id=default.id,
        status="review",
        memo="",
        source="manual",
        lines="[]",
        read_fields="[]",
        vendor_email=email or party.email or "",
        vendor_new=False,
    )
    db.add(bill)
    db.flush()
    lines = changes.get("lines") or [{"description": "", "qty": 1, "price": 0, "account_id": default.id}]
    rest = {k: changes[k] for k in ("number", "reference", "memo") if changes.get(k) is not None}
    _apply_changes(db, bill, {**rest, "lines": lines}, allow_new_vendor_flag=True)
    bill.amount_cents = sum(_cents(l["qty"] * l["price"]) for l in json.loads(bill.lines))
    if changes.get("approver_set"):
        person = db.get(User, changes["approver_id"]) if changes.get("approver_id") else None
        if changes.get("approver_id") and person is None:
            raise BillRefused("That teammate wasn't found.")
        bill.approver_set = True
        bill.approver_id = person.id if person else None
    bill.activity = json.dumps([{"kind": "created", "by": by or "Kira", "at": utcnow().isoformat(), "text": "Bill created"}])
    db.flush()
    return bill


def log(bill: Bill, by: str, kind: str, text: str) -> None:
    """Kira' Activity Log on a bill."""
    events = json.loads(bill.activity or "[]") or history(bill)
    events.append({"kind": kind, "by": by or "Kira", "at": utcnow().isoformat(), "text": text})
    bill.activity = json.dumps(events)


def history(bill: Bill) -> list[dict]:
    """The bill's log; bills from before the log existed get "Bill created" (and "Approved the bill" once posted)."""
    events = json.loads(bill.activity or "[]")
    if events:
        return events
    at = datetime.combine(bill.bill_date, datetime.min.time()).isoformat()
    out = [{"kind": "created", "by": "Kira", "at": at, "text": "Bill created"}]
    if bill.status in ("open", "paid", "voided"):
        out.append({"kind": "approved", "by": "Kira", "at": at, "text": "Approved the bill"})
    if bill.status == "paid" and bill.paid_date:
        out.append({"kind": "paid", "by": "Kira", "at": datetime.combine(bill.paid_date, datetime.min.time()).isoformat(),
                    "text": f"Marked as paid on {bill.paid_date.isoformat()}"})
    return out


def _vendor_panel(db: Session, bill: Bill, today: date) -> dict:
    """Kira' Vendor tab: this vendor's bills by month (ten months to this one), this month's total, recent bills."""
    rows = list(db.scalars(select(Bill).where(Bill.party_id == bill.party_id, Bill.status.in_(("open", "paid"))).order_by(Bill.bill_date.desc(), Bill.id.desc())))
    months = []
    y, m = today.year, today.month
    for _ in range(10):
        months.append((y, m))
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    months.reverse()
    series = []
    for (yy, mm) in months:
        total = sum(r.amount_cents for r in rows if r.bill_date.year == yy and r.bill_date.month == mm)
        series.append({"label": date(yy, mm, 1).strftime("%b %Y"), "amount": dollars(total)})
    recent = [{"id": r.id, "number": r.number, "date": r.bill_date.isoformat(), "amount": dollars(r.amount_cents)} for r in rows if r.id != bill.id][:5]
    return {"vendor_month_label": today.strftime("%B %Y"), "vendor_month_total": series[-1]["amount"],
            "vendor_series": series, "vendor_recent": recent}


def _pages(db: Session, bill: Bill) -> int:
    if not bill.document_id:
        return 0
    from .main import document_page_count
    doc = db.get(Document, bill.document_id)
    return document_page_count(doc) if doc else 0


def documents(db: Session, bill: Bill) -> list[dict]:
    """The bill's documents, as Kira' thumbnails list them: its own upload first, then any added with Add document."""
    from .main import document_page_count
    docs = [db.get(Document, bill.document_id)] if bill.document_id else []
    docs += list(db.scalars(select(Document).where(Document.bill_id == bill.id, Document.id != (bill.document_id or 0)).order_by(Document.id)))
    return [{"id": d.id, "name": d.filename, "pages": document_page_count(d)} for d in docs if d is not None]


def approver_of(db: Session, bill: Bill) -> User | None:
    """The bill's approver: the one picked on the bill, else the Settings › Bills approver."""
    if bill.approver_set:
        return db.get(User, bill.approver_id) if bill.approver_id else None
    return db.get(User, settings._read(db, "bill_approver_id", None) or 0)


def set_approver(db: Session, bill_id: int, user_id: int | None, by: str) -> Bill:
    """Kira' Approver picker on a bill: a teammate, or "No approver"."""
    bill = _bill(db, bill_id)
    if bill.status not in ("review", "pending_approval"):
        raise BillRefused("This bill has already been approved.")
    person = None
    if user_id is not None:
        person = db.get(User, user_id)
        if person is None:
            raise BillRefused("That teammate wasn't found.")
    before = approver_of(db, bill)
    bill.approver_set = True
    bill.approver_id = person.id if person else None
    if (before.id if before else None) != (person.id if person else None):
        log(bill, by, "approver", f"Set the approver to {person.name}" if person else "Removed the approver")
    db.flush()
    return bill


def attach_document(db: Session, bill_id: int, filename: str, data: bytes, by: str) -> Document:
    """Kira' "Add document" on a bill: the file is kept in the Vault and shown with the bill's documents."""
    bill = _bill(db, bill_id)
    filename = (filename or "").strip()[:200] or "document"
    if not data:
        raise BillRefused("That file is empty.")
    if len(data) > vault.MAX_BYTES:
        raise BillRefused("That file is over 10 MB.")
    if not filename.lower().endswith(TYPES):
        raise BillRefused("Add a PDF, PNG or JPG.")
    doc = Document(filename=filename, content=data, size=len(data), uploaded_by=by, uploaded_at=utcnow(),
                   kind="document", status=vault.STATUS_STORED, bill_id=bill.id, note=f"Bill {bill.number or bill.id}")
    db.add(doc)
    log(bill, by, "attached", f"Attached {filename}")
    db.flush()
    return doc


def _release_documents(db: Session, bill: Bill) -> None:
    """A deleted bill's added documents stay in the Vault, no longer linked."""
    for d in db.scalars(select(Document).where(Document.bill_id == bill.id)):
        d.bill_id = None


def _journal(db: Session, bill: Bill) -> list[dict]:
    from .models import JournalLine
    if not bill.journal_entry_id:
        return []
    out = []
    for ln in db.scalars(select(JournalLine).where(JournalLine.entry_id == bill.journal_entry_id).order_by(JournalLine.id)):
        acct = db.get(Account, ln.account_id)
        out.append({"account_id": ln.account_id, "account_name": acct.name if acct else "", "debit": dollars(ln.debit_cents), "credit": dollars(ln.credit_cents)})
    return out


def void(db: Session, bill_id: int, void_date: date | None, memo: str, by: str, today: date) -> Bill:
    """Kira' Void Bill…: an approved, unpaid bill leaves the books; it stays on file as voided."""
    bill = _bill(db, bill_id)
    if bill.status == "voided":
        raise BillRefused("This bill is already void.")
    if bill.status != "open":
        raise BillRefused("Only an approved bill that hasn't been paid can be voided.")
    when = void_date or today
    if when < bill.bill_date:
        raise BillRefused("The void date can't be before the bill date.")
    if is_locked(db, bill.bill_date):
        raise BillRefused(f"{bill.bill_date:%B %Y} is locked. Reopen it from the Checklist to void this bill.")
    je_id = bill.journal_entry_id
    bill.journal_entry_id = None
    db.flush()
    delete_entry(db, je_id)
    bill.status = "voided"
    bill.void_date = when
    bill.void_reason = (memo or "").strip()[:300]
    log(bill, by, "voided", "Voided the bill" + (f" ({bill.void_reason})" if bill.void_reason else ""))
    db.flush()
    return bill


def comment(db: Session, bill_id: int, text: str, by: str, assignee_id: int | None = None) -> tuple[Bill, User | None]:
    """A comment on the bill; "Assign to someone…" names a teammate, who is told about it."""
    bill = _bill(db, bill_id)
    text = (text or "").strip()
    if not text:
        raise BillRefused("Write a comment first.")
    person = None
    if assignee_id is not None:
        person = db.get(User, assignee_id)
        if person is None:
            raise BillRefused("That teammate wasn't found.")
    if not json.loads(bill.activity or "[]"):
        bill.activity = json.dumps(history(bill))
    events = json.loads(bill.activity or "[]")
    event = {"kind": "comment", "by": by or "Kira", "at": utcnow().isoformat(), "text": text[:2000]}
    if person:
        event["assignee"] = person.name
    events.append(event)
    bill.activity = json.dumps(events)
    db.flush()
    return bill, person


def _bill(db: Session, bill_id: int) -> Bill:
    bill = db.get(Bill, bill_id)
    if bill is None:
        raise BillRefused("That bill no longer exists.")
    return bill


def _effective_lines(db: Session, bill: Bill) -> list[dict]:
    lines = json.loads(bill.lines or "[]")
    if not lines and bill.expense_account_id:
        vendor = bill.party.name if bill.party else ""
        desc = bill.memo.strip() or f"{vendor} - {bill.number}".strip(" -") or "Bill expense"
        lines = [{"description": desc, "qty": 1.0, "price": dollars(bill.amount_cents), "account_id": bill.expense_account_id}]
    return lines


def detail(db: Session, bill: Bill, today: date) -> dict:
    lines = _effective_lines(db, bill)
    accounts = {a.id: a for a in db.scalars(select(Account).where(Account.id.in_({l.get("account_id") for l in lines} | {-1})))}
    items = sum(_cents(l["qty"] * l["price"]) for l in lines)
    overdue = (today - bill.due_date).days if bill.status not in ("paid", "voided") else 0
    return {
        "id": bill.id,
        "status": bill.status,
        "source": bill.source,
        "number": bill.number,
        "reference": bill.reference,
        "vendor": bill.party.name if bill.party else "",
        "party_id": bill.party_id,
        "vendor_email": bill.vendor_email or (bill.party.email if bill.party else ""),
        "vendor_new": bill.vendor_new,
        "bill_date": bill.bill_date.isoformat(),
        "due_date": bill.due_date.isoformat(),
        "days_overdue": max(overdue, 0),
        "memo": bill.memo,
        "amount": dollars(bill.amount_cents),
        "items_amount": dollars(items),
        "lines": [
            {"description": l["description"], "qty": l["qty"], "price": l["price"], "account_id": l.get("account_id"), "account_name": accounts[l["account_id"]].name if l.get("account_id") in accounts else ""}
            for l in lines
        ],
        "read_fields": json.loads(bill.read_fields or "[]"),
        "document_id": bill.document_id,
        "document_name": db.get(Document, bill.document_id).filename if bill.document_id else "",
        "document_pages": _pages(db, bill),
        "documents": documents(db, bill),
        "approver": ({"id": who.id, "name": who.name, "email": who.email} if (who := approver_of(db, bill)) else None),
        "paid_date": bill.paid_date.isoformat() if bill.paid_date else None,
        "void_date": bill.void_date.isoformat() if bill.void_date else None,
        "void_reason": bill.void_reason or "",
        "activity": history(bill),
        "journal_lines": _journal(db, bill),
        **_vendor_panel(db, bill, today),
    }


def _apply_changes(db: Session, bill: Bill, changes: dict, *, allow_new_vendor_flag: bool = True) -> None:
    read = set(json.loads(bill.read_fields or "[]"))
    if changes.get("number") is not None:
        bill.number = changes["number"].strip()[:40]
        read.discard("number")
    if changes.get("reference") is not None:
        bill.reference = changes["reference"].strip()[:120]
    if changes.get("memo") is not None:
        bill.memo = changes["memo"][:2000]
    for key in ("bill_date", "due_date"):
        if changes.get(key):
            setattr(bill, key, date.fromisoformat(changes[key]))
            read.discard(key)
    if bill.due_date < bill.bill_date:
        raise BillRefused("The due date can't be before the invoice date.")
    if changes.get("amount") is not None:
        cents = _cents(changes["amount"])
        if cents <= 0 and not allow_new_vendor_flag:
            raise BillRefused("The bill amount has to be more than zero.")
        bill.amount_cents = cents
        read.discard("total")
    if changes.get("lines") is not None:
        lines = []
        for l in changes["lines"]:
            account = db.get(Account, l.get("account_id") or bill.expense_account_id)
            if account is None or not account.active:
                raise BillRefused("Pick a category for every line.")
            lines.append({"description": (l.get("description") or "").strip()[:200], "qty": float(l.get("qty") or 0), "price": float(l.get("price") or 0), "account_id": account.id})
        if not lines:
            raise BillRefused("A bill needs at least one line.")
        bill.lines = json.dumps(lines)
        bill.expense_account_id = lines[0]["account_id"]
        read.discard("lines")
    elif changes.get("amount") is not None and bill.lines not in ("", "[]"):
        # If editing total amount on an open single-line bill without resending lines, keep single line synced.
        lines = json.loads(bill.lines or "[]")
        if len(lines) == 1:
            lines[0]["qty"] = 1.0
            lines[0]["price"] = dollars(bill.amount_cents)
            bill.lines = json.dumps(lines)
    if changes.get("vendor_name"):
        name = changes["vendor_name"].strip()[:160]
        existing = db.scalar(select(Party).where(Party.name == name))
        party = existing or get_or_create_party(db, name, "vendor")
        bill.party_id = party.id
        if allow_new_vendor_flag:
            bill.vendor_new = existing is None
        read.discard("vendor")
    bill.read_fields = json.dumps(sorted(read))


def update(db: Session, bill_id: int, changes: dict) -> Bill:
    """Corrections while the bill is in review. A corrected field is no longer marked as read."""
    bill = _bill(db, bill_id)
    if bill.status != "review":
        raise BillRefused("Only a bill in review can be changed here.")
    _apply_changes(db, bill, changes, allow_new_vendor_flag=True)
    db.flush()
    return bill


def complete_vendor(db: Session, bill_id: int, name: str, kind: str, email: str) -> Bill:
    """The vendor profile Kira asks for before approving: name, business or individual, email."""
    bill = _bill(db, bill_id)
    name = (name or "").strip()[:160]
    if not name:
        raise BillRefused("Give the vendor a business name.")
    if kind not in ("business", "individual"):
        raise BillRefused("Choose Business or Individual.")
    party = bill.party
    clash = db.scalar(select(Party).where(Party.name == name, Party.id != party.id))
    if clash:
        bill.party_id = clash.id
        party = clash
    else:
        party.name = name
    if email:
        party.email = email.strip()[:160]
        bill.vendor_email = party.email
    party.kind = "vendor"
    bill.vendor_new = False
    db.flush()
    return bill


def _preflight_approval(bill: Bill) -> list[tuple[int, int]]:
    if bill.vendor_new:
        raise BillRefused("Complete the vendor profile before approving.")
    lines = json.loads(bill.lines or "[]")
    items = [(l["account_id"], _cents(l["qty"] * l["price"])) for l in lines]
    if bill.amount_cents <= 0:
        raise BillRefused("The bill amount has to be more than zero.")
    if sum(c for _, c in items) != bill.amount_cents:
        raise BillRefused(
            f"The items add up to RM {sum(c for _, c in items) / 100:,.2f}, not the bill amount of RM {bill.amount_cents / 100:,.2f}."
        )
    return items


def submit_for_approval(db: Session, bill_id: int) -> Bill:
    bill = _bill(db, bill_id)
    if bill.status == "pending_approval":
        return bill
    if bill.status != "review":
        raise BillRefused("Only a bill in review can be sent for approval.")
    _preflight_approval(bill)
    bill.status = "pending_approval"
    db.flush()
    return bill


def return_to_review(db: Session, bill_id: int) -> Bill:
    bill = _bill(db, bill_id)
    if bill.status != "pending_approval":
        raise BillRefused("Only a bill pending approval can be returned to review.")
    bill.status = "review"
    db.flush()
    return bill


def _post_bill_entry(db: Session, bill: Bill, items: list[tuple[int, int]]) -> None:
    ap = settings.ledger_account(db, "bill", "payable")
    by_account: dict[int, int] = {}
    for account_id, cents in items:
        by_account[account_id] = by_account.get(account_id, 0) + cents
    entry = post_entry(
        db,
        bill.bill_date,
        f"Bill {bill.number} — {bill.party.name}",
        "bill",
        [(a, c, 0, bill.party_id) for a, c in by_account.items() if c > 0]
        + [(a, 0, -c, bill.party_id) for a, c in by_account.items() if c < 0]
        + [(ap.id, 0, bill.amount_cents, bill.party_id)],
        bill.id,
    )
    bill.journal_entry_id = entry.id


def approve(db: Session, bill_id: int, by: str = "Kira") -> Bill:
    bill = _bill(db, bill_id)
    if bill.status not in ("review", "pending_approval"):
        raise BillRefused("This bill has already been approved.")
    items = _preflight_approval(bill)
    _post_bill_entry(db, bill, items)
    bill.status = "open"
    if not json.loads(bill.activity or "[]"):
        bill.activity = json.dumps(history(bill))
    log(bill, by, "approved", "Approved the bill")
    db.flush()
    return bill


def update_bill(db: Session, bill_id: int, changes: dict) -> Bill:
    """Update either a draft (review) bill or a posted open bill, keeping its accrual journal entry in sync."""
    bill = _bill(db, bill_id)
    if bill.status == "paid":
        raise BillRefused("Paid bills cannot be edited.")
    if bill.status == "pending_approval":
        raise BillRefused("Return the bill to review before editing it.")
    if bill.status == "review":
        return update(db, bill_id, changes)
    old_date = bill.bill_date
    if is_locked(db, old_date):
        raise BillRefused(f"{old_date:%B %Y} is locked. Reopen it from the Checklist to change this bill.")
    _apply_changes(db, bill, changes, allow_new_vendor_flag=False)
    if is_locked(db, bill.bill_date):
        raise BillRefused(f"{bill.bill_date:%B %Y} is locked. Reopen it from the Checklist to move this bill there.")
    raw_lines = json.loads(bill.lines or "[]")
    if raw_lines:
        items = _preflight_approval(bill)
    else:
        if bill.amount_cents <= 0:
            raise BillRefused("The bill amount has to be more than zero.")
        items = [(bill.expense_account_id, bill.amount_cents)]
    delete_entry(db, bill.journal_entry_id)
    bill.journal_entry_id = None
    _post_bill_entry(db, bill, items)
    db.flush()
    return bill


def delete_draft(db: Session, bill_id: int) -> None:
    bill = _bill(db, bill_id)
    if bill.status not in ("review", "pending_approval"):
        raise BillRefused("Only a bill still in review can be deleted.")
    _release_documents(db, bill)
    db.delete(bill)


def delete_bill(db: Session, bill_id: int) -> None:
    """Delete an unpaid bill (draft or open), removing its accrual journal entry while keeping its Vault document."""
    bill = _bill(db, bill_id)
    if bill.status == "paid":
        raise BillRefused("Paid bills cannot be deleted.")
    if bill.status == "open":
        if is_locked(db, bill.bill_date):
            raise BillRefused(f"{bill.bill_date:%B %Y} is locked. Reopen it from the Checklist to remove this bill.")
        je_id = bill.journal_entry_id
        bill.journal_entry_id = None
        db.flush()
        delete_entry(db, je_id)
    _release_documents(db, bill)
    db.delete(bill)
    db.flush()


def decode(file_base64: str) -> bytes:
    try:
        return base64.b64decode(file_base64, validate=True)
    except ValueError:
        raise BillRefused("That file couldn't be read.") from None
