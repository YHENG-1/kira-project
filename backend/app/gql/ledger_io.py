"""The Ledger's import and export actions over GraphQL (Kira' Add Transaction ▾ and ⋮ menus).
Downloads (CSV, Financial Package) are plain GETs: /api/ledger/export.csv and /api/ledger/financial-package."""
from datetime import date
from typing import Optional

import strawberry
from graphql import GraphQLError
from strawberry.scalars import JSON
from strawberry.types import Info

from .. import bill_upload, ledger_export, ledger_import
from .common import db_of, request_of


@strawberry.type
class StatementImport:
    imported: int
    skipped_locked: int
    document_id: int
    account_name: str


@strawberry.type
class JournalImport:
    created: int
    entry_ids: list[int]


@strawberry.type
class VaultExport:
    document_id: int
    filename: str


@strawberry.type
class ImportTemplates:
    bank: str
    journal: str


def _refused(e: Exception) -> GraphQLError:
    return GraphQLError(str(e), extensions={"status": 400})


def _range(start: str, end: str) -> tuple[date, date]:
    try:
        s, e = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError:
        raise GraphQLError("Choose a period.", extensions={"status": 400}) from None
    if e < s:
        raise GraphQLError("The period's end is before its start.", extensions={"status": 400})
    return s, e


@strawberry.type
class LedgerIOQuery:
    @strawberry.field(description="The CSV templates the import dialogs link to.")
    def ledger_import_templates(self, info: Info) -> ImportTemplates:
        return ImportTemplates(bank=ledger_import.BANK_TEMPLATE, journal=ledger_import.JOURNAL_TEMPLATE)

    @strawberry.field(description="Import Journal Entry's preview: the entries a CSV would book, with any problems.")
    def journal_import_preview(self, info: Info, csv_text: str) -> JSON:
        try:
            return ledger_import.journal_preview(db_of(info), csv_text)
        except ledger_import.ImportRefused as e:
            raise _refused(e) from None


@strawberry.type
class LedgerIOMutation:
    @strawberry.mutation(description="Import Bank Transactions…: a statement (PDF, JPG, PNG) or CSV into a bank or card category.")
    def import_bank_statement(self, info: Info, account_id: int, filename: str, file_base64: str) -> StatementImport:
        db = db_of(info)
        try:
            out = ledger_import.import_statement(db, account_id, filename, bill_upload.decode(file_base64), request_of(info).state.user.name)
        except (ledger_import.ImportRefused, bill_upload.BillRefused) as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return StatementImport(**out)

    @strawberry.mutation(description="Import Journal Entry: book every entry in the CSV (all or none).")
    def import_journal_entries(self, info: Info, csv_text: str) -> JournalImport:
        db = db_of(info)
        try:
            out = ledger_import.journal_import(db, csv_text, request_of(info).state.user.name)
        except ledger_import.ImportRefused as e:
            db.rollback()
            raise _refused(e) from None
        db.commit()
        return JournalImport(**out)

    @strawberry.mutation(description="Export CSV to Vault: the period's ledger saved as a CSV in the Vault.")
    def export_ledger_to_vault(self, info: Info, start: str, end: str, account_id: Optional[int] = None) -> VaultExport:
        db = db_of(info)
        s, e = _range(start, end)
        try:
            doc = ledger_export.export_to_vault(db, s, e, request_of(info).state.user.name, account_id)
        except ValueError as exc:
            raise GraphQLError(str(exc)) from None
        db.commit()
        return VaultExport(document_id=doc.id, filename=doc.filename)
