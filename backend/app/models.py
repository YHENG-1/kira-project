"""Data model for the Autonomous General Ledger.

All money is stored as signed integer cents to avoid float rounding.

Bank-feed `Transaction`s are the raw inputs. Every transaction is posted to a
double-entry `JournalEntry` (balanced `JournalLine`s). Financial statements are
always derived from journal lines, never from transactions directly.
"""
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, deferred, mapped_column, relationship

from .db import Base, utcnow

ACCOUNT_TYPES = ("asset", "liability", "equity", "revenue", "expense")


class Company(Base):
    __tablename__ = "company"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    industry: Mapped[str] = mapped_column(String(80), default="")


class Setting(Base):
    """One company-wide setting, stored as JSON. See settings.py for what each one means."""

    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default="null")


class ServiceAccount(Base):
    """A key a program uses to call the API. See developer.py."""

    __tablename__ = "service_accounts"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(String(300), default="")
    scopes: Mapped[str] = mapped_column(String(200))  # comma list: source_sync,ledger_read,ledger_write,vault_write
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)  # sha256 of the key; the key is not kept
    key_hint: Mapped[str] = mapped_column(String(20))
    created_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class OAuthToken(Base):
    """Short-lived OAuth 2.0 Bearer access token issued via POST /v1/oauth/token (Kira Connect API)."""

    __tablename__ = "oauth_tokens"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    service_account_id: Mapped[int] = mapped_column(ForeignKey("service_accounts.id", ondelete="CASCADE"), index=True)
    scopes: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(10), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(20))  # asset|liability|equity|revenue|expense
    # bank, credit_card, ar, ap, current, fixed, long_term, stock, operating, other, cogs, opex, suspense
    subtype: Mapped[str] = mapped_column(String(40), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    is_system: Mapped[bool] = mapped_column(Boolean, default=False)
    # Category manager: a category can sit under another of the same type, be
    # switched off without losing its history, and carry its own icon.
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    icon: Mapped[str] = mapped_column(String(40), default="")
    # The finer kind of category inside its group (app/subtypes.py); empty means worked out from the rest.
    detail: Mapped[str] = mapped_column(String(60), default="")


class CategoryGroup(Base):
    """One of the eight top-level kinds of category (Assets, Revenue, ...).

    They hold no lines themselves; this row only keeps the number, icon and
    description someone gave the group in the category manager.
    """
    __tablename__ = "category_groups"
    key: Mapped[str] = mapped_column(String(20), primary_key=True)
    code: Mapped[str] = mapped_column(String(10), default="")
    icon: Mapped[str] = mapped_column(String(40), default="")
    description: Mapped[str] = mapped_column(Text, default="")


class Dimension(Base):
    """A department or a location that transactions can be tagged with, nested to any depth."""
    __tablename__ = "dimensions"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), index=True)  # department|location
    name: Mapped[str] = mapped_column(String(120))
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("dimensions.id"), nullable=True)
    # Kira' Deactivate: nothing new is booked to it (or to anything under it); what's tagged keeps the tag.
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Kira' Description (Optional), shown under the name in the manager.
    description: Mapped[str] = mapped_column(Text, default="")


class CategoryComment(Base):
    """A note left on a category's page. `category` is an account id or a group key."""
    __tablename__ = "category_comments"
    id: Mapped[int] = mapped_column(primary_key=True)
    category: Mapped[str] = mapped_column(String(20), index=True)
    author: Mapped[str] = mapped_column(String(120))
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Party(Base):
    """A vendor or customer, auto-extracted from raw bank descriptions."""
    __tablename__ = "parties"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160), unique=True)
    kind: Mapped[str] = mapped_column(String(20), default="vendor")  # vendor|customer|investor|other
    default_account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    email: Mapped[str] = mapped_column(String(160), default="")
    color: Mapped[str] = mapped_column(String(9), default="#6366f1")
    # Kira' "Customer / Vendor Identity" card: Business or Individual, and the optional details under the name.
    party_type: Mapped[str] = mapped_column(String(20), default="business")  # business|individual
    legal_name: Mapped[str] = mapped_column(String(160), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    website: Mapped[str] = mapped_column(String(300), default="")
    account_number: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Transaction(Base):
    __tablename__ = "transactions"
    id: Mapped[int] = mapped_column(primary_key=True)
    date: Mapped[date] = mapped_column(Date, index=True)
    raw_description: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(String(300), default="")
    memo: Mapped[str] = mapped_column(Text, default="")
    amount_cents: Mapped[int] = mapped_column(Integer)  # + money in, - money out (from source acct's view)
    source_account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"))
    party_id: Mapped[int | None] = mapped_column(ForeignKey("parties.id"), nullable=True, index=True)
    category_account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="needs_review")  # categorized|needs_review|confirmed
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    ai_source: Mapped[str] = mapped_column(String(20), default="")  # rule|memory|vector|network|llm|manual|history
    ai_reason: Mapped[str] = mapped_column(Text, default="")
    flags: Mapped[str] = mapped_column(String(200), default="")  # comma list: duplicate,anomaly
    journal_entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id"), nullable=True)
    reference: Mapped[str] = mapped_column(String(120), default="")
    activity: Mapped[str] = mapped_column(Text, default="[]")  # JSON: edits and comments
    # Department and location tags; they go on the category side of the posted entry.
    department_id: Mapped[int | None] = mapped_column(ForeignKey("dimensions.id"), nullable=True)
    location_id: Mapped[int | None] = mapped_column(ForeignKey("dimensions.id"), nullable=True)
    # JSON list of the duplicates matched into this transaction, kept so Unmatch can bring them back.
    matched: Mapped[str] = mapped_column(Text, default="[]")
    # JSON list of split allocations when a transaction is split across multiple categories/tags.
    splits: Mapped[str] = mapped_column(Text, default="[]")
    # Kira Connect API idempotency key (externalId scoped to sourceId).
    external_id: Mapped[str] = mapped_column(String(160), default="", index=True)
    source_id: Mapped[str] = mapped_column(String(80), default="")

    party: Mapped["Party | None"] = relationship(foreign_keys=[party_id])
    category: Mapped["Account | None"] = relationship(foreign_keys=[category_account_id])
    source_account: Mapped["Account"] = relationship(foreign_keys=[source_account_id])


class JournalEntry(Base):
    __tablename__ = "journal_entries"
    id: Mapped[int] = mapped_column(primary_key=True)
    date: Mapped[date] = mapped_column(Date, index=True)
    memo: Mapped[str] = mapped_column(String(300), default="")
    source: Mapped[str] = mapped_column(String(20), default="manual")  # bank|invoice|bill|manual|opening
    ref_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Entries made by hand on the New Transaction page.
    reference: Mapped[str] = mapped_column(String(120), default="")
    kind: Mapped[str] = mapped_column(String(20), default="")  # journal|pay_in|pay_out|transfer
    created_by: Mapped[str] = mapped_column(String(120), default="")
    lines: Mapped[list["JournalLine"]] = relationship(back_populates="entry", cascade="all, delete-orphan")


class JournalLine(Base):
    __tablename__ = "journal_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id", ondelete="CASCADE"), index=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"), index=True)
    party_id: Mapped[int | None] = mapped_column(ForeignKey("parties.id"), nullable=True)
    debit_cents: Mapped[int] = mapped_column(Integer, default=0)
    credit_cents: Mapped[int] = mapped_column(Integer, default=0)
    description: Mapped[str] = mapped_column(String(300), default="")
    department_id: Mapped[int | None] = mapped_column(ForeignKey("dimensions.id"), nullable=True)
    location_id: Mapped[int | None] = mapped_column(ForeignKey("dimensions.id"), nullable=True)
    entry: Mapped[JournalEntry] = relationship(back_populates="lines")
    account: Mapped[Account] = relationship()


class Rule(Base):
    """A learned categorization rule, created when a user corrects the AI."""
    __tablename__ = "rules"
    id: Mapped[int] = mapped_column(primary_key=True)
    pattern: Mapped[str] = mapped_column(String(200))
    party_id: Mapped[int | None] = mapped_column(ForeignKey("parties.id"), nullable=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"))
    hits: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PeriodLock(Base):
    """A closed accounting month, keyed like 2026-09. See periods.py for enforcement."""
    __tablename__ = "period_locks"
    month: Mapped[str] = mapped_column(String(7), primary_key=True)
    locked_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    locked_by: Mapped[str] = mapped_column(String(120), default="")
    # The person's email, for their profile avatar on the ledger's lock card.
    locked_by_email: Mapped[str] = mapped_column(String(200), default="")


class Reconciliation(Base):
    """One account's statement for one month, as a draft or finalized.

    Whether a finalized one still holds is worked out against the current books
    (see reconcile.py), so a later change to that month shows as out of balance.
    """
    __tablename__ = "reconciliations"
    __table_args__ = (UniqueConstraint("account_id", "month"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"), index=True)
    month: Mapped[str] = mapped_column(String(7), index=True)
    state: Mapped[str] = mapped_column(String(20), default="draft")  # draft|finalized
    source: Mapped[str] = mapped_column(String(20), default="manual")  # statement|manual|drafted|seed
    # See reconcile._was_edited. Colour comes from whether there's a statement, not this.
    manual_edits: Mapped[bool] = mapped_column(Boolean, default=False)
    ledger_fingerprint: Mapped[str] = mapped_column(String(64), default="")
    activity: Mapped[str] = mapped_column(Text, default="[]")  # JSON: who did what, and comments
    # The account's first reconciliation covers all its history up to this month.
    covers_history: Mapped[bool] = mapped_column(Boolean, default=False)
    # What the statement says. Only the closing balance is required to finalize.
    opening_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    closing_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    deposits_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    withdrawals_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    statement_name: Mapped[str] = mapped_column(String(200), default="")
    statement_lines: Mapped[str] = mapped_column(Text, default="[]")  # JSON
    statement_pdf: Mapped[bytes | None] = deferred(mapped_column(LargeBinary, nullable=True))
    statement_marks: Mapped[str] = mapped_column(Text, default="{}")  # JSON: page count and highlights
    finalized_by: Mapped[str] = mapped_column(String(120), default="")
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(160), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(300))
    role: Mapped[str] = mapped_column(String(20), default="member")  # admin|member
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuthSession(Base):
    """A signed-in browser. Only a hash of the token is stored."""
    __tablename__ = "auth_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)


class Invoice(Base):
    __tablename__ = "invoices"
    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(String(30), unique=True)
    party_id: Mapped[int] = mapped_column(ForeignKey("parties.id"))
    issue_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date] = mapped_column(Date)
    amount_cents: Mapped[int] = mapped_column(Integer)
    revenue_account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"))
    status: Mapped[str] = mapped_column(String(20), default="sent")  # draft|approved|sent|paid|voided
    paid_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    void_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    void_reason: Mapped[str] = mapped_column(Text, default="")
    # How it was sent: "manual" (Kira' "Manual Send" chip) or "email"; empty until sent.
    delivery: Mapped[str] = mapped_column(String(20), default="")
    memo: Mapped[str] = mapped_column(Text, default="")
    reference: Mapped[str] = mapped_column(String(120), default="")
    lines: Mapped[str] = mapped_column(Text, default="[]")
    discount_cents: Mapped[int] = mapped_column(Integer, default=0)
    discount_label: Mapped[str] = mapped_column(String(120), default="")
    activity: Mapped[str] = mapped_column(Text, default="[]")
    journal_entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id"), nullable=True)
    party: Mapped[Party] = relationship()


class Bill(Base):
    __tablename__ = "bills"
    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(String(40))
    party_id: Mapped[int] = mapped_column(ForeignKey("parties.id"))
    bill_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date] = mapped_column(Date)
    amount_cents: Mapped[int] = mapped_column(Integer)
    expense_account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"))
    # review: read from an uploaded document and waiting to be checked, not yet in the books
    # (Kira' "In Review"); open: approved and posted, awaiting payment; paid.
    status: Mapped[str] = mapped_column(String(20), default="open")  # review|open|paid
    paid_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    memo: Mapped[str] = mapped_column(Text, default="")
    journal_entry_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id"), nullable=True)
    source: Mapped[str] = mapped_column(String(20), default="manual")  # manual|upload
    document_id: Mapped[int | None] = mapped_column(ForeignKey("documents.id"), nullable=True)
    reference: Mapped[str] = mapped_column(String(120), default="")
    lines: Mapped[str] = mapped_column(Text, default="[]")  # JSON: [{description, qty, price, account_id}]
    read_fields: Mapped[str] = mapped_column(Text, default="[]")  # JSON: fields filled in by reading the document
    vendor_email: Mapped[str] = mapped_column(String(160), default="")
    # The vendor was created from this upload and its profile hasn't been completed yet.
    vendor_new: Mapped[bool] = mapped_column(Boolean, default=False)
    # Kira' Activity Log ([{kind, by, at, text}]) and Void Bill… (void date + internal memo).
    activity: Mapped[str] = mapped_column(Text, default="[]")
    void_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    void_reason: Mapped[str] = mapped_column(Text, default="")
    # Kira' per-bill Approver picker. Until someone picks, the bill uses the Settings › Bills approver;
    # approver_set with no approver_id is an explicit "No approver".
    approver_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    approver_set: Mapped[bool] = mapped_column(Boolean, default=False)
    party: Mapped[Party] = relationship()


class Document(Base):
    """A file in the Vault. Served only as a download, never rendered."""
    __tablename__ = "documents"
    id: Mapped[int] = mapped_column(primary_key=True)
    filename: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(20), default="document")  # document|statement
    size: Mapped[int] = mapped_column(Integer, default=0)
    content: Mapped[bytes] = deferred(mapped_column(LargeBinary))
    status: Mapped[str] = mapped_column(String(20), default="stored")  # stored|matched|needs_account|refused
    note: Mapped[str] = mapped_column(Text, default="")
    account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    months: Mapped[str] = mapped_column(Text, default="[]")  # JSON
    uploaded_by: Mapped[str] = mapped_column(String(120), default="")
    uploaded_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    # A receipt or other document attached to a transaction (Kira' "Attach documents").
    transaction_id: Mapped[int | None] = mapped_column(ForeignKey("transactions.id"), nullable=True, index=True)
    # A further document added to a bill (Kira' "Add document" on a bill); the bill's own upload is Bill.document_id.
    bill_id: Mapped[int | None] = mapped_column(ForeignKey("bills.id"), nullable=True, index=True)
    # A file attached to a product / service or a discount (Kira' Attachments card on the item's Comments tab).
    catalog_item_id: Mapped[int | None] = mapped_column(ForeignKey("catalog_items.id"), nullable=True, index=True)
    catalog_discount_id: Mapped[int | None] = mapped_column(ForeignKey("catalog_discounts.id"), nullable=True, index=True)


# ---------------------------------------------------------------- Connections (bank feeds)
class BankConnection(Base):
    """A live bank feed (Kira' My Connections). Its sign-in is kept in Windows Credential Manager, never here."""
    __tablename__ = "bank_connections"
    id: Mapped[int] = mapped_column(primary_key=True)
    institution: Mapped[str] = mapped_column(String(20), default="rhb")
    name: Mapped[str] = mapped_column(String(120), default="RHB Bank")
    # connecting (first sign-in running) | active | error | disconnected
    status: Mapped[str] = mapped_column(String(20), default="connecting")
    message: Mapped[str] = mapped_column(Text, default="")
    username_hint: Mapped[str] = mapped_column(String(40), default="")
    # JSON [{name, type, account_id}]: each bank account and the Kira category its transactions are booked to.
    accounts: Mapped[str] = mapped_column(Text, default="[]")
    created_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_imported: Mapped[int] = mapped_column(Integer, default=0)
    activity: Mapped[str] = mapped_column(Text, default="[]")


class BankFeedItem(Base):
    """One bank row already brought in, so a later sync never books it twice."""
    __tablename__ = "bank_feed_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    connection_id: Mapped[int] = mapped_column(ForeignKey("bank_connections.id"), index=True)
    hash: Mapped[str] = mapped_column(String(64), unique=True)
    transaction_id: Mapped[int | None] = mapped_column(ForeignKey("transactions.id"), nullable=True)
    imported_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ---------------------------------------------------------------- Products & Services and Discounts (Kira' catalog)
class CatalogGroup(Base):
    """Kira' product group ("New Group": icon, name, colour, description)."""
    __tablename__ = "catalog_groups"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    icon: Mapped[str] = mapped_column(String(40), default="package")
    color: Mapped[str] = mapped_column(String(20), default="#6c7fa6")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class CatalogItem(Base):
    """A product or service (Kira' "Item"): sold, optionally purchased, basic or with variants."""
    __tablename__ = "catalog_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    group_id: Mapped[int | None] = mapped_column(ForeignKey("catalog_groups.id"), nullable=True)
    image: Mapped[str] = mapped_column(Text, default="")  # an uploaded picture (data URL), else the package icon
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    purchases: Mapped[bool] = mapped_column(Boolean, default=False)  # "I purchase this"
    variants_mode: Mapped[bool] = mapped_column(Boolean, default=False)  # Basic | Use Variants
    created_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    activity: Mapped[str] = mapped_column(Text, default="[]")


class CatalogVariant(Base):
    """One sellable version of an item; a Basic item has exactly one."""
    __tablename__ = "catalog_variants"
    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("catalog_items.id"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    name: Mapped[str] = mapped_column(String(160), default="")
    sku: Mapped[str] = mapped_column(String(80), default="")
    sell_price_cents: Mapped[int] = mapped_column(Integer, default=0)
    buy_price_cents: Mapped[int] = mapped_column(Integer, default=0)
    income_account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    sell_department_id: Mapped[int | None] = mapped_column(ForeignKey("dimensions.id"), nullable=True)
    sell_location_id: Mapped[int | None] = mapped_column(ForeignKey("dimensions.id"), nullable=True)
    expense_account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    buy_department_id: Mapped[int | None] = mapped_column(ForeignKey("dimensions.id"), nullable=True)
    buy_location_id: Mapped[int | None] = mapped_column(ForeignKey("dimensions.id"), nullable=True)


class CatalogDiscount(Base):
    """Kira' Discount: a percentage or a fixed amount, posted to a Sales & Discount Category."""
    __tablename__ = "catalog_discounts"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    kind: Mapped[str] = mapped_column(String(20), default="percentage")  # percentage|fixed
    percent: Mapped[float] = mapped_column(Float, default=0.0)
    amount_cents: Mapped[int] = mapped_column(Integer, default=0)
    category_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    image: Mapped[str] = mapped_column(Text, default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    activity: Mapped[str] = mapped_column(Text, default="[]")


class ReportPackage(Base):
    """Kira' report package (Financials → Custom Reports): one period's report — its statements frozen when it was
    run or refreshed — kept as a draft until it's published, as a draft for the client's review (publishedAsDraft) or
    as the final report. `creation_method` "auto" marks the drafts Scheduled reports made. `activity` is the log
    Kira shows: Created the report, Last updated the report, Published a draft report, Published the final report."""

    __tablename__ = "report_packages"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    title: Mapped[str] = mapped_column(String(160))
    interval: Mapped[str] = mapped_column(String(10))  # month | quarter | year
    period_start: Mapped[date] = mapped_column(Date, index=True)
    period_end: Mapped[date] = mapped_column(Date, index=True)
    status: Mapped[str] = mapped_column(String(12), default="draft")  # draft | published
    published_as_draft: Mapped[bool] = mapped_column(Boolean, default=False)
    creation_method: Mapped[str] = mapped_column(String(10), default="manual")  # manual | auto
    kinds: Mapped[str] = mapped_column(Text, default="[]")  # JSON: profit_and_loss, balance_sheet, cash_flow
    snapshot: Mapped[str] = mapped_column(Text, default="{}")  # JSON: each statement as it was run
    author_name: Mapped[str] = mapped_column(String(160), default="")
    author_email: Mapped[str] = mapped_column(String(160), default="")
    prepared_by: Mapped[str] = mapped_column(String(160), default="")  # the firm keeping the books, when there is one
    activity: Mapped[str] = mapped_column(Text, default="[]")  # JSON: [{kind, who, at}]
    # Kira' report builder: cover options and the pages (sections of rows of components). See custom_reports.
    layout: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    draft_published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Thread(Base):
    """Kira' comment thread on something in the books (a report, a transaction, a category, …): its comments, who
    it's assigned to for a follow-up (a person, the client, or the firm), and whether it's resolved."""
    __tablename__ = "threads"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    object_kind: Mapped[str] = mapped_column(String(30), index=True)
    object_id: Mapped[str] = mapped_column(String(80), index=True)
    object_name: Mapped[str] = mapped_column(String(200), default="")
    link: Mapped[str] = mapped_column(String(300), default="")
    created_by_identity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_by_name: Mapped[str] = mapped_column(String(120), default="")
    assignee_kind: Mapped[str] = mapped_column(String(20), default="")  # "" | user | client | firm
    assignee_id: Mapped[str] = mapped_column(String(40), default="")
    assignee_name: Mapped[str] = mapped_column(String(160), default="")
    assigned_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    resolved_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ThreadComment(Base):
    __tablename__ = "thread_comments"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    thread_id: Mapped[str] = mapped_column(ForeignKey("threads.id", ondelete="CASCADE"), index=True)
    author_identity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    author_name: Mapped[str] = mapped_column(String(120), default="")
    author_email: Mapped[str] = mapped_column(String(160), default="")
    text: Mapped[str] = mapped_column(Text, default="")
    mentions: Mapped[str] = mapped_column(Text, default="[]")  # identity ids
    reactions: Mapped[str] = mapped_column(Text, default="{}")  # {reaction: [identity ids]}
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ThreadAttachment(Base):
    """A file attached to a comment in a thread (Kira' paperclip). Served as download only."""
    __tablename__ = "thread_attachments"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    comment_id: Mapped[str] = mapped_column(ForeignKey("thread_comments.id", ondelete="CASCADE"), index=True)
    filename: Mapped[str] = mapped_column(String(200))
    content_type: Mapped[str] = mapped_column(String(120), default="application/octet-stream")
    size: Mapped[int] = mapped_column(Integer, default=0)
    content: Mapped[bytes] = deferred(mapped_column(LargeBinary))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Schedule(Base):
    """Kira' Schedules (firm only): a fixed asset depreciated, or a prepaid expense recognised, in equal monthly
    amounts at each month-end. Its journal entries are posted with source "schedule" and ref_id = this id."""
    __tablename__ = "schedules"
    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[int] = mapped_column(Integer, default=1)
    name: Mapped[str] = mapped_column(String(200), default="")
    kind: Mapped[str] = mapped_column(String(30))  # fixed_asset | prepaid_expense
    specialization: Mapped[str] = mapped_column(String(60), default="")  # Computer, Insurance, …
    transaction_id: Mapped[int | None] = mapped_column(ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True, index=True)
    party_id: Mapped[int | None] = mapped_column(ForeignKey("parties.id"), nullable=True)
    asset_account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"))  # Computer Assets / Prepaid Insurance
    expense_account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)  # Fixed Assets Depreciation / Insurance
    contra_account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)  # Accumulated Depreciation - …
    amount_cents: Mapped[int] = mapped_column(Integer, default=0)
    purchased_on: Mapped[date] = mapped_column(Date)
    start_date: Mapped[date] = mapped_column(Date)  # placed into service / activated
    months: Mapped[int] = mapped_column(Integer, default=12)
    salvage_cents: Mapped[int] = mapped_column(Integer, default=0)
    # Kira' "Has Existing Depreciation": depreciation already booked elsewhere up to the cut-over date.
    existing_cents: Mapped[int] = mapped_column(Integer, default=0)
    cutover_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    disposed_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    proceeds_cents: Mapped[int] = mapped_column(Integer, default=0)
    gain_loss_account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    cash_account_id: Mapped[int | None] = mapped_column(ForeignKey("accounts.id"), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="{}")  # {"purchased": "", "service": "", "disposed": ""}
    activity: Mapped[str] = mapped_column(Text, default="[]")
    created_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ClosedPeriodRequest(Base):
    """Kira' locked-period proposals (Checklist → Locked Periods): a change someone without approval rights tried to
    make in a locked period (kind date|create|edit|delete|match|unmatch), kept as the original API call so approving
    replays it; edits carry field-by-field changes that can be approved or rejected one by one."""
    __tablename__ = "closed_period_requests"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    kind: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending|applied|rejected|canceled
    self_approved: Mapped[bool] = mapped_column(Boolean, default=False)
    author_identity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    author_name: Mapped[str] = mapped_column(String(120), default="")
    author_email: Mapped[str] = mapped_column(String(160), default="")
    reason: Mapped[str] = mapped_column(Text, default="")
    rejection_reason: Mapped[str] = mapped_column(Text, default="")
    method: Mapped[str] = mapped_column(String(10), default="POST")
    path: Mapped[str] = mapped_column(String(300), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    operation: Mapped[str] = mapped_column(String(80), default="")
    transaction_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    affected_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    summary: Mapped[str] = mapped_column(Text, default="{}")  # {party, amount, date, title}
    changes: Mapped[str] = mapped_column(Text, default="[]")  # [{id, kind, label, current, proposed, status, rejection_reason}]
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    resolved_by: Mapped[str] = mapped_column(String(120), default="")


class TransactionEmbedding(Base):
    """Persistent dense float32 semantic embeddings for transaction descriptors (Kira AGL vector store)."""
    __tablename__ = "transaction_embeddings"
    text_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    model: Mapped[str] = mapped_column(String(80), index=True)
    dims: Mapped[int] = mapped_column(Integer)
    vector_blob: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
