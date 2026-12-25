"""Documents people have uploaded. A statement among them is reconciled against its account.

Kira works out the account from the file's name and contents. When that isn't clear-cut
it asks, because a statement drafted against the wrong account is worse than a question.
"""
import csv
import json
import re

from sqlalchemy import select, update as sql_update
from sqlalchemy.orm import Session

from . import reconcile, statement_pdf
from .db import utcnow
from .models import Account, Bill, Document, Transaction

MAX_BYTES = 10_000_000
STATEMENT_TYPES = (".csv", ".pdf", ".png", ".jpg", ".jpeg")
ALLOWED_TYPES = (*STATEMENT_TYPES, ".docx", ".xlsx", ".txt")
GENERIC_WORDS = {"bank", "card", "credit", "corporate", "account", "business", "inc", "llc", "the"}
LOOKS_LIKE_A_STATEMENT = re.compile(r"statement|opening balance|beginning balance|closing balance|ending balance", re.I)


STATUS_MATCHED = "matched"
STATUS_NEEDS_ACCOUNT = "needs_account"
STATUS_REFUSED = "refused"
STATUS_STORED = "stored"


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", text.lower()))


def identify_account(db: Session, text: str) -> Account | None:
    """The one account whose every distinctive word appears, if there's exactly one."""
    found = _words(text)
    matches = []
    for account in reconcile.accounts(db):
        distinctive = _words(account.name) - GENERIC_WORDS
        if distinctive and distinctive <= found:
            matches.append(account)
    return matches[0] if len(matches) == 1 else None


def _extension(filename: str) -> str:
    return ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""


def _decode_csv(data: bytes) -> str:
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("latin-1")


def _looks_like_csv_statement(text: str) -> bool:
    try:
        return bool(reconcile._parse_statement(text))
    except (reconcile.ReconciliationRefused, csv.Error):
        return False


def _classify(filename: str, data: bytes) -> tuple[str, bool]:
    """The text to identify the account from, and whether this looks like a statement at all.

    A CSV only has its name to go on, since its rows name other accounts and parties.
    """
    extension = _extension(filename)
    if extension == ".csv":
        return filename, _looks_like_csv_statement(_decode_csv(data))
    if extension in STATEMENT_TYPES:
        pdf = statement_pdf.as_pdf(data)
        contents = statement_pdf.document_text(pdf)
        # With no text to read it might be a scan, so it's worth asking about.
        looks_like = not contents.strip() or bool(LOOKS_LIKE_A_STATEMENT.search(contents)) or bool(
            LOOKS_LIKE_A_STATEMENT.search(filename)
        )
        return f"{filename}\n{statement_pdf.heading_text(pdf)}", looks_like
    return filename, False


def _reconcile(db: Session, doc: Document, data: bytes, account: Account, user_name: str) -> None:
    is_csv = _extension(doc.filename) == ".csv"
    try:
        months = reconcile.add_statement(
            db,
            account.id,
            None,
            doc.filename,
            _decode_csv(data) if is_csv else "",
            user_name,
            None if is_csv else data,
        )
    except reconcile.ReconciliationRefused as exc:
        doc.status, doc.note = STATUS_REFUSED, str(exc)
        doc.account_id = account.id
        return
    doc.kind = "statement"
    doc.account_id = account.id
    doc.months = json.dumps(months)
    doc.status, doc.note = STATUS_MATCHED, ""


def upload(db: Session, filename: str, data: bytes, user_name: str) -> Document:
    filename = filename.strip()[:200] or "document"
    if len(data) > MAX_BYTES:
        raise reconcile.ReconciliationRefused("That file is over 10 MB.")
    if not data:
        raise reconcile.ReconciliationRefused("That file is empty.")
    if _extension(filename) not in ALLOWED_TYPES:
        raise reconcile.ReconciliationRefused("Invalid Document: the Vault takes CSV, PDF, PNG, JPG, DOCX, XLSX and TXT files.")

    doc = Document(filename=filename, content=data, size=len(data), uploaded_by=user_name, uploaded_at=utcnow())
    db.add(doc)
    try:
        text, looks_like = _classify(filename, data)
    except statement_pdf.UnreadablePdf as exc:
        doc.status, doc.note = STATUS_REFUSED, str(exc)
        return doc
    if not looks_like:
        doc.status = STATUS_STORED
        return doc
    doc.kind = "statement"
    account = identify_account(db, text)
    if account is None:
        doc.status = STATUS_NEEDS_ACCOUNT
    else:
        _reconcile(db, doc, data, account, user_name)
    return doc


def attach(db: Session, transaction_id: int, filename: str, data: bytes, user_name: str) -> Document:
    """Attach a document (a receipt, an invoice...) to a transaction. It is kept in the Vault, linked to
    the transaction, and the transaction's history says so."""
    from .models import Transaction

    txn = db.get(Transaction, transaction_id)
    if txn is None:
        raise reconcile.ReconciliationRefused("That transaction no longer exists.")
    filename = filename.strip()[:200] or "document"
    if len(data) > MAX_BYTES:
        raise reconcile.ReconciliationRefused("That file is over 10 MB.")
    if not data:
        raise reconcile.ReconciliationRefused("That file is empty.")
    if _extension(filename) not in ALLOWED_TYPES:
        raise reconcile.ReconciliationRefused("Invalid Document: the Vault takes CSV, PDF, PNG, JPG, DOCX, XLSX and TXT files.")
    doc = Document(filename=filename, content=data, size=len(data), uploaded_by=user_name, uploaded_at=utcnow(),
                   kind="document", status=STATUS_STORED, transaction_id=txn.id)
    db.add(doc)
    events = json.loads(txn.activity or "[]")
    events.append({"kind": "attached", "by": user_name, "at": utcnow().isoformat(), "text": f"Attached {filename}"})
    # Attaching a document doesn't touch the books, so this goes around the locked-month guard, as comments do.
    from sqlalchemy import update as _update
    db.execute(_update(Transaction).where(Transaction.id == txn.id).values(activity=json.dumps(events)))
    db.flush()
    return doc


def assign_account(db: Session, document_id: int, account_id: int, user_name: str) -> Document:
    doc = db.get(Document, document_id)
    if doc is None:
        raise reconcile.ReconciliationRefused("That document no longer exists.")
    account = reconcile._account(db, account_id)
    if _extension(doc.filename) not in STATEMENT_TYPES:
        raise reconcile.ReconciliationRefused("Only CSV, PDF and image files can be reconciled.")
    _reconcile(db, doc, doc.content, account, user_name)
    return doc


def update_document(db: Session, document_id: int, *, filename: str | None = None, note: str | None = None) -> Document:
    doc = db.get(Document, document_id)
    if doc is None:
        raise reconcile.ReconciliationRefused("That document no longer exists.")
    if filename is not None:
        cleaned = filename.strip()[:200]
        if not cleaned:
            raise reconcile.ReconciliationRefused("Document filename cannot be empty.")
        doc.filename = cleaned
    if note is not None:
        doc.note = note.strip()[:500]
    db.flush()
    return doc


def link_document(
    db: Session,
    document_id: int,
    *,
    transaction_id: int | None = None,
    bill_id: int | None = None,
    unlink_transaction: bool = False,
    unlink_bill: bool = False,
    user_name: str = "",
) -> Document:
    doc = db.get(Document, document_id)
    if doc is None:
        raise reconcile.ReconciliationRefused("That document no longer exists.")
    if unlink_transaction:
        doc.transaction_id = None
    elif transaction_id is not None:
        txn = db.get(Transaction, transaction_id)
        if txn is None:
            raise reconcile.ReconciliationRefused("That transaction no longer exists.")
        doc.transaction_id = txn.id
        events = json.loads(txn.activity or "[]")
        events.append({"kind": "attached", "by": user_name or "User", "at": utcnow().isoformat(), "text": f"Linked {doc.filename} from Vault"})
        db.execute(sql_update(Transaction).where(Transaction.id == txn.id).values(activity=json.dumps(events)))
    if unlink_bill:
        for b in db.scalars(select(Bill).where(Bill.document_id == doc.id)).all():
            b.document_id = None
    elif bill_id is not None:
        bill = db.get(Bill, bill_id)
        if bill is None:
            raise reconcile.ReconciliationRefused("That bill no longer exists.")
        for prev in db.scalars(select(Bill).where(Bill.document_id == doc.id, Bill.id != bill.id)).all():
            prev.document_id = None
        bill.document_id = doc.id
    db.flush()
    return doc


def serialize(db: Session, doc: Document) -> dict:
    account = db.get(Account, doc.account_id) if doc.account_id else None
    txn = db.get(Transaction, doc.transaction_id) if doc.transaction_id else None
    bill = db.scalar(select(Bill).where(Bill.document_id == doc.id))
    return {
        "id": doc.id,
        "filename": doc.filename,
        "kind": doc.kind,
        "size": doc.size,
        "status": doc.status,
        "note": doc.note,
        "account": {"id": account.id, "name": account.name} if account else None,
        "months": json.loads(doc.months or "[]"),
        "uploaded_by": doc.uploaded_by,
        "uploaded_at": doc.uploaded_at.isoformat() if doc.uploaded_at else None,
        "transaction_id": doc.transaction_id,
        "transaction_description": f"{txn.date.isoformat()} · {txn.description or txn.raw_description}" if txn else None,
        "bill_id": bill.id if bill else None,
        "bill_number": bill.number if bill else None,
    }


def list_documents(db: Session) -> list[dict]:
    docs = db.scalars(select(Document).order_by(Document.uploaded_at.desc(), Document.id.desc()))
    return [serialize(db, doc) for doc in docs]


def safe_download_name(filename: str) -> str:
    return re.sub(r'[^\w.\- ]', "_", filename)[:200] or "document"
