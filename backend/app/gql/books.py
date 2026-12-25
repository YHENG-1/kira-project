"""The books: transactions, the ledger, journal entries, parties, statements, invoices and bills,
departments and locations, locked periods and rules.

Each resolver hands over to the function that used to sit behind the matching REST route, so
the bookkeeping rules live in one place.
"""
import datetime as dt

import strawberry
from fastapi import HTTPException
from strawberry.types import Info

from .. import auth, live
from . import types as t
from .categories import Comment
from .common import build, build_list, db_of, given, request_of, rest


def _between(name: str, value: int, low: int, high: int) -> int:
    if not low <= value <= high:
        raise HTTPException(422, f"{name} must be between {low} and {high}.")
    return value


@strawberry.type
class TeamMember:
    id: int
    name: str
    email: str = ""


# ---------------------------------------------------------------- inputs
@strawberry.input
class DimensionInput:
    kind: str = strawberry.field(description="department or location")
    name: str
    parent_id: int | None = None
    description: str | None = None


@strawberry.input(description="Only the fields sent are changed; parent_id: null moves it to the top level.")
class DimensionUpdateInput:
    name: str | None = strawberry.UNSET
    parent_id: int | None = strawberry.UNSET
    active: bool | None = strawberry.field(default=strawberry.UNSET, description="false deactivates it (Kira' Deactivate), true reactivates it.")
    description: str | None = strawberry.UNSET


@strawberry.input(description="Only the fields sent are changed. department_id or location_id: null removes the tag.")
class TransactionUpdateInput:
    category_account_id: int | None = strawberry.UNSET
    description: str | None = strawberry.UNSET
    memo: str | None = strawberry.UNSET
    confirm: bool | None = strawberry.field(default=strawberry.UNSET, description="Mark it verified (the default) or leave its status alone.")
    party_id: int | None = strawberry.UNSET
    party_name: str | None = strawberry.UNSET
    reference: str | None = strawberry.UNSET
    date: dt.date | None = strawberry.UNSET
    amount: float | None = strawberry.UNSET
    source_account_id: int | None = strawberry.UNSET
    raw_description: str | None = strawberry.UNSET
    department_id: int | None = strawberry.UNSET
    location_id: int | None = strawberry.UNSET
    allow_same_account: bool | None = strawberry.field(
        default=strawberry.UNSET, description="File it to the account it came from, knowing that puts the account on both sides."
    )


@strawberry.input(description="A party's identity. Only the fields sent are changed.")
class PartyProfileInput:
    name: str | None = strawberry.UNSET
    party_type: str | None = strawberry.field(default=strawberry.UNSET, description="business or individual")
    email: str | None = strawberry.UNSET
    legal_name: str | None = strawberry.UNSET
    description: str | None = strawberry.UNSET
    website: str | None = strawberry.UNSET
    account_number: str | None = strawberry.UNSET


def _party_profile(p) -> t.PartyProfile:
    return t.PartyProfile(
        id=p.id,
        name=p.name or "",
        kind=p.kind or "",
        color=p.color or "",
        email=p.email or "",
        party_type=p.party_type or "business",
        legal_name=p.legal_name or "",
        description=p.description or "",
        website=p.website or "",
        account_number=p.account_number or "",
    )


@strawberry.input(description="One change in a bulk update: a bank transaction by `id`, or one line of an entry made by hand by `line_id`. Only the fields sent are changed.")
class TransactionBulkUpdateInput(TransactionUpdateInput):
    id: int | None = strawberry.UNSET
    line_id: int | None = strawberry.field(
        default=strawberry.UNSET, description="A line of an entry made by hand; it takes category_account_id, party_name, department_id and location_id."
    )


@strawberry.input(description="One split line for splitting a transaction across multiple categories or tags.")
class TransactionSplitLineInput:
    category_account_id: int
    amount: float | None = None
    amount_cents: int | None = None
    description: str = ""
    party_id: int | None = None
    party_name: str | None = None
    department_id: int | None = None
    location_id: int | None = None


@strawberry.input
class TransactionInput:
    raw_description: str
    amount: float = strawberry.field(description="Positive is money in, negative is money out.")
    date: dt.date | None = None
    source_account_code: str = "1000"
    memo: str = ""
    category_account_id: int | None = None
    party_id: int | None = None
    party_name: str | None = None
    department_id: int | None = None
    location_id: int | None = None
    reference: str = ""
    allow_same_account: bool = False


@strawberry.input
class InvoiceLineInput:
    item: str = ""
    product_id: int | None = None
    description: str = ""
    qty: float = 1.0
    unit_price: float = 0.0
    account_id: int | None = None
    discount_type: str = ""
    discount_value: float = 0.0
    discount_label: str = ""


@strawberry.input
class InvoiceInput:
    customer_name: str
    amount: float | None = None
    issue_date: dt.date | None = None
    due_date: dt.date | None = None
    due_days: int = 30
    memo: str = "Monthly platform subscription"
    reference: str = ""
    number: str | None = None
    status: str = "sent"
    lines: list[InvoiceLineInput] | None = None
    discount: float = 0.0
    discount_label: str = ""
    revenue_account_code: str | None = None


@strawberry.input(description="Only the fields sent are changed.")
class InvoiceUpdateInput:
    customer_name: str | None = strawberry.UNSET
    number: str | None = strawberry.UNSET
    amount: float | None = strawberry.UNSET
    issue_date: dt.date | None = strawberry.UNSET
    due_date: dt.date | None = strawberry.UNSET
    memo: str | None = strawberry.UNSET
    reference: str | None = strawberry.UNSET
    revenue_account_code: str | None = strawberry.UNSET
    lines: list[InvoiceLineInput] | None = strawberry.UNSET
    discount: float | None = strawberry.UNSET
    discount_label: str | None = strawberry.UNSET


@strawberry.input
class RuleInput:
    pattern: str
    account_id: int
    party_id: int | None = None
    party_name: str | None = None


@strawberry.input(description="Only the fields sent are changed.")
class RuleUpdateInput:
    pattern: str | None = strawberry.UNSET
    account_id: int | None = strawberry.UNSET
    party_id: int | None = strawberry.UNSET
    party_name: str | None = strawberry.UNSET


@strawberry.input
class BillInput:
    vendor_name: str
    number: str
    amount: float
    expense_account_code: str | None = None
    due_days: int = 30
    bill_date: dt.date | None = None
    memo: str = ""


@strawberry.input
class JournalLineInput:
    account_id: int
    debit: float = 0
    credit: float = 0
    description: str = ""
    party_name: str | None = None
    department_id: int | None = None
    location_id: int | None = None


@strawberry.input(description="A hand-made entry. Its lines must balance: total debits equal total credits.")
class JournalEntryInput:
    lines: list[JournalLineInput]
    date: dt.date | None = None
    memo: str = ""
    reference: str = ""
    kind: str = strawberry.field(default="journal", description="journal, pay_in, pay_out or transfer")


@strawberry.input(description="Only the fields sent are changed.")
class JournalLineUpdateInput:
    account_id: int | None = strawberry.UNSET
    party_name: str | None = strawberry.UNSET
    department_id: int | None = strawberry.UNSET
    location_id: int | None = strawberry.UNSET


# ---------------------------------------------------------------- queries
@strawberry.type
class BooksQuery:
    @strawberry.field(description="The company, today's date in the books, and how many transactions await review.")
    def meta(self, info: Info) -> t.Meta:
        return build(t.Meta, rest().get_meta(db=db_of(info)))

    @strawberry.field
    def dashboard(self, info: Info) -> t.Dashboard:
        return build(t.Dashboard, rest().get_dashboard(db=db_of(info)))

    @strawberry.field(description="Each month, and whether it is locked.")
    def periods(self, info: Info) -> list[t.Period]:
        return build_list(t.Period, rest().get_periods(db=db_of(info)))

    @strawberry.field(description="Everyone on the team, for choosing who to ask about a transaction.")
    def team(self, info: Info) -> list[TeamMember]:
        return build_list(TeamMember, auth.list_team(db=db_of(info)))

    @strawberry.field(description="Opening balance, activity and ending balance of every account over a date range.")
    def ledger_summary(self, info: Info, start: dt.date, end: dt.date) -> list[t.LedgerSummaryRow]:
        return build_list(t.LedgerSummaryRow, rest().ledger_summary(start=start, end=end, db=db_of(info)))

    @strawberry.field(description="Bank and card transactions, newest first.")
    def transactions(
        self,
        info: Info,
        status: str | None = None,
        account_id: int | None = None,
        source_account_id: int | None = None,
        party_id: int | None = None,
        q: str | None = None,
        start: dt.date | None = None,
        end: dt.date | None = None,
        limit: int = 150,
        offset: int = 0,
    ) -> t.TransactionPage:
        if limit > 500:
            raise HTTPException(422, "limit can be at most 500.")
        data = rest().list_transactions(
            status=status, account_id=account_id, source_account_id=source_account_id, party_id=party_id,
            q=q, start=start, end=end, limit=limit, offset=offset, db=db_of(info),
        )
        return build(t.TransactionPage, data)

    @strawberry.field(description="One transaction with its journal entry, history, comments and similar transactions.")
    def transaction(self, info: Info, id: int) -> t.Transaction:
        return build(t.Transaction, rest().get_transaction_detail(id, db=db_of(info)))

    @strawberry.field(description="Profit & Loss by month, or by department or location when `by` is given (what's tagged to each directly); `ids` is a comma-separated list of the ones to show, with an Other column for the rest unless hide_other.")
    def profit_and_loss(
        self,
        info: Info,
        months: int = 12,
        end: dt.date | None = None,
        by: str | None = None,
        ids: str | None = None,
        hide_unassigned: bool = False,
        basis: str = "accrual",
        hide_other: bool = False,
    ) -> t.ProfitAndLoss:
        data = rest().get_pnl(months=_between("months", months, 1, 120), end=end, by=by, ids=ids, hide_unassigned=hide_unassigned, basis=basis,
                              hide_other=hide_other, db=db_of(info))
        return build(t.ProfitAndLoss, data)

    @strawberry.field
    def balance_sheet(self, info: Info, months: int = 6, as_of: dt.date | None = None, basis: str = "accrual") -> t.BalanceSheet:
        return build(t.BalanceSheet, rest().get_balance_sheet(months=_between("months", months, 1, 18), as_of=as_of, basis=basis, db=db_of(info)))

    @strawberry.field
    def cash_flow(self, info: Info, months: int = 12, end: dt.date | None = None) -> t.CashFlow:
        return build(t.CashFlow, rest().get_cash_flow(months=_between("months", months, 1, 120), end=end, db=db_of(info)))

    @strawberry.field(description="Vendors and customers, with how much has gone through each.")
    def parties(self, info: Info, kind: str | None = None) -> list[t.Party]:
        return build_list(t.Party, rest().list_parties(kind=kind, db=db_of(info)))

    @strawberry.field(description="Monthly spend per vendor, or revenue per customer.")
    def party_activity(self, info: Info, kind: str, months: int = 12, end: dt.date | None = None, category_id: int | None = None) -> t.PartyActivity:
        if kind not in ("vendor", "customer", "supplier"):
            raise HTTPException(422, "kind must be vendor, customer or supplier.")
        data = rest().get_party_activity(kind=kind, months=_between("months", months, 1, 120), end=end, category_id=category_id, db=db_of(info))
        return build(t.PartyActivity, data)

    @strawberry.field
    def party(self, info: Info, id: int) -> t.PartyDetail:
        return build(t.PartyDetail, rest().get_party_detail(id, db=db_of(info)))

    @strawberry.field(description="A vendor's or customer's identity: type, name, email and the other details.")
    def party_profile(self, info: Info, id: int) -> t.PartyProfile:
        from ..models import Party

        p = db_of(info).get(Party, id)
        if not p:
            raise HTTPException(404, "Party not found")
        return _party_profile(p)

    @strawberry.field
    def invoices(self, info: Info) -> list[t.Invoice]:
        return build_list(t.Invoice, rest().list_invoices(db=db_of(info)))

    @strawberry.field
    def invoice(self, info: Info, id: int) -> t.Invoice:
        return build(t.Invoice, rest().get_invoice(id, db=db_of(info)))

    @strawberry.field
    def bills(self, info: Info) -> list[t.Bill]:
        return build_list(t.Bill, rest().list_bills(db=db_of(info)))

    @strawberry.field(description="Journal entries from every source, newest first.")
    def journal(self, info: Info, limit: int = 80, source: str | None = None) -> list[t.LedgerEntry]:
        return build_list(t.LedgerEntry, rest().list_journal(limit=limit, source=source, db=db_of(info)))

    @strawberry.field(description="Entries made by hand in a period, with their lines, newest first.")
    def manual_entries(self, info: Info, start: dt.date, end: dt.date) -> list[t.JournalEntry]:
        return build_list(t.JournalEntry, rest().list_manual_entries(start, end, db=db_of(info)))

    @strawberry.field(description="A hand-made entry with its lines.")
    def journal_entry(self, info: Info, id: int) -> t.JournalEntry:
        return build(t.JournalEntry, rest().get_journal_entry(id, db=db_of(info)))

    @strawberry.field
    def journal_comments(self, info: Info, entry_id: int) -> list[Comment]:
        return build_list(Comment, rest().list_journal_comments(entry_id, db=db_of(info)))

    @strawberry.field(description="What Kira has learned from corrections.")
    def rules(self, info: Info) -> list[t.Rule]:
        return build_list(t.Rule, rest().list_rules(db=db_of(info)))

    @strawberry.field(description="Departments or locations.")
    def dimensions(self, info: Info, kind: str) -> list[t.Dimension]:
        return build_list(t.Dimension, rest().list_dimensions(kind=kind, db=db_of(info)))


# ---------------------------------------------------------------- mutations
@strawberry.type
class BooksMutation:
    # Departments and locations
    @strawberry.mutation
    def create_dimension(self, info: Info, input: DimensionInput) -> t.Dimension:
        return build(t.Dimension, rest().create_dimension(rest().DimensionIn(**given(input)), db=db_of(info)))

    @strawberry.mutation
    def update_dimension(self, info: Info, id: int, input: DimensionUpdateInput) -> t.Dimension:
        return build(t.Dimension, rest().update_dimension(id, rest().DimensionUpdate(**given(input)), db=db_of(info)))

    @strawberry.mutation(description="What sat under it moves up a level, and anything tagged with it becomes untagged.")
    def delete_dimension(self, info: Info, id: int) -> int:
        return rest().delete_dimension(id, db=db_of(info))["deleted"]

    # Locked periods
    @strawberry.mutation
    def lock_periods(self, info: Info, months: list[str], include_unfinished: bool = False) -> list[t.Period]:
        from ..periods import actor_name, list_periods, lock_months
        user = info.context.get("user")
        db = db_of(info)
        body = rest().PeriodMonths(months=months, include_unfinished=include_unfinished)
        req = info.context.get("request")
        # The person who locked it (for the ledger's lock card), not the books user.
        who, email = actor_name(req) if req is not None else (getattr(user, "name", "") or "", "")
        lock_months(db, body.months, body.include_unfinished, by=who, by_email=email)
        db.commit()
        return build_list(t.Period, list_periods(db))

    @strawberry.mutation(description="Admins only.")
    def reopen_periods(self, info: Info, months: list[str]) -> list[t.Period]:
        auth.require_admin(request_of(info))
        return build_list(t.Period, rest().reopen_periods(rest().PeriodMonths(months=months), db=db_of(info)))

    # Transactions
    @strawberry.mutation(description="Positive amounts are money in. Kira categorizes it as it arrives.")
    def create_transaction(self, info: Info, input: TransactionInput) -> t.Transaction:
        by = request_of(info).state.user.name
        return build(t.Transaction, rest().create_transaction(rest().TransactionCreate(**given(input)), db=db_of(info), created_by=by))

    @strawberry.mutation(description="Also teaches Kira: matching transactions awaiting review follow a category change.")
    def update_transaction(self, info: Info, id: int, input: TransactionUpdateInput) -> t.TransactionUpdated:
        body = rest().TransactionUpdate(**given(input))
        return build(t.TransactionUpdated, rest().update_transaction(id, body, request=request_of(info), db=db_of(info)))

    @strawberry.mutation(description="Splits a transaction across multiple categories, parties, or tags summing to its total.")
    def split_transaction(self, info: Info, id: int, splits: list[TransactionSplitLineInput], allow_same_account: bool = False) -> t.TransactionUpdated:
        body = rest().TransactionSplitRequest(
            splits=[rest().TransactionSplitLineInput(**given(s)) for s in splits],
            allow_same_account=allow_same_account,
        )
        return build(t.TransactionUpdated, rest().split_transaction(id, body, request=request_of(info), db=db_of(info)))

    @strawberry.mutation(description="Up to 200 transactions, and lines of entries made by hand, changed in one request: all of them, or none.")
    def update_transactions(self, info: Info, updates: list[TransactionBulkUpdateInput]) -> t.TransactionsUpdated:
        body = rest().TransactionBulkUpdate(updates=[given(u) for u in updates])
        return build(t.TransactionsUpdated, rest().update_transactions(body, request=request_of(info), db=db_of(info)))

    @strawberry.mutation
    def delete_transaction(self, info: Info, id: int) -> int:
        return rest().delete_transaction(id, db=db_of(info))["deleted"]

    @strawberry.mutation(description="Two records of the same money movement become one; this one stays.")
    def match_transactions(self, info: Info, id: int, other_id: int) -> t.TransactionMatched:
        body = rest().MatchRequest(other_id=other_id)
        return build(t.TransactionMatched, rest().match_transactions(id, body, request=request_of(info), db=db_of(info)))

    @strawberry.mutation(description="Brings back what was matched into this transaction.")
    def unmatch_transaction(self, info: Info, id: int) -> t.TransactionUnmatched:
        return build(t.TransactionUnmatched, rest().unmatch_transaction(id, request=request_of(info), db=db_of(info)))

    @strawberry.mutation
    def duplicate_transaction(self, info: Info, id: int) -> t.IdResult:
        return build(t.IdResult, rest().duplicate_transaction(id, request=request_of(info), db=db_of(info)))

    @strawberry.mutation(description="Adds a reversing transaction dated today with the opposite sign.")
    def reverse_transaction(self, info: Info, id: int) -> t.IdResult:
        return build(t.IdResult, rest().reverse_transaction(id, request=request_of(info), db=db_of(info)))

    @strawberry.mutation
    def comment_on_transaction(self, info: Info, id: int, text: str, assignee_id: int | None = None) -> t.OkResult:
        body = rest().TransactionComment(text=text, assignee_id=assignee_id)
        done = rest().comment_on_transaction(id, body, request=request_of(info), db=db_of(info))
        author = request_of(info).state.user
        if assignee_id is not None and assignee_id != author.id:
            live.notify(assignee_id, event_type="CommentAssigned", name=author.name, message=text.strip(), target=f"/transactions/{id}", display_key="MessageSquare")
        return build(t.OkResult, done)

    @strawberry.mutation(description="Verifies the given transactions, or every AI-booked one when none are given.")
    def confirm_transactions(self, info: Info, transaction_ids: list[int] | None = None) -> t.ConfirmBatch:
        body = rest().BatchConfirmRequest(transaction_ids=transaction_ids)
        return build(t.ConfirmBatch, rest().confirm_batch(body, db=db_of(info)))

    @strawberry.mutation(description="Adds a few made-up bank transactions, as a bank feed would.")
    def simulate_bank_feed(self, info: Info, count: int = 4) -> t.SimulatedFeed:
        return build(t.SimulatedFeed, rest().simulate_bank_feed(count=count, db=db_of(info)))

    @strawberry.mutation(description="Columns: date, description, amount, and optionally memo, department, location.")
    def import_transactions_csv(self, info: Info, csv_text: str, source_account_code: str = "1000") -> t.CsvImport:
        body = rest().CsvImportRequest(csv_text=csv_text, source_account_code=source_account_code)
        return build(t.CsvImport, rest().import_csv(body, db=db_of(info)))

    # Invoices and bills
    @strawberry.mutation
    def create_invoice(self, info: Info, input: InvoiceInput) -> t.NumberedResult:
        return build(t.NumberedResult, rest().create_invoice(rest().InvoiceCreate(**given(input)), db=db_of(info), by=request_of(info).state.user.name))

    @strawberry.mutation
    def update_invoice(self, info: Info, id: int, input: InvoiceUpdateInput) -> t.Invoice:
        return build(t.Invoice, rest().update_invoice(id, rest().InvoiceUpdate(**given(input)), db=db_of(info), by=request_of(info).state.user.name))

    @strawberry.mutation
    def approve_invoice(self, info: Info, id: int) -> t.Invoice:
        return build(t.Invoice, rest().approve_invoice(id, db=db_of(info), by=request_of(info).state.user.name))

    @strawberry.mutation
    def send_invoice(self, info: Info, id: int, delivery: str = "manual", recipients: list[str] | None = None) -> t.Invoice:
        """Send an invoice: delivery "email" (Kira' Send) or "manual" (Kira' "Send manually")."""
        return build(t.Invoice, rest().send_invoice(id, db=db_of(info), by=request_of(info).state.user.name, delivery=delivery, recipients=recipients))

    @strawberry.mutation
    def return_invoice_to_draft(self, info: Info, id: int) -> t.Invoice:
        return build(t.Invoice, rest().return_invoice_to_draft(id, db=db_of(info), by=request_of(info).state.user.name))

    @strawberry.mutation
    def void_invoice(
        self,
        info: Info,
        id: int,
        void_date: dt.date | None = None,
        void_reason: str = "",
    ) -> t.Invoice:
        return build(
            t.Invoice,
            rest().void_invoice(
                id,
                void_date=void_date,
                void_reason=void_reason,
                db=db_of(info),
                by=request_of(info).state.user.name,
            ),
        )

    @strawberry.mutation
    def duplicate_invoice(self, info: Info, id: int) -> t.Invoice:
        return build(t.Invoice, rest().duplicate_invoice(id, db=db_of(info), by=request_of(info).state.user.name))

    @strawberry.mutation
    def comment_on_invoice(self, info: Info, id: int, text: str) -> t.Invoice:
        body = rest().CategoryCommentIn(text=text)
        return build(t.Invoice, rest().add_invoice_comment(id, body, request=request_of(info), db=db_of(info)))

    @strawberry.mutation
    def delete_invoice(self, info: Info, id: int) -> bool:
        return bool(rest().delete_invoice(id, db=db_of(info))["deleted"])

    @strawberry.mutation
    def pay_invoice(
        self,
        info: Info,
        id: int,
        paid_date: dt.date | None = None,
        source_account_id: int | None = None,
        reference: str = "",
        memo: str = "",
    ) -> t.PaidResult:
        return build(t.PaidResult, rest().mark_invoice_paid(id, paid_date=paid_date, source_account_id=source_account_id, reference=reference, db=db_of(info), by=request_of(info).state.user.name, memo=memo))

    @strawberry.mutation
    def create_bill(self, info: Info, input: BillInput) -> t.NumberedResult:
        return build(t.NumberedResult, rest().create_bill(rest().BillCreate(**given(input)), db=db_of(info)))

    @strawberry.mutation
    def pay_bill(
        self,
        info: Info,
        id: int,
        paid_date: dt.date | None = None,
        source_account_id: int | None = None,
        reference: str = "",
        memo: str = "",
    ) -> t.PaidResult:
        return build(t.PaidResult, rest().pay_bill(id, paid_date=paid_date, source_account_id=source_account_id, reference=reference,
                                                   db=db_of(info), by=request_of(info).state.user.name, memo=memo))

    # Journal entries
    @strawberry.mutation
    def create_journal_entry(self, info: Info, input: JournalEntryInput) -> t.IdResult:
        body = rest().JournalEntryCreate(**given(input))
        return build(t.IdResult, rest().create_journal_entry(body, request=request_of(info), db=db_of(info)))

    @strawberry.mutation(description="Replaces the whole entry: its date, memo and every line.")
    def replace_journal_entry(self, info: Info, id: int, input: JournalEntryInput) -> t.JournalEntry:
        body = rest().JournalEntryCreate(**given(input))
        return build(t.JournalEntry, rest().replace_journal_entry(id, body, db=db_of(info)))

    @strawberry.mutation
    def update_journal_line(self, info: Info, id: int, input: JournalLineUpdateInput) -> t.OkResult:
        body = rest().JournalLineUpdate(**given(input))
        return build(t.OkResult, rest().update_journal_line(id, body, db=db_of(info)))

    @strawberry.mutation
    def duplicate_journal_entry(self, info: Info, id: int) -> t.IdResult:
        return build(t.IdResult, rest().duplicate_journal_entry(id, request=request_of(info), db=db_of(info)))

    @strawberry.mutation(description="Adds a new entry with every debit and credit swapped.")
    def reverse_journal_entry(self, info: Info, id: int) -> t.IdResult:
        return build(t.IdResult, rest().reverse_journal_entry(id, request=request_of(info), db=db_of(info)))

    @strawberry.mutation
    def add_journal_comment(self, info: Info, entry_id: int, text: str) -> Comment:
        body = rest().CategoryCommentIn(text=text)
        return build(Comment, rest().add_journal_comment(entry_id, body, request=request_of(info), db=db_of(info)))

    @strawberry.mutation
    def delete_journal_entry(self, info: Info, id: int) -> int:
        return rest().delete_journal_entry(id, db=db_of(info))["deleted"]

    # Rules
    @strawberry.mutation
    def create_rule(self, info: Info, input: RuleInput) -> t.Rule:
        return build(t.Rule, rest().create_rule(rest().RuleCreate(**given(input)), db=db_of(info)))

    @strawberry.mutation
    def update_rule(self, info: Info, id: int, input: RuleUpdateInput) -> t.Rule:
        return build(t.Rule, rest().update_rule(id, rest().RuleUpdate(**given(input)), db=db_of(info)))

    @strawberry.mutation
    def apply_rule(self, info: Info, id: int) -> t.RuleApplyResult:
        return build(t.RuleApplyResult, rest().apply_rule(id, db=db_of(info)))

    @strawberry.mutation
    def delete_rule(self, info: Info, id: int) -> bool:
        return bool(rest().delete_rule(id, db=db_of(info))["deleted"])

    # Parties
    @strawberry.mutation
    def merge_parties(
        self,
        info: Info,
        primary_party_id: int,
        secondary_party_ids: list[int],
        group_id: str | None = None,
    ) -> t.PartyMergeResult:
        from .. import graphql_schema

        try:
            res = graphql_schema.merge_parties(db_of(info), primary_party_id, secondary_party_ids, group_id)
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        return t.PartyMergeResult(
            ok=bool(res.get("ok")),
            primary_party_id=res.get("primaryPartyId"),
            primary_party_name=res.get("primaryPartyName"),
            merged_count=res.get("mergedCount"),
            moved_transactions=res.get("movedTransactions"),
        )

    @strawberry.mutation(description="Saves a vendor's or customer's identity (Kira' Edit Identity form).")
    def update_party(self, info: Info, id: int, input: PartyProfileInput) -> t.PartyProfile:
        from sqlalchemy import func, select

        from ..models import Party

        db = db_of(info)
        p = db.get(Party, id)
        if not p:
            raise HTTPException(404, "Party not found")
        change = given(input)
        if "name" in change:
            name = (change["name"] or "").strip()
            if not name:
                raise HTTPException(400, "Name is required")
            if len(name) > 160:
                raise HTTPException(400, "Name is too long")
            clash = db.scalar(select(Party.id).where(func.lower(Party.name) == name.lower(), Party.id != p.id))
            if clash:
                raise HTTPException(400, f"Another vendor or customer is already called {name}")
            p.name = name
        if "party_type" in change:
            kind = (change["party_type"] or "business").strip().lower()
            if kind not in ("business", "individual"):
                raise HTTPException(400, "Type must be business or individual")
            p.party_type = kind
        limits = {"email": 160, "legal_name": 160, "description": 4000, "website": 300, "account_number": 80}
        for field, limit in limits.items():
            if field in change:
                value = (change[field] or "").strip()
                if len(value) > limit:
                    raise HTTPException(400, f"{field.replace('_', ' ').capitalize()} is too long")
                setattr(p, field, value)
        db.commit()
        db.refresh(p)
        return _party_profile(p)

    @strawberry.mutation
    def request_party_w9(self, info: Info, party_id: int, email: str | None = None) -> t.W9RequestResult:
        from .. import graphql_schema

        try:
            res = graphql_schema.request_party_w9(db_of(info), party_id, email)
        except ValueError as e:
            raise HTTPException(404, str(e)) from None
        return build(t.W9RequestResult, res)
