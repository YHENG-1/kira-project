"""GraphQL object types for the data Kira's handlers return.

Written from the handlers' real output (every route was called on test data and on a copy
of the books), so each type lists exactly the fields the screens receive. A field is
optional when it was ever missing or empty; `JSON` marks maps keyed by ids or months.
"""
import strawberry
from strawberry.scalars import JSON


@strawberry.type
class MetaCompany:
    name: str | None = None
    currency: str | None = None
    industry: str | None = None


@strawberry.type
class MetaCount:
    total: int | None = None
    needs_review: int | None = None
    categorized: int | None = None
    confirmed: int | None = None


@strawberry.type
class Meta:
    company: MetaCompany | None = None
    today: str | None = None
    ai_provider: str | None = None
    vector_index_size: int | None = None
    rules_count: int | None = None
    counts: MetaCount | None = None


@strawberry.type
class DashboardCashAccount:
    id: int
    name: str | None = None
    balance: float | None = None


@strawberry.type
class DashboardMonth:
    month: str | None = None
    key: str | None = None
    revenue: float | None = None
    expenses: float | None = None
    net: float | None = None
    burn: float | None = None
    cash: float | None = None
    receivables: float | None = None
    gross_burn: float | None = None
    gross_profit: float | None = None
    net_operating_income: float | None = None
    net_other_income: float | None = None
    net_income: float | None = None


@strawberry.type
class DashboardExpenseBreakdown:
    account_id: int | None = None
    name: str | None = None
    amount: float | None = None


@strawberry.type
class DashboardTopVendor:
    party_id: int | None = None
    name: str | None = None
    color: str | None = None
    amount: float | None = None


@strawberry.type
class DashboardNarrative:
    text: str | None = None
    engine: str | None = None


@strawberry.type
class DashboardInsight:
    id: int
    kind: str | None = None
    severity: str | None = None
    transaction_id: int | None = None
    title: str | None = None
    detail: str | None = None
    party_id: int | None = None
    account_id: int | None = None


@strawberry.type
class Dashboard:
    cash_accounts: list[DashboardCashAccount]
    series: list[DashboardMonth]
    expense_breakdown: list[DashboardExpenseBreakdown]
    top_vendors: list[DashboardTopVendor]
    insights: list[DashboardInsight]
    as_of: str | None = None
    cash: float | None = None
    burn: float | None = None
    runway_months: float | None = None
    revenue_last_month: float | None = None
    revenue_mom: float | None = None
    expenses_last_month: float | None = None
    expenses_mom: float | None = None
    net_income_last_month: float | None = None
    last_month_label: str | None = None
    ar: float | None = None
    ap: float | None = None
    card_balance: float | None = None
    overdue_invoices: int | None = None
    needs_review: int | None = None
    auto_categorized: int | None = None
    narrative: DashboardNarrative | None = None


@strawberry.type
class Period:
    key: str | None = None
    label: str | None = None
    start: str | None = None
    end: str | None = None
    closed: bool | None = None
    ended: bool | None = None
    open_items: int | None = None
    unreconciled: int | None = None


@strawberry.type
class ReconciliationAccount:
    id: int
    code: str | None = None
    name: str | None = None
    subtype: str | None = None
    type: str | None = None


@strawberry.type
class ActivityEvent:
    kind: str | None = None
    by: str | None = None
    at: str | None = None
    text: str | None = None
    assignee: str | None = None


@strawberry.type
class ReconciliationOverviewRow:
    events: list[ActivityEvent]
    account_id: int | None = None
    month: str | None = None
    status: str | None = None
    source: str | None = None
    manual_edits: bool | None = None
    balanced: bool | None = None
    has_statement: bool | None = None
    book_balance: float | None = None
    statement_balance: float | None = None
    finalized_by: str | None = None
    finalized_at: str | None = None


@strawberry.type
class ReconciliationOverview:
    accounts: list[ReconciliationAccount]
    rows: list[ReconciliationOverviewRow]


@strawberry.type
class LedgerSummaryRow:
    account_id: int | None = None
    opening: float | None = None
    activity: float | None = None
    ending: float | None = None


@strawberry.type
class AccountRef:
    id: int
    code: str | None = None
    name: str | None = None


@strawberry.type
class PartyRef:
    id: int
    name: str | None = None
    kind: str | None = None
    color: str | None = None


@strawberry.type
class CategoryRef:
    id: int
    code: str | None = None
    name: str | None = None
    type: str | None = None


@strawberry.type
class LedgerEntryLine:
    account_id: int | None = None
    account_code: str | None = None
    account_name: str | None = None
    debit: float | None = None
    credit: float | None = None


@strawberry.type
class LedgerEntry:
    id: int
    lines: list[LedgerEntryLine]
    date: str | None = None
    memo: str | None = None
    source: str | None = None
    ref_id: int | None = None


@strawberry.type
class TransactionSimilar:
    id: int
    date: str | None = None
    description: str | None = None
    category: str | None = None
    amount: float | None = None


@strawberry.type
class TransactionPartyChartMonth:
    key: str | None = None
    total: float | None = None


@strawberry.type
class TransactionPartyChart:
    months: list[TransactionPartyChartMonth]
    category: str | None = None


@strawberry.type
class TransactionVectorNeighbor:
    similarity: float | None = None
    account_id: int | None = None
    account_name: str | None = None
    account_code: str | None = None


@strawberry.type
class TransactionSplitLine:
    index: int
    category_account_id: int | None = None
    category: CategoryRef | None = None
    amount_cents: int | None = None
    amount: float | None = None
    description: str | None = None
    party_id: int | None = None
    party: PartyRef | None = None
    department_id: int | None = None
    location_id: int | None = None


@strawberry.type
class Transaction:
    id: int
    flags: list[str]
    date: str | None = None
    raw_description: str | None = None
    description: str | None = None
    memo: str | None = None
    amount: float | None = None
    amount_cents: int | None = None
    source_account: AccountRef | None = None
    party: PartyRef | None = None
    category: CategoryRef | None = None
    status: str | None = None
    confidence: float | None = None
    ai_source: str | None = None
    ai_reason: str | None = None
    journal_entry_id: int | None = None
    reference: str | None = None
    department_id: int | None = None
    location_id: int | None = None
    matched_count: int | None = None
    splits: list[TransactionSplitLine] | None = None
    created_by: str | None = None
    locked: bool | None = None
    journal_entry: LedgerEntry | None = None
    history: list[ActivityEvent] | None = None
    comments: list[ActivityEvent] | None = None
    similar: list[TransactionSimilar] | None = None
    party_chart: TransactionPartyChart | None = None
    vector_neighbors: list[TransactionVectorNeighbor] | None = None


@strawberry.type
class TransactionCounts:
    needs_review: int | None = None
    categorized: int | None = None
    confirmed: int | None = None
    all: int | None = None


@strawberry.type
class TransactionPage:
    items: list[Transaction]
    total: int | None = None
    counts: TransactionCounts | None = None


@strawberry.type
class StatementRow:
    values: list[float]
    account_id: int | None = None
    code: str | None = None
    name: str | None = None
    total: float | None = None


@strawberry.type
class StatementBlock:
    type: str | None = None
    key: str | None = None
    title: str | None = None
    rows: list[StatementRow] | None = None
    totals: list[float] | None = None
    total: float | None = None
    values: list[float] | None = None
    highlight: bool | None = None


@strawberry.type
class ProfitAndLoss:
    periods: list[str]
    keys: list[str]
    blocks: list[StatementBlock]
    gross_margin: list[float | None]
    drill_down: str | None = None
    start: str | None = None
    end: str | None = None
    basis: str | None = None


@strawberry.type
class CashFlow:
    periods: list[str]
    keys: list[str]
    blocks: list[StatementBlock]


@strawberry.type
class BalanceSheet:
    periods: list[str]
    keys: list[str]
    blocks: list[StatementBlock]
    balanced: bool | None = None
    point_in_time: bool | None = None
    basis: str | None = None


@strawberry.type
class PartyMergeResult:
    ok: bool
    primary_party_id: int | None = None
    primary_party_name: str | None = None
    merged_count: int | None = None
    moved_transactions: int | None = None


@strawberry.type
class W9RequestResult:
    ok: bool
    party_id: int | None = None
    w9_status: str | None = None
    w9_label: str | None = None
    email: str | None = None


@strawberry.type
class Party:
    id: int
    name: str | None = None
    kind: str | None = None
    color: str | None = None
    email: str | None = None
    transaction_count: int | None = None
    total_volume: float | None = None
    net_amount: float | None = None
    last_date: str | None = None


@strawberry.type(description="A vendor's or customer's identity, as Kira' Identity card shows and edits it.")
class PartyProfile:
    id: int
    name: str
    kind: str
    color: str
    email: str
    party_type: str
    legal_name: str
    description: str
    website: str
    account_number: str


@strawberry.type
class PartyActivityRow:
    values: list[float]
    party_id: int | None = None
    name: str | None = None
    color: str | None = None
    total: float | None = None
    category: str | None = None


@strawberry.type
class PartyActivity:
    keys: list[str]
    rows: list[PartyActivityRow]


@strawberry.type
class PartyDetailMonthly:
    month: str | None = None
    amount: float | None = None


@strawberry.type
class PartyDetail:
    monthly: list[PartyDetailMonthly]
    transactions: list[Transaction]
    party: PartyRef | None = None
    total_volume: float | None = None
    transaction_count: int | None = None


@strawberry.type
class InvoiceLine:
    item: str | None = None
    product_id: int | None = None
    description: str | None = None
    qty: float | None = None
    unit_price: float | None = None
    amount: float | None = None
    gross_amount: float | None = None
    discount_type: str | None = None
    discount_value: float | None = None
    discount: float | None = None
    discount_label: str | None = None
    account_id: int | None = None
    account_name: str | None = None


@strawberry.type
class Invoice:
    id: int
    number: str | None = None
    customer: str | None = None
    party_id: int | None = None
    issue_date: str | None = None
    due_date: str | None = None
    amount: float | None = None
    subtotal: float | None = None
    discount: float | None = None
    discount_label: str | None = None
    status: str | None = None
    paid_date: str | None = None
    void_date: str | None = None
    void_reason: str | None = None
    delivery: str | None = None
    customer_email: str | None = None
    memo: str | None = None
    reference: str | None = None
    lines: list[InvoiceLine] | None = None
    activity: list[ActivityEvent] | None = None
    revenue_account_id: int | None = None
    revenue_account: AccountRef | None = None
    journal_entry_id: int | None = None
    journal_lines: list[LedgerEntryLine] | None = None


@strawberry.type
class Bill:
    id: int
    number: str | None = None
    vendor: str | None = None
    party_id: int | None = None
    bill_date: str | None = None
    due_date: str | None = None
    amount: float | None = None
    status: str | None = None
    paid_date: str | None = None
    memo: str | None = None
    source: str | None = None
    read: bool | None = None
    days_overdue: int | None = None
    void_date: str | None = None


@strawberry.type
class ReconciliationStatementMark:
    page: int | None = None
    x: float | None = None
    y: float | None = None
    w: float | None = None
    h: float | None = None
    kind: str | None = None
    date: str | None = None
    cents: int | None = None


@strawberry.type
class StatementFigures:
    opening: float | None = None
    closing: float | None = None
    deposits: float | None = None
    withdrawals: float | None = None


@strawberry.type
class ReconciliationLine:
    date: str | None = None
    party: str | None = None
    party_color: str | None = None
    memo: str | None = None
    category: str | None = None
    category_id: int | None = None
    is_transfer: bool | None = None
    review_status: str | None = None
    transaction_id: int | None = None
    matched: bool | None = None
    amount: float | None = None
    balance: float | None = None
    statement_date: str | None = None


@strawberry.type
class StatementLine:
    date: str | None = None
    party: str | None = None
    missing_at_start: bool | None = None
    index: int | None = None
    amount: float | None = None
    balance: float | None = None
    dismissed: bool | None = None
    resolution: str | None = None


@strawberry.type
class Reconciliation:
    statement_marks: list[ReconciliationStatementMark]
    lines: list[ReconciliationLine]
    statement_only: list[StatementLine]
    completed: list[StatementLine]
    statement: list[StatementLine]
    activity: list[ActivityEvent]
    comments: list[ActivityEvent]
    account: ReconciliationAccount | None = None
    month: str | None = None
    status: str | None = None
    source: str | None = None
    covers_history: bool | None = None
    covered_by: str | None = None
    balanced: bool | None = None
    manual_edits: bool | None = None
    statement_name: str | None = None
    statement_pages: int | None = None
    statement_reader: str | None = None
    finalized_by: str | None = None
    finalized_at: str | None = None
    locked: bool | None = None
    bank: StatementFigures | None = None
    ledger: StatementFigures | None = None


@strawberry.type
class Dimension:
    id: int
    kind: str | None = None
    name: str | None = None
    parent_id: int | None = None
    line_count: int | None = None
    active: bool | None = None
    available: bool | None = None
    description: str | None = None


@strawberry.type
class TransactionUpdated:
    transaction: Transaction | None = None
    propagated_count: int | None = None


@strawberry.type
class TransactionsUpdated:
    updated: int
    propagated_count: int = strawberry.field(description="How many other transactions were re-categorized by what these taught.")


@strawberry.type
class OkResult:
    ok: bool | None = None


@strawberry.type
class IdResult:
    id: int


@strawberry.type
class TransactionMatched:
    kept: int | None = None
    removed: int | None = None


@strawberry.type
class TransactionUnmatched:
    restored: list[int]


@strawberry.type
class ConfirmBatch:
    confirmed: int | None = None
    skipped_locked: int | None = None


@strawberry.type
class SimulatedFeed:
    added: list[Transaction]


@strawberry.type
class CsvImport:
    items: list[Transaction]
    imported: int | None = None
    skipped_locked: int | None = None


@strawberry.type
class JournalEntryLine:
    id: int
    account_id: int | None = None
    account_name: str | None = None
    debit: float | None = None
    credit: float | None = None
    description: str | None = None
    party: str | None = None
    department_id: int | None = None
    location_id: int | None = None


@strawberry.type
class JournalEntry:
    id: int
    lines: list[JournalEntryLine]
    date: str | None = None
    memo: str | None = None
    reference: str | None = None
    kind: str | None = None
    source: str | None = None
    created_by: str | None = None
    locked: bool | None = None


@strawberry.type
class NumberedResult:
    id: int
    number: str | None = None


@strawberry.type
class PaidResult:
    status: str | None = None
    transaction_id: int | None = None


@strawberry.type
class Rule:
    id: int
    pattern: str | None = None
    party_id: int | None = None
    party: str | None = None
    account: AccountRef | None = None
    hits: int | None = None


@strawberry.type
class RuleApplyResult:
    applied: int
    skipped_locked: int


@strawberry.type
class StatementAdded:
    months: list[str]


@strawberry.type
class VaultDocumentAccount:
    id: int
    name: str | None = None


@strawberry.type
class VaultDocument:
    id: int
    months: list[str]
    filename: str | None = None
    kind: str | None = None
    size: int | None = None
    status: str | None = None
    note: str | None = None
    account: VaultDocumentAccount | None = None
    transaction_id: int | None = None
    transaction_description: str | None = None
    bill_id: int | None = None
    bill_number: str | None = None
    uploaded_by: str | None = None
    uploaded_at: str | None = None
