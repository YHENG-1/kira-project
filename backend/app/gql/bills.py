"""Upload Bill over GraphQL: upload a supplier's invoice, review what was read, complete a new
vendor's profile, approve. See bill_upload.py for the flow, as recorded from Kira."""
import strawberry
from graphql import GraphQLError
from strawberry.types import Info

from .. import bill_upload, live
from ..models import Bill
from .common import db_of, request_of, rest


@strawberry.type
class BillLine:
    description: str
    qty: float
    price: float
    account_id: int | None
    account_name: str


@strawberry.type
class BillActivity:
    kind: str
    by: str
    at: str
    text: str
    assignee: str = ""


@strawberry.type
class BillDocument:
    id: int
    name: str
    pages: int


@strawberry.type
class BillApprover:
    id: int
    name: str
    email: str


@strawberry.type
class BillVendorPoint:
    label: str
    amount: float


@strawberry.type
class BillRecent:
    id: int
    number: str
    date: str
    amount: float


@strawberry.type
class BillJournalLine:
    account_id: int
    account_name: str
    debit: float
    credit: float


@strawberry.type(description="A bill as its review page shows it.")
class BillDetail:
    id: int
    status: str = strawberry.field(description="review (In Review, not yet in the books), pending_approval (awaiting approver sign-off), open (awaiting payment) or paid.")
    source: str
    number: str
    reference: str
    vendor: str
    party_id: int
    vendor_email: str
    vendor_new: bool = strawberry.field(description="Created from this upload; its profile must be completed before approving.")
    bill_date: str
    due_date: str
    days_overdue: int
    memo: str
    amount: float
    items_amount: float
    lines: list[BillLine]
    read_fields: list[str] = strawberry.field(description="Fields filled in by reading the document: vendor, number, bill_date, due_date, lines, total.")
    document_id: int | None
    document_name: str
    document_pages: int = 0
    documents: list[BillDocument] = strawberry.field(default_factory=list, description="The bill's own document first, then any added with Add document.")
    approver: BillApprover | None = strawberry.field(default=None, description="Picked on the bill, else the Settings › Bills approver; null is No approver.")
    paid_date: str | None = None
    void_date: str | None = None
    void_reason: str = ""
    activity: list[BillActivity] = strawberry.field(default_factory=list)
    journal_lines: list[BillJournalLine] = strawberry.field(default_factory=list)
    vendor_month_label: str = ""
    vendor_month_total: float = 0.0
    vendor_series: list[BillVendorPoint] = strawberry.field(default_factory=list)
    vendor_recent: list[BillRecent] = strawberry.field(default_factory=list)


@strawberry.input
class BillLineInput:
    description: str
    qty: float
    price: float
    account_id: int | None = None


@strawberry.input
class BillDraftInput:
    vendor_name: str | None = None
    number: str | None = None
    reference: str | None = None
    bill_date: str | None = None
    due_date: str | None = None
    memo: str | None = None
    amount: float | None = None
    lines: list[BillLineInput] | None = None


@strawberry.input(description="Create Bill: a bill typed in by hand (Kira' /bill/draft).")
class BillCreateInput:
    vendor_name: str | None = None
    vendor_kind: str | None = strawberry.field(default=None, description="business or individual, when added as a new vendor.")
    vendor_email: str | None = None
    number: str | None = None
    reference: str | None = None
    bill_date: str | None = None
    due_date: str | None = None
    memo: str | None = None
    lines: list[BillLineInput] | None = None
    approver_set: bool = strawberry.field(default=False, description="An approver was picked on the bill (approver_id null = No approver).")
    approver_id: int | None = None


def _refused(error: Exception) -> GraphQLError:
    return GraphQLError(str(error), extensions={"status": 400})


def _detail(info: Info, bill: Bill) -> BillDetail:
    db = db_of(info)
    db.flush()
    db.refresh(bill)
    d = bill_upload.detail(db, bill, rest()._today(db))
    return BillDetail(**{
        **d,
        "lines": [BillLine(**l) for l in d["lines"]],
        "activity": [BillActivity(kind=a.get("kind", ""), by=a.get("by", ""), at=a.get("at", ""), text=a.get("text", ""), assignee=a.get("assignee", "")) for a in d["activity"]],
        "documents": [BillDocument(**x) for x in d["documents"]],
        "approver": BillApprover(**d["approver"]) if d["approver"] else None,
        "journal_lines": [BillJournalLine(**j) for j in d["journal_lines"]],
        "vendor_series": [BillVendorPoint(**p) for p in d["vendor_series"]],
        "vendor_recent": [BillRecent(**r) for r in d["vendor_recent"]],
    })


@strawberry.type
class BillsQuery:
    @strawberry.field(description="One bill, with its lines and what was read from its document.")
    def bill(self, info: Info, id: int) -> BillDetail:
        bill = db_of(info).get(Bill, id)
        if bill is None:
            raise GraphQLError("That bill no longer exists.", extensions={"status": 404})
        return _detail(info, bill)


@strawberry.type
class BillsMutation:
    @strawberry.mutation(description="Upload a supplier's invoice (PDF, PNG or JPG, base64). It is read into a bill In Review.")
    def upload_bill(self, info: Info, filename: str, file_base64: str) -> BillDetail:
        db = db_of(info)
        try:
            bill = bill_upload.upload(db, filename, bill_upload.decode(file_base64), request_of(info).state.user.name, rest()._today(db))
        except bill_upload.BillRefused as e:
            raise _refused(e) from None
        db.commit()
        return _detail(info, bill)

    @strawberry.mutation(description="Create Bill: save a bill typed in by hand. It is kept In Review until approved.")
    def create_bill_draft(self, info: Info, input: BillCreateInput) -> BillDetail:
        db = db_of(info)
        changes = strawberry.asdict(input)
        try:
            bill = bill_upload.create(db, changes, request_of(info).state.user.name, rest()._today(db))
        except (bill_upload.BillRefused, ValueError) as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return _detail(info, bill)

    @strawberry.mutation(description="Correct a bill still in review.")
    def update_bill_draft(self, info: Info, id: int, input: BillDraftInput) -> BillDetail:
        db = db_of(info)
        changes = {k: v for k, v in strawberry.asdict(input).items() if v is not None}
        try:
            bill = bill_upload.update(db, id, changes)
        except (bill_upload.BillRefused, ValueError) as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return _detail(info, bill)

    @strawberry.mutation(description="Complete a new vendor's profile, which approving needs.")
    def complete_bill_vendor(self, info: Info, id: int, name: str, kind: str, email: str = "") -> BillDetail:
        db = db_of(info)
        try:
            bill = bill_upload.complete_vendor(db, id, name, kind, email)
        except bill_upload.BillRefused as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return _detail(info, bill)

    @strawberry.mutation(description="Send a bill in review for approval before posting it to the books.")
    def submit_bill_for_approval(self, info: Info, id: int) -> BillDetail:
        db = db_of(info)
        try:
            bill = bill_upload.submit_for_approval(db, id)
        except bill_upload.BillRefused as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        me, who = request_of(info).state.user, bill_upload.approver_of(db, bill)
        if who is not None and who.id != me.id:
            live.notify(who.id, event_type="BillApprovalRequested", name=me.name, message=f"Bill {bill.number or bill.id} needs your approval.", target=f"/bill/{bill.id}", display_key="ClockFastForward")
        return _detail(info, bill)

    @strawberry.mutation(description="Return a bill pending approval back to In Review for editing.")
    def return_bill_to_review(self, info: Info, id: int) -> BillDetail:
        db = db_of(info)
        try:
            bill = bill_upload.return_to_review(db, id)
        except bill_upload.BillRefused as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return _detail(info, bill)

    @strawberry.mutation(description="Approve a bill in review or pending approval: it is posted and awaits payment.")
    def approve_bill(self, info: Info, id: int) -> BillDetail:
        db = db_of(info)
        try:
            bill = bill_upload.approve(db, id, request_of(info).state.user.name)
        except bill_upload.BillRefused as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return _detail(info, bill)

    @strawberry.mutation(description="Update a bill still in review or an open posted bill.")
    def update_bill(self, info: Info, id: int, input: BillDraftInput) -> BillDetail:
        db = db_of(info)
        changes = {k: v for k, v in strawberry.asdict(input).items() if v is not None}
        try:
            bill = bill_upload.update_bill(db, id, changes)
        except (bill_upload.BillRefused, ValueError) as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return _detail(info, bill)

    @strawberry.mutation(description="Kira' Void Bill…: an approved, unpaid bill leaves the books and stays on file as voided.")
    def void_bill(self, info: Info, id: int, void_date: str | None = None, memo: str = "") -> BillDetail:
        import datetime as _dt
        db = db_of(info)
        try:
            when = _dt.date.fromisoformat(void_date) if void_date else None
            bill = bill_upload.void(db, id, when, memo, request_of(info).state.user.name, rest()._today(db))
        except (bill_upload.BillRefused, ValueError) as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return _detail(info, bill)

    @strawberry.mutation(description="Add a comment to a bill; with assignee_id (Assign to someone…) that teammate is told.")
    def comment_on_bill(self, info: Info, id: int, text: str, assignee_id: int | None = None) -> BillDetail:
        db = db_of(info)
        author = request_of(info).state.user
        try:
            bill, person = bill_upload.comment(db, id, text, author.name, assignee_id)
        except bill_upload.BillRefused as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        if person is not None and person.id != author.id:
            live.notify(person.id, event_type="CommentAssigned", name=author.name, message=text.strip(), target=f"/bill/{bill.id}", display_key="MessageSquare")
        return _detail(info, bill)

    @strawberry.mutation(description="Kira' Approver picker on a bill: a teammate's id, or null for No approver.")
    def set_bill_approver(self, info: Info, id: int, user_id: int | None = None) -> BillDetail:
        db = db_of(info)
        try:
            bill = bill_upload.set_approver(db, id, user_id, request_of(info).state.user.name)
        except bill_upload.BillRefused as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return _detail(info, bill)

    @strawberry.mutation(description="Kira' Add document on a bill (PDF, PNG or JPG, base64); kept in the Vault with the bill.")
    def add_bill_document(self, info: Info, id: int, filename: str, file_base64: str) -> BillDetail:
        db = db_of(info)
        try:
            bill_upload.attach_document(db, id, filename, bill_upload.decode(file_base64), request_of(info).state.user.name)
        except bill_upload.BillRefused as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return _detail(info, db.get(Bill, id))

    @strawberry.mutation(description="Delete a bill still in review (its document stays in the Vault).")
    def delete_bill_draft(self, info: Info, id: int) -> bool:
        db = db_of(info)
        try:
            bill_upload.delete_draft(db, id)
        except bill_upload.BillRefused as e:
            raise _refused(e) from None
        db.commit()
        return True

    @strawberry.mutation(description="Delete an unpaid bill (draft or open) and its accrual entry (its document stays in the Vault).")
    def delete_bill(self, info: Info, id: int) -> bool:
        db = db_of(info)
        try:
            bill_upload.delete_bill(db, id)
        except bill_upload.BillRefused as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return True
