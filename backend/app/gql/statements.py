"""Reconciliations and the document vault, plus the names Ask Kira can refer to.

Files travel as base64 text inside the request, as they did before. Downloads (a vault file,
a statement page image, the reconciliation report PDF) stay plain links under /api, because a
browser fetches those directly rather than through a query.
"""
import strawberry
from strawberry.scalars import JSON
from strawberry.types import Info

from .. import live
from . import types as t
from .common import build, build_list, db_of, request_of, rest


@strawberry.input(description="A bank statement: CSV text, or a PDF, PNG or JPEG as base64.")
class StatementFileInput:
    filename: str = "statement.csv"
    csv_text: str = ""
    file_base64: str | None = None


@strawberry.input(description="What the statement says. Only the closing balance is needed to finalize.")
class StatementFiguresInput:
    closing: float | None = None
    opening: float | None = None
    deposits: float | None = None
    withdrawals: float | None = None


@strawberry.type
class StatementAdded:
    months: list[str] = strawberry.field(description="The months the statement covered.")
    reconciliation: t.Reconciliation = strawberry.field(description="The last of those months.")


_MONTHS = "January February March April May June July August September October November December".split()


def _month(key: str) -> str:
    """2026-10 as October 2026."""
    year, month = key.split("-")
    return f"{_MONTHS[int(month) - 1]} {year}"


def _user(info: Info):
    return request_of(info).state.user


def _reconciled(run: live.Workflow, rec: dict) -> None:
    """Tells everyone else a statement has been reconciled, and how it came out."""
    name, month = rec["account"]["name"], rec["month"]
    target = f"/reconciliation/{rec['account']['id']}/{month}"
    if rec.get("balanced"):
        run.finish("Balanced", f"Kira reconciled {name} for {_month(month)}.", target)
    else:
        run.finish("OutOfBalance", f"Kira drafted the {name} reconciliation for {_month(month)}, but it is out of balance.", target, kind="Warning")


def _file(value: StatementFileInput):
    return rest().StatementFile(filename=value.filename, csv_text=value.csv_text, file_base64=value.file_base64)


def _filed(run: live.Workflow, doc: dict) -> None:
    """Reports what became of a file put in the vault: reconciled, refused, or just kept."""
    status, months = doc.get("status"), doc.get("months") or []
    if status == "matched" and doc.get("account") and months:
        name = doc["account"]["name"]
        run.finish("Reconciled", f"Kira reconciled {name} for {_month(months[-1])} from {doc['filename']}.", f"/reconciliation/{doc['account']['id']}/{months[-1]}")
    elif status == "refused":
        run.finish("Refused", f"Kira could not reconcile {doc['filename']}: {doc.get('note') or 'it was refused'}", "/vault", kind="Warning")
    else:
        run.finish("NeedsAccount" if status == "needs_account" else "Stored")


@strawberry.type
class StatementsQuery:
    @strawberry.field(description="Every bank and card account, with the state of each month's reconciliation.")
    def reconciliations(self, info: Info) -> t.ReconciliationOverview:
        return build(t.ReconciliationOverview, rest().get_reconciliations(db=db_of(info)))

    @strawberry.field(description="One account's reconciliation for a month (YYYY-MM).")
    def reconciliation(self, info: Info, account_id: int, month: str) -> t.Reconciliation:
        return build(t.Reconciliation, rest().get_reconciliation(account_id, month, db=db_of(info)))

    @strawberry.field(description="Documents kept in the vault, newest first.")
    def vault(self, info: Info) -> list[t.VaultDocument]:
        return build_list(t.VaultDocument, rest().get_vault(db=db_of(info)))

    @strawberry.field(description="Everything Ask Kira can refer to by name: categories, parties, recent transactions and so on.")
    def entities(self, info: Info) -> JSON:
        return rest().get_object_entities(db=db_of(info))


@strawberry.type
class StatementsMutation:
    @strawberry.mutation(description="Reconciles a statement against the month it covers.")
    def add_statement(self, info: Info, account_id: int, file: StatementFileInput) -> StatementAdded:
        with live.Workflow("StatementReconciliation", by=_user(info)) as run:
            data = rest().add_statement_for_its_month(account_id, _file(file), request_of(info), db=db_of(info))
            _reconciled(run, data)
        return StatementAdded(months=data["months"], reconciliation=build(t.Reconciliation, data))

    @strawberry.mutation(description="Reconciles a statement against a given month.")
    def add_reconciliation_statement(self, info: Info, account_id: int, month: str, file: StatementFileInput) -> t.Reconciliation:
        with live.Workflow("StatementReconciliation", by=_user(info)) as run:
            data = rest().add_reconciliation_statement(account_id, month, _file(file), request_of(info), db=db_of(info))
            _reconciled(run, data)
        return build(t.Reconciliation, data)

    @strawberry.mutation(description="Saves the statement's figures as a draft.")
    def save_reconciliation(self, info: Info, account_id: int, month: str, figures: StatementFiguresInput) -> t.Reconciliation:
        body = rest().StatementFigures(closing=figures.closing, opening=figures.opening, deposits=figures.deposits, withdrawals=figures.withdrawals)
        return build(t.Reconciliation, rest().save_reconciliation(account_id, month, body, request_of(info), db=db_of(info)))

    @strawberry.mutation
    def finalize_reconciliation(self, info: Info, account_id: int, month: str) -> t.Reconciliation:
        user = _user(info)
        with live.Workflow("ReconciliationFinalize", by=user) as run:
            data = rest().finalize_reconciliation(account_id, month, request_of(info), db=db_of(info))
            run.finish(
                "Finalized",
                f"{user.name} finalized the {data['account']['name']} reconciliation for {_month(data['month'])}.",
                f"/reconciliation/{account_id}/{data['month']}",
            )
        return build(t.Reconciliation, data)

    @strawberry.mutation
    def discard_reconciliation(self, info: Info, account_id: int, month: str) -> t.Reconciliation:
        return build(t.Reconciliation, rest().discard_reconciliation(account_id, month, db=db_of(info)))

    @strawberry.mutation
    def comment_on_reconciliation(self, info: Info, account_id: int, month: str, text: str) -> t.Reconciliation:
        body = rest().ReconciliationComment(text=text)
        return build(t.Reconciliation, rest().comment_on_reconciliation(account_id, month, body, request_of(info), db=db_of(info)))

    @strawberry.mutation(description="Dismisses a statement line that has no match in the books, or brings it back.")
    def set_reconciliation_flag(self, info: Info, account_id: int, month: str, index: int, dismissed: bool) -> t.Reconciliation:
        body = rest().FlagUpdate(dismissed=dismissed)
        return build(t.Reconciliation, rest().update_reconciliation_flag(account_id, month, index, body, db=db_of(info)))

    @strawberry.mutation(description="Stores a file. A statement that names its account is reconciled straight away.")
    def upload_to_vault(self, info: Info, filename: str, file_base64: str) -> t.VaultDocument:
        body = rest().VaultUpload(filename=filename, file_base64=file_base64)
        with live.Workflow("DocumentIntake", by=_user(info)) as run:
            doc = rest().upload_to_vault(body, request_of(info), db=db_of(info))
            _filed(run, doc)
        return build(t.VaultDocument, doc)

    @strawberry.mutation(description="Attach a document (base64) to a transaction; it is kept in the Vault, linked to it.")
    def attach_transaction_document(self, info: Info, transaction_id: int, filename: str, file_base64: str) -> t.VaultDocument:
        import base64 as _b64

        from .. import reconcile as _reconcile, vault as _vault

        db = db_of(info)
        try:
            data = _b64.b64decode(file_base64, validate=True)
        except ValueError:
            raise _reconcile.ReconciliationRefused("That file couldn't be read.") from None
        doc = _vault.attach(db, transaction_id, filename, data, request_of(info).state.user.name)
        db.commit()
        return build(t.VaultDocument, _vault.serialize(db, doc))

    @strawberry.mutation(description="Says which account a stored statement belongs to.")
    def assign_vault_account(self, info: Info, id: int, account_id: int) -> t.VaultDocument:
        body = rest().VaultAssignment(account_id=account_id)
        with live.Workflow("DocumentIntake", by=_user(info)) as run:
            doc = rest().assign_vault_account(id, body, request_of(info), db=db_of(info))
            _filed(run, doc)
        return build(t.VaultDocument, doc)

    @strawberry.mutation(description="Update filename or note on a stored Vault document.")
    def update_vault_document(
        self,
        info: Info,
        id: int,
        filename: str | None = None,
        note: str | None = None,
    ) -> t.VaultDocument:
        from .. import vault as _vault

        db = db_of(info)
        doc = _vault.update_document(db, id, filename=filename, note=note)
        db.commit()
        return build(t.VaultDocument, _vault.serialize(db, doc))

    @strawberry.mutation(description="Link or unlink an existing Vault document to a transaction or bill.")
    def link_vault_document(
        self,
        info: Info,
        id: int,
        transaction_id: int | None = None,
        bill_id: int | None = None,
        unlink_transaction: bool = False,
        unlink_bill: bool = False,
    ) -> t.VaultDocument:
        from .. import vault as _vault

        db = db_of(info)
        doc = _vault.link_document(
            db,
            id,
            transaction_id=transaction_id,
            bill_id=bill_id,
            unlink_transaction=unlink_transaction,
            unlink_bill=unlink_bill,
            user_name=request_of(info).state.user.name,
        )
        db.commit()
        return build(t.VaultDocument, _vault.serialize(db, doc))

    @strawberry.mutation
    def delete_vault_file(self, info: Info, id: int) -> int:
        return rest().delete_vault_file(id, db=db_of(info))["deleted"]
