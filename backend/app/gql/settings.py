"""Settings: the company's own details, its fiscal year and number format, who approves
bills, the profile shown on invoices, and which categories bills and invoices post to.

Anyone signed in can read them (the whole app is formatted by them); only an admin can change them.
"""
import strawberry
from graphql import GraphQLError
from strawberry.types import Info

from .. import auth, live, settings
from .common import db_of, given, request_of


@strawberry.type
class Entity:
    name: str
    website: str
    logo: str = strawberry.field(description="A small image as a data: URL, or empty.")
    slug: str


@strawberry.type
class Person:
    id: int
    name: str
    email: str


@strawberry.type(description="How the company appears on its invoices.")
class InvoiceProfile:
    company_name: str
    email: str
    logo: str
    address_line_1: str
    address_line_2: str
    city: str
    state: str
    zip_code: str


@strawberry.type(description="The categories an invoice posts to (Kira' rows: Clearing Account, Accounts Receivable, Income, Sales Discounts, Fees; and a Cash Account).")
class InvoiceLedger:
    clearing_id: int | None
    receivable_id: int | None
    income_id: int | None
    discounts_id: int | None
    fees_id: int | None
    cash_id: int | None
    connected: bool = strawberry.field(description="True once every row has a category (Kira: Connected; else Partially Connected).")


@strawberry.type(description="The categories a bill posts to (Kira' rows: Accounts Payable, Uncategorized Expenses, Fees, Clearing Account; and a Cash Account).")
class BillLedger:
    payable_id: int | None
    expense_id: int | None
    fees_id: int | None
    clearing_id: int | None
    cash_id: int | None
    connected: bool


@strawberry.type
class Settings:
    entity: Entity
    fiscal_year_start: int = strawberry.field(description="The month the financial year begins, 1 (January) to 12.")
    negative_numbers: str = strawberry.field(description="default, minus or parentheses.")
    inherited_negative_numbers: str = strawberry.field(
        description="What 'default' shows: the accounting firm's (or the organization's) format, minus or parentheses."
    )
    bill_approver: Person | None
    invoice_profile: InvoiceProfile | None
    invoice_ledger: InvoiceLedger
    bill_ledger: BillLedger
    invoice_number_start: str = strawberry.field(description="Auto-Number Invoices: the starting invoice number.")
    business_verified: bool
    bill_payments_enabled: bool
    online_payments_enabled: bool


@strawberry.input
class EntityInput:
    name: str | None = strawberry.UNSET
    website: str | None = strawberry.UNSET
    logo: str | None = strawberry.UNSET


@strawberry.input
class InvoiceProfileInput:
    company_name: str
    email: str
    logo: str = ""
    address_line_1: str = ""
    address_line_2: str = ""
    city: str = ""
    state: str = ""
    zip_code: str = ""


@strawberry.input
class InvoiceLedgerInput:
    clearing_id: int | None = strawberry.UNSET
    receivable_id: int | None = strawberry.UNSET
    income_id: int | None = strawberry.UNSET
    discounts_id: int | None = strawberry.UNSET
    fees_id: int | None = strawberry.UNSET
    cash_id: int | None = strawberry.UNSET


@strawberry.input
class BillLedgerInput:
    payable_id: int | None = strawberry.UNSET
    expense_id: int | None = strawberry.UNSET
    fees_id: int | None = strawberry.UNSET
    clearing_id: int | None = strawberry.UNSET
    cash_id: int | None = strawberry.UNSET


@strawberry.input(description="Only the settings given are changed.")
class SettingsInput:
    entity: EntityInput | None = strawberry.UNSET
    fiscal_year_start: int | None = strawberry.UNSET
    negative_numbers: str | None = strawberry.UNSET
    bill_approver_id: int | None = strawberry.UNSET
    invoice_profile: InvoiceProfileInput | None = strawberry.UNSET
    invoice_ledger: InvoiceLedgerInput | None = strawberry.UNSET
    bill_ledger: BillLedgerInput | None = strawberry.UNSET
    invoice_number_start: str | None = strawberry.UNSET


def _settings(data: dict) -> Settings:
    return Settings(
        entity=Entity(**data["entity"]),
        fiscal_year_start=data["fiscal_year_start"],
        negative_numbers=data["negative_numbers"],
        inherited_negative_numbers=data["inherited_negative_numbers"],
        bill_approver=Person(**data["bill_approver"]) if data["bill_approver"] else None,
        invoice_profile=InvoiceProfile(**data["invoice_profile"]) if data["invoice_profile"] else None,
        invoice_ledger=InvoiceLedger(**data["invoice_ledger"]),
        bill_ledger=BillLedger(**data["bill_ledger"]),
        invoice_number_start=data["invoice_number_start"],
        business_verified=data["business_verified"],
        bill_payments_enabled=data["bill_payments_enabled"],
        online_payments_enabled=data["online_payments_enabled"],
    )


def _slug(info: Info) -> str:
    """The business's own slug (its /@slug), from the request that asked."""
    return info.context.get("legal_entity") or getattr(request_of(info).state, "legal_entity", "") or ""


@strawberry.type
class SettingsQuery:
    @strawberry.field
    def settings(self, info: Info) -> Settings:
        return _settings(settings.read(db_of(info), _slug(info)))

    @strawberry.field(description="The Invoice Profile invoices are sent from (the company's name until one is saved).")
    def invoice_profile(self, info: Info) -> InvoiceProfile:
        return InvoiceProfile(**settings.invoice_profile(db_of(info)))


@strawberry.type
class SettingsMutation:
    @strawberry.mutation(description="Changes the settings given, and returns them all. Admins only.")
    def update_settings(self, info: Info, input: SettingsInput) -> Settings:
        auth.require_admin(request_of(info))
        try:
            data = settings.update(db_of(info), given(input), _slug(info))
        except settings.SettingRefused as refusal:
            db_of(info).rollback()
            raise GraphQLError(str(refusal), extensions={"status": 400}) from None
        # The business list (switcher, sign-in) shows the new name too.
        if "entity" in given(input) and (given(input)["entity"] or {}).get("name"):
            from .. import platform

            with platform.PlatformSessionLocal() as pdb:
                row = pdb.scalar(platform.select(platform.LegalEntity).where(platform.LegalEntity.slug == _slug(info)))
                if row:
                    row.name = data["entity"]["name"]
                    pdb.commit()
        # Other open browsers pick up the new name, number format and fiscal year.
        live.workflow_event(live._id(), "SettingsChanged", "Completed", "Saved")
        return _settings(data)

    @strawberry.mutation(description="Saves the Invoice Profile (Kira' modal on the invoice). Anyone signed in.")
    def save_invoice_profile(self, info: Info, input: InvoiceProfileInput) -> InvoiceProfile:
        db = db_of(info)
        try:
            data = settings.save_invoice_profile(db, given(input))
        except settings.SettingRefused as refusal:
            db.rollback()
            raise GraphQLError(str(refusal), extensions={"status": 400}) from None
        return InvoiceProfile(**data)
