"""Connections over GraphQL: the RHB Bank feed (Kira' My Connections / Banks & Cards).

The RHB User Name and Password go straight to Windows Credential Manager; no query ever returns them.
Connecting, syncing and disconnecting are for admins; everyone signed in can see the connection.
"""
import json
from datetime import date

import strawberry
from graphql import GraphQLError
from sqlalchemy import select
from strawberry.types import Info

from ..banks import rhb, rhb_config
from ..db import utcnow
from ..models import BankConnection
from .common import db_of, request_of


@strawberry.type
class ConnectionAccount:
    name: str
    type: str
    account_id: int | None
    account_name: str


@strawberry.type
class ConnectionEvent:
    kind: str
    by: str
    at: str
    text: str


@strawberry.type(description="A live bank feed.")
class BankConnectionType:
    id: int
    institution: str
    name: str
    domain: str
    status: str = strawberry.field(description="connecting | active | error | disconnected")
    message: str
    username_hint: str
    has_credentials: bool
    created_by: str
    created_at: str
    last_synced_at: str | None
    last_imported: int
    accounts: list[ConnectionAccount]
    activity: list[ConnectionEvent]


@strawberry.type
class ConnectionJobResult:
    account: str
    captured: int
    new: int
    skipped_locked: int


@strawberry.type(description="The connection job running now (or the last one).")
class ConnectionJob:
    kind: str
    connection_id: int | None
    state: str = strawberry.field(description="idle | running | done | error | cancelled")
    phase: str = strawberry.field(description="opening | signing_in | waiting_approval | waiting_login | waiting_account | capturing | finished")
    message: str
    log: list[str]
    busy: bool
    needs_teaching: bool
    results: list[ConnectionJobResult]


@strawberry.type(description="A bank Kira can connect to (Kira lists 12,000+; Kira connects to RHB Bank).")
class Institution:
    key: str
    name: str
    domain: str
    message: str
    forgot_url: str


def _refused(message: str, status: int = 400) -> GraphQLError:
    return GraphQLError(message, extensions={"status": status})


def _admin(info: Info) -> str:
    user = request_of(info).state.user
    if getattr(user, "role", "") != "admin":
        raise _refused("Only an admin can manage bank connections.", 403)
    return user.name


def _out(db, c: BankConnection) -> BankConnectionType:
    from ..models import Account

    accts = []
    for a in json.loads(c.accounts or "[]"):
        acct = db.get(Account, a.get("account_id") or 0)
        accts.append(ConnectionAccount(name=a["name"], type=a["type"], account_id=a.get("account_id"), account_name=acct.name if acct else ""))
    if not accts:
        accts = [ConnectionAccount(name=a["name"], type=a["type"], account_id=None, account_name="") for a in rhb.route_accounts()]
    return BankConnectionType(
        id=c.id, institution=c.institution, name=c.name, domain=rhb.DOMAIN, status=c.status, message=c.message or "",
        username_hint=c.username_hint or "", has_credentials=rhb.has_credentials(), created_by=c.created_by or "",
        created_at=c.created_at.isoformat() if c.created_at else "",
        last_synced_at=c.last_synced_at.isoformat() if c.last_synced_at else None, last_imported=c.last_imported or 0,
        accounts=accts, activity=[ConnectionEvent(**{k: e.get(k, "") for k in ("kind", "by", "at", "text")}) for e in json.loads(c.activity or "[]")][::-1],
    )


def _job() -> ConnectionJob:
    s = rhb.JOB.snapshot()
    return ConnectionJob(
        kind=s["kind"], connection_id=s["connection_id"], state=s["state"], phase=s["phase"], message=s["message"],
        log=s["log"][-40:], busy=s["busy"], needs_teaching=s["needs_teaching"],
        results=[ConnectionJobResult(account=r["account"], captured=r["captured"], new=r["new"], skipped_locked=r.get("skipped_locked", 0)) for r in s["results"]],
    )


def _current(db) -> BankConnection | None:
    return db.scalar(select(BankConnection).where(BankConnection.institution == rhb.INSTITUTION, BankConnection.status != "disconnected").order_by(BankConnection.id.desc()))


def _log(c: BankConnection, by: str, kind: str, text: str) -> None:
    events = json.loads(c.activity or "[]")
    events.append({"kind": kind, "by": by, "at": utcnow().isoformat(), "text": text})
    c.activity = json.dumps(events[-50:])


@strawberry.type
class ConnectionsQuery:
    @strawberry.field(description="Your bank connections (My Connections).")
    def bank_connections(self, info: Info) -> list[BankConnectionType]:
        db = db_of(info)
        rows = db.scalars(select(BankConnection).where(BankConnection.status != "disconnected").order_by(BankConnection.id))
        return [_out(db, c) for c in rows]

    @strawberry.field(description="Banks Kira can connect to.")
    def institutions(self, info: Info) -> list[Institution]:
        return [Institution(key=rhb.INSTITUTION, name=rhb.NAME, domain=rhb.DOMAIN, message="Please enter your User Name and Password required for login.",
                            forgot_url=rhb_config.FORGOT_URL)]

    @strawberry.field(description="The connection job running now, for the progress screen.")
    def connection_job(self, info: Info) -> ConnectionJob:
        return _job()


@strawberry.type
class ConnectionsMutation:
    @strawberry.mutation(description="Connect RHB Bank: the sign-in is saved to Windows Credential Manager and the first sync starts (approve it in RHB Secure Plus).")
    def connect_bank(self, info: Info, institution: str, username: str, password: str, since: str | None = None) -> BankConnectionType:
        by = _admin(info)
        if institution != rhb.INSTITUTION:
            raise _refused("Kira connects to RHB Bank only.")
        if rhb.JOB.busy:
            raise _refused("RHB Bank is already connecting. Wait for it to finish.", 409)
        try:
            when = date.fromisoformat(since) if since else None
            rhb.save_credentials(username, password)
        except ValueError as e:
            raise _refused(str(e)) from None
        except Exception:
            raise _refused("Windows Credential Manager couldn't save the sign-in.", 500) from None
        db = db_of(info)
        c = _current(db)
        if c is None:
            c = BankConnection(institution=rhb.INSTITUTION, name=rhb.NAME, created_by=by, created_at=utcnow())
            db.add(c)
        c.status, c.message, c.username_hint = "connecting", "", rhb.username_hint()
        _log(c, by, "connected", "Saved the RHB sign-in")
        db.commit()
        rhb.JOB.start("connect", c.id, by, when)
        return _out(db, c)

    @strawberry.mutation(description="Sync now: sign in again (approve it in RHB Secure Plus) and bring in new transactions.")
    def sync_bank_connection(self, info: Info, id: int, since: str | None = None) -> BankConnectionType:
        by = _admin(info)
        db = db_of(info)
        c = db.get(BankConnection, id)
        if c is None or c.status == "disconnected":
            raise _refused("That connection no longer exists.", 404)
        if not rhb.has_credentials():
            raise _refused("Your RHB sign-in isn't saved. Update the credentials first.")
        if rhb.JOB.busy:
            raise _refused("RHB Bank is already syncing.", 409)
        try:
            when = date.fromisoformat(since) if since else None
        except ValueError:
            raise _refused("That date couldn't be read.") from None
        c.message = ""
        db.commit()
        rhb.JOB.start("sync", c.id, by, when)
        return _out(db, c)

    @strawberry.mutation(description="Update the RHB User Name and Password kept in Windows Credential Manager.")
    def update_bank_credentials(self, info: Info, id: int, username: str, password: str) -> BankConnectionType:
        by = _admin(info)
        db = db_of(info)
        c = db.get(BankConnection, id)
        if c is None or c.status == "disconnected":
            raise _refused("That connection no longer exists.", 404)
        try:
            rhb.save_credentials(username, password)
        except ValueError as e:
            raise _refused(str(e)) from None
        c.username_hint = rhb.username_hint()
        _log(c, by, "credentials", "Updated the RHB sign-in")
        db.commit()
        return _out(db, c)

    @strawberry.mutation(description="Disconnect: the sign-in is removed from Windows Credential Manager. Transactions already booked stay.")
    def disconnect_bank(self, info: Info, id: int) -> bool:
        by = _admin(info)
        db = db_of(info)
        c = db.get(BankConnection, id)
        if c is None:
            raise _refused("That connection no longer exists.", 404)
        if rhb.JOB.busy and rhb.JOB.connection_id == id:
            rhb.JOB.cancel()
        rhb.clear_credentials()
        c.status, c.username_hint = "disconnected", ""
        _log(c, by, "disconnected", "Disconnected RHB Bank")
        db.commit()
        return True

    @strawberry.mutation(description="Stop the connection job (closes the RHB window).")
    def cancel_connection_job(self, info: Info) -> ConnectionJob:
        _admin(info)
        rhb.JOB.cancel()
        return _job()

    @strawberry.mutation(description="Answer the teaching steps: login_done, account (with name + type), finish.")
    def connection_signal(self, info: Info, name: str, account_name: str | None = None, account_type: str | None = None) -> ConnectionJob:
        _admin(info)
        try:
            rhb.JOB.signal(name, {"name": account_name or "", "type": account_type or ""} if name == "account" else None)
        except rhb.Refused as e:
            raise _refused(str(e)) from None
        return _job()
