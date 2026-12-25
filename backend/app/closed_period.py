"""Kira' locked periods and their proposals (ClosedPeriodRequests; read from Kira' code and its Checklist →
Locked Periods page, 2026-11-21).

- Approvers (Kira: ApprovalQueue Update — firm accountants and admins; in Kira the books' admins) change a locked
  period directly once they confirm ("Edit locked period transaction?" → Continue editing): the app repeats the call
  with the header `x-kira-locked-period: approve`, the lock guard lets it through, and a self-approved request is
  recorded. Pending proposals on that transaction are rejected ("All pending proposals for this transaction will be
  rejected.").
- Anyone else's change becomes a proposal: the original API call is kept (so approving replays it exactly), with the
  transaction's field-by-field changes for an edit. Moving the lock date is proposed the same way.
- An approver approves (optionally rejecting some fields of an edit) or rejects with a reason; the author can cancel.
  Unlocking the books approves the pending proposals in the reopened range.
"""
from __future__ import annotations

import json
from typing import Any
import re
import uuid
from datetime import date, datetime, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import platform
from .db import get_db, session_for
from .models import Account, ClosedPeriodRequest, Dimension, JournalEntry, Party, Transaction
from .periods import books_locked_through, lock_override, long_date, set_books_locked_through

router = APIRouter(prefix="/api/closed-period-requests", tags=["closed-period"])
OVERRIDE_HEADER = "x-kira-locked-period"
REPLAY_HEADER = "x-kira-replay"

EDIT_OPS = {"UpdateTransaction", "UpdateTransactions", "SplitTransaction", "UpdateJournalLine", "ReplaceJournalEntry",
            "ConfirmTransactions", "ApplyRule", "UpdateBill", "UpdateInvoice"}
CREATE_OPS = {"CreateTransaction", "CreateJournalEntry", "DuplicateTransaction", "DuplicateJournalEntry",
              "ImportTransactionsCsv", "ReverseTransaction", "ReverseJournalEntry", "CreateBill", "CreateInvoice", "PayBill", "PayInvoice"}
DELETE_OPS = {"DeleteTransaction", "DeleteJournalEntry", "DeleteBill", "DeleteInvoice", "VoidBill", "VoidInvoice"}
LABELS = {"date": "Lock date proposal", "create": "Create proposal", "delete": "Delete proposal", "edit": "Edit proposal",
          "match": "Match proposal", "unmatch": "Unmatch proposal"}
HEADINGS = {"date": "Date change proposal", "create": "New transaction", "delete": "Delete proposal", "edit": "Change proposal",
            "match": "Match proposal", "unmatch": "Unmatch proposal"}


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def is_approver(request: Request) -> bool:
    user = getattr(request.state, "user", None)
    return bool(user is not None and getattr(user, "role", "") == "admin")


def _who(request: Request) -> tuple[int | None, str, str]:
    ident = getattr(request.state, "identity", None)
    user = getattr(request.state, "user", None)
    if ident is not None:
        name = " ".join(x for x in (ident.first_name, ident.last_name) if x) or ident.email
        return ident.id, name, ident.email
    return None, getattr(user, "name", "") or "Someone", getattr(user, "email", "") or ""


# ---- what a call is -----------------------------------------------------------------------------------------------

def describe(method: str, path: str, body: str) -> dict:
    """The kind of change an API call makes, its GraphQL operation and the transaction it's about."""
    op, variables, kind, txn = "", {}, "edit", None
    if path.rstrip("/") == "/api/graphql":
        try:
            payload = json.loads(body or "{}")
        except ValueError:
            payload = {}
        query = payload.get("query") or ""
        m = re.search(r"mutation\s+([A-Za-z0-9_]+)", query)
        op = m.group(1) if m else ""
        variables = payload.get("variables") or {}
        if op in CREATE_OPS:
            kind = "create"
        elif op in DELETE_OPS:
            kind = "delete"
        elif op == "MatchTransactions":
            kind = "match"
        elif op == "UnmatchTransaction":
            kind = "unmatch"
        tid = variables.get("id") or variables.get("transaction_id")
        if isinstance(tid, (int, str)) and str(tid).isdigit() and op.endswith(("Transaction", "Transactions")):
            txn = int(tid)
        ids = variables.get("ids") or variables.get("transaction_ids")
        if txn is None and isinstance(ids, list) and ids and str(ids[0]).isdigit():
            txn = int(ids[0])
    else:
        kind = {"DELETE": "delete", "POST": "create"}.get(method.upper(), "edit")
        if "/unmatch" in path:
            kind = "unmatch"
        elif "/match" in path:
            kind = "match"
        m = re.search(r"/api/transactions/(\d+)", path)
        if m:
            txn = int(m.group(1))
            if kind == "create" and not path.rstrip("/").endswith("/transactions"):
                kind = "edit"
        try:
            variables = json.loads(body or "{}")
        except ValueError:
            variables = {}
    return {"op": op, "variables": variables if isinstance(variables, dict) else {}, "kind": kind, "transaction_id": txn}


def _name(db: Session, model, id_) -> str | None:
    if id_ in (None, "", 0):
        return None
    row = db.get(model, int(id_)) if str(id_).isdigit() else None
    return getattr(row, "name", None) if row is not None else str(id_)


FIELD_KINDS = [
    ("category_account_id", "UpdateCategory", "Category", Account),
    ("party_id", "UpdateParty", "Party", Party),
    ("department_id", "UpdateDepartment", "Department", Dimension),
    ("location_id", "UpdateLocation", "Location", Dimension),
    ("description", "UpdateExternalDescription", "Description", None),
    ("reference", "UpdateReferenceNumber", "Reference Number", None),
    ("date", "UpdateTimestamp", "Date", None),
    ("amount", "UpdateAmount", "Amount", None),
    ("memo", "UpdateMemo", "Memo", None),
]


def diffs(db: Session, txn: Transaction | None, fields: dict) -> list[dict]:
    """Kira' ClosedPeriodTransactionChangeDiff: one change per field the call would alter."""
    out = []
    if txn is None:
        return out
    current = {
        "category_account_id": txn.category_account_id, "party_id": txn.party_id, "department_id": txn.department_id,
        "location_id": txn.location_id, "description": txn.description or txn.raw_description, "reference": txn.reference,
        "date": txn.date.isoformat(), "amount": txn.amount_cents / 100, "memo": txn.memo,
    }
    if "party_name" in fields and "party_id" not in fields:
        fields = {**fields, "party_id": fields["party_name"]}
    for key, kind, label, model in FIELD_KINDS:
        if key not in fields:
            continue
        new, old = fields[key], current[key]
        if key == "amount" and new is not None:
            try:
                new = float(new)
            except (TypeError, ValueError):
                pass
        if str(new or "") == str(old or ""):
            continue
        show_old = _name(db, model, old) if model else old
        show_new = (_name(db, model, new) if (model and str(new).isdigit()) else new) if new not in (None, "") else None
        out.append({"id": uuid.uuid4().hex[:12], "kind": kind, "field": key, "label": label,
                    "current": show_old, "proposed": show_new, "status": "pending", "rejection_reason": ""})
    return out


def _summary(db: Session, txn: Transaction | None, info: dict) -> dict:
    if txn is not None:
        return {"title": (txn.party.name if txn.party else None) or txn.description or txn.raw_description,
                "party": txn.party.name if txn.party else None, "amount": txn.amount_cents / 100, "date": txn.date.isoformat(),
                "description": txn.description or txn.raw_description}
    v = info.get("variables") or {}
    inp = v.get("input") if isinstance(v.get("input"), dict) else v
    return {"title": (inp or {}).get("description") or (inp or {}).get("memo") or info.get("op") or "Transaction",
            "amount": (inp or {}).get("amount"), "date": (inp or {}).get("date")}


def record(db: Session, request: Request, *, method: str, path: str, body: str, reason: str = "", self_approved: bool,
           locked_date: date | None = None) -> ClosedPeriodRequest:
    info = describe(method, path, body)
    txn = db.get(Transaction, info["transaction_id"]) if info["transaction_id"] else None
    fields = {}
    if info["kind"] == "edit":
        v = info["variables"]
        fields = v.get("input") if isinstance(v.get("input"), dict) else v
    who = _who(request)
    req = ClosedPeriodRequest(
        id=uuid.uuid4().hex, kind=info["kind"], status="applied" if self_approved else "pending", self_approved=self_approved,
        author_identity=who[0], author_name=who[1], author_email=who[2], reason=reason[:2000], method=method.upper(),
        path=path[:300], body=body, operation=info["op"], transaction_id=txn.id if txn else info["transaction_id"],
        affected_date=locked_date or (txn.date if txn else None), summary=json.dumps(_summary(db, txn, info)),
        changes=json.dumps(diffs(db, txn, fields or {})), resolved_at=_now() if self_approved else None,
        resolved_by=who[1] if self_approved else "",
    )
    db.add(req)
    return req


def reject_pending_on(db: Session, txn_id: int | None, by: str) -> int:
    if not txn_id:
        return 0
    rows = db.scalars(select(ClosedPeriodRequest).where(ClosedPeriodRequest.transaction_id == txn_id,
                                                        ClosedPeriodRequest.status == "pending")).all()
    for r in rows:
        r.status, r.resolved_at, r.resolved_by = "rejected", _now(), by
        r.rejection_reason = "An approver changed this transaction directly."
    return len(rows)


# ---- the middleware: approvers' confirmed changes ------------------------------------------------------------------

async def approver_override(request: Request, call_next):
    """`x-kira-locked-period: approve` from an approver lets one call change a locked period; it's recorded as a
    self-approved request (unless it's a proposal being replayed), and that transaction's pending proposals end."""
    if request.headers.get(OVERRIDE_HEADER) != "approve" or not request.url.path.startswith("/api/"):
        return await call_next(request)
    if not is_approver(request):
        from fastapi.responses import JSONResponse
        return JSONResponse(status_code=403, content={"detail": "Only approvers can change a locked period.", "code": "not_approver"})
    body = (await request.body()).decode("utf-8", "replace")
    token = lock_override.set(True)
    try:
        response = await call_next(request)
    finally:
        lock_override.reset(token)
    if response.status_code < 400 and not request.headers.get(REPLAY_HEADER):
        slug = getattr(request.state, "legal_entity", "") or ""
        if slug:
            with session_for(slug) as db:
                r = record(db, request, method=request.method, path=request.url.path, body=body, self_approved=True)
                reject_pending_on(db, r.transaction_id, r.resolved_by)
                db.commit()
    return response


# ---- the API ------------------------------------------------------------------------------------------------------

def _out(r: ClosedPeriodRequest, viewer_id: int | None = None) -> dict:
    return {
        "id": r.id, "kind": r.kind, "label": LABELS.get(r.kind, "Proposal"), "heading": HEADINGS.get(r.kind, "Proposal"),
        "status": r.status, "self_approved": r.self_approved, "author": {"name": r.author_name, "email": r.author_email},
        "mine": viewer_id is not None and r.author_identity == viewer_id, "reason": r.reason,
        "rejection_reason": r.rejection_reason, "transaction_id": r.transaction_id,
        "affected_date": r.affected_date.isoformat() if r.affected_date else None, "summary": json.loads(r.summary or "{}"),
        "changes": json.loads(r.changes or "[]"), "operation": r.operation,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None, "resolved_by": r.resolved_by,
    }


def _approvers(slug: str) -> list[dict]:
    with platform.PlatformSessionLocal() as pdb:
        le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == slug))
        out = []
        if le is None:
            return out
        for m in pdb.scalars(select(platform.Membership).where(platform.Membership.legal_entity_id == le.id)).all():
            ident = pdb.get(platform.Identity, m.identity_id)
            if ident is not None and platform.books_role(pdb, ident.id, m, le) == "admin":
                out.append({"id": ident.id, "name": " ".join(x for x in (ident.first_name, ident.last_name) if x) or ident.email,
                            "email": ident.email})
        return out


class Proposal(BaseModel):
    method: str
    path: str
    body: str = ""
    reason: str = ""
    locked_date: date | None = None


@router.post("")
def propose(request: Request, p: Proposal, db: Session = Depends(get_db)):
    """A change refused because its period is locked, filed for an approver."""
    if not p.path.startswith("/api/") or p.path.startswith("/api/closed-period-requests") or p.method.upper() not in ("POST", "PUT", "PATCH", "DELETE"):
        raise HTTPException(422, "That change can't be proposed.")
    r = record(db, request, method=p.method, path=p.path, body=p.body, reason=p.reason, self_approved=False, locked_date=p.locked_date)
    db.commit()
    _notify_approvers(request, r)
    return _out(r, _who(request)[0])


def propose_lock_date(db: Session, request: Request, payload: dict) -> ClosedPeriodRequest:
    """A non-approver's Lock Period change (Kira: "Lock date change proposed" / "Proposal to unlock all periods")."""
    who = _who(request)
    current = books_locked_through(db)
    r = ClosedPeriodRequest(
        id=uuid.uuid4().hex, kind="date", status="pending", author_identity=who[0], author_name=who[1], author_email=who[2],
        method="PUT", path="/api/books-lock", body=json.dumps(payload),
        summary=json.dumps({"title": "Lock date", "current": current.isoformat() if current else None,
                            "proposed": None if payload.get("unlock_all") else payload.get("locked_through")}),
        changes="[]", affected_date=current,
    )
    db.add(r)
    db.commit()
    _notify_approvers(request, r)
    return r


def _notify_approvers(request: Request, r: ClosedPeriodRequest) -> None:
    slug = getattr(request.state, "legal_entity", "") or ""
    try:
        with platform.PlatformSessionLocal() as pdb:
            for a in _approvers(slug):
                if a["id"] == r.author_identity:
                    continue
                pdb.add(platform.Notification(id=uuid.uuid4().hex, identity_id=a["id"], legal_entity=slug, event_type="ClosedPeriodRequest",
                                              actor_name=r.author_name, actor_email=r.author_email,
                                              message=f"{r.author_name} proposed a change to a locked period",
                                              target=f"/@{slug}/checklist/ClosedPeriodRequests"))
            pdb.commit()
    except Exception:
        pass  # a notification is a courtesy; the proposal stands


@router.get("")
def list_requests(request: Request, status: str = "pending", db: Session = Depends(get_db)):
    """Checklist → Locked Periods: "Lock Books Proposals" and "Transaction Proposals"."""
    q = select(ClosedPeriodRequest).where(ClosedPeriodRequest.self_approved.is_(False)).order_by(ClosedPeriodRequest.created_at.desc())
    if status != "all":
        q = q.where(ClosedPeriodRequest.status == status)
    rows = db.scalars(q).all()
    me = _who(request)[0]
    out = [_out(r, me) for r in rows]
    lock = books_locked_through(db)
    return {"dates": [r for r in out if r["kind"] == "date"], "transactions": [r for r in out if r["kind"] != "date"],
            "can_approve": is_approver(request), "locked_through": lock.isoformat() if lock else None,
            "approvers": _approvers(getattr(request.state, "legal_entity", "") or ""),
            "business": _business_name(getattr(request.state, "legal_entity", "") or "")}


def _business_name(slug: str) -> str:
    with platform.PlatformSessionLocal() as pdb:
        le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == slug)) if slug else None
        return le.name if le is not None else slug


@router.get("/count")
def count(request: Request, db: Session = Depends(get_db)):
    n = len(db.scalars(select(ClosedPeriodRequest.id).where(ClosedPeriodRequest.status == "pending",
                                                            ClosedPeriodRequest.self_approved.is_(False))).all())
    return {"pending": n if is_approver(request) else 0}


@router.get("/transaction/{transaction_id}")
def for_transaction(request: Request, transaction_id: int, db: Session = Depends(get_db)):
    """The flag tab on a transaction: "Locked period proposals"."""
    rows = db.scalars(select(ClosedPeriodRequest).where(ClosedPeriodRequest.transaction_id == transaction_id,
                                                        ClosedPeriodRequest.self_approved.is_(False))
                      .order_by(ClosedPeriodRequest.created_at.desc())).all()
    return {"requests": [_out(r, _who(request)[0]) for r in rows]}


@router.get("/affected")
def affected(request: Request, locked_through: date | None = None, db: Session = Depends(get_db)):
    """How many pending proposals unlocking to this date would approve (Kira' ReadBooksClosedDateAffectedCount)."""
    return {"affected": len(_reopened(db, locked_through))}


def _reopened(db: Session, new_lock: date | None) -> list[ClosedPeriodRequest]:
    rows = db.scalars(select(ClosedPeriodRequest).where(ClosedPeriodRequest.status == "pending",
                                                        ClosedPeriodRequest.kind != "date")).all()
    return [r for r in rows if r.affected_date and (new_lock is None or r.affected_date > new_lock)]


class Resolution(BaseModel):
    resolution: str  # approve | reject
    rejection_reason: str = ""
    rejected_changes: list[str] = []


async def replay(request: Request, r: ClosedPeriodRequest, rejected_fields: set[str] | None = None,
                 overrides: dict | None = None) -> httpx.Response:
    """Make the proposed call now, as the approver, with the lock let through for it — minus the fields the approver
    rejected, and with the values the approver substituted (Kira' field-level Edit…)."""
    from .main import app

    body = r.body
    if (rejected_fields or overrides) and r.kind == "edit":
        try:
            payload = json.loads(body or "{}")
            target = payload.get("variables", {}).get("input") if r.path.rstrip("/") == "/api/graphql" else payload
            if r.path.rstrip("/") == "/api/graphql" and not isinstance(target, dict):
                target = payload.get("variables")
            if isinstance(target, dict):
                for f in rejected_fields or ():
                    target.pop(f, None)
                    if f == "party_id":
                        target.pop("party_name", None)
                for f, v in (overrides or {}).items():
                    target[f] = v
                    if f == "party_id":
                        target.pop("party_name", None)
            body = json.dumps(payload)
        except ValueError:
            pass
    headers = {"content-type": "application/json", OVERRIDE_HEADER: "approve", REPLAY_HEADER: r.id,
               "x-kira-legal-entity": getattr(request.state, "legal_entity", "") or ""}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://kira", cookies=request.cookies) as c:
        res = await c.request(r.method, r.path, content=body.encode() if body else None, headers=headers)
    if r.path.rstrip("/") == "/api/graphql" and res.status_code < 400:
        errs = (res.json() or {}).get("errors")
        if errs:
            raise HTTPException(409, errs[0].get("message") or "The proposal couldn't be applied.")
    if res.status_code >= 400:
        try:
            detail = res.json().get("detail")
        except ValueError:
            detail = None
        raise HTTPException(409, detail or "The proposal couldn't be applied.")
    return res


@router.post("/{request_id}/resolve")
async def resolve(request: Request, request_id: str, body: Resolution, db: Session = Depends(get_db)):
    if not is_approver(request):
        raise HTTPException(403, "Only approvers can approve or reject proposals.")
    r = db.get(ClosedPeriodRequest, request_id)
    if r is None or r.status != "pending":
        raise HTTPException(404, "That proposal isn't waiting for review.")
    who = _who(request)[1]
    changes = json.loads(r.changes or "[]")
    if body.resolution == "reject":
        r.status, r.rejection_reason = "rejected", body.rejection_reason[:2000]
        for c in changes:
            c["status"] = "rejected"
    elif body.resolution == "approve":
        # Fields rejected one by one (…/changes/{id}/resolve) or in this call; values substituted with Edit….
        rejected = {c["field"] for c in changes if c["id"] in set(body.rejected_changes) or c.get("status") == "rejected"}
        overrides = {c["field"]: c["override"] for c in changes if c.get("status") == "edited" and "override" in c and c["field"] not in rejected}
        if r.kind == "date":
            payload = json.loads(r.body or "{}")
            if payload.get("unlock_all") or not payload.get("locked_through"):
                set_books_locked_through(db, None)
            else:
                set_books_locked_through(db, date.fromisoformat(payload["locked_through"]), r.author_name, r.author_email)
        elif changes and len(rejected) == len(changes):
            r.status = "rejected"
        else:
            db.commit()
            await replay(request, r, rejected, overrides)
            db.expire_all()
            r = db.get(ClosedPeriodRequest, request_id)
            changes = json.loads(r.changes or "[]")
        if r.status != "rejected":
            r.status = "applied"
        for c in changes:
            c["status"] = "rejected" if c["field"] in rejected else "approved"
            c.setdefault("rejection_reason", "")
    else:
        raise HTTPException(422, "Approve or reject.")
    r.changes = json.dumps(changes)
    r.resolved_at, r.resolved_by = _now(), who
    db.commit()
    _notify_author(request, r)
    return _out(r, _who(request)[0])


def _notify_author(request: Request, r: ClosedPeriodRequest) -> None:
    if not r.author_identity:
        return
    slug = getattr(request.state, "legal_entity", "") or ""
    verb = "approved" if r.status == "applied" else "rejected"
    try:
        with platform.PlatformSessionLocal() as pdb:
            pdb.add(platform.Notification(id=uuid.uuid4().hex, identity_id=r.author_identity, legal_entity=slug, event_type="ClosedPeriodResolved",
                                          actor_name=r.resolved_by,
                                          message=f"{r.resolved_by} {verb} your {LABELS.get(r.kind, 'proposal').lower()}",
                                          target=f"/@{slug}/checklist/ClosedPeriodRequests"))
            pdb.commit()
    except Exception:
        pass


class FieldResolution(BaseModel):
    resolution: str  # reject | edit | restore
    rejection_reason: str = ""
    new_value: Any = None


@router.post("/{request_id}/changes/{change_id}/resolve")
def resolve_change(request: Request, request_id: str, change_id: str, body: FieldResolution, db: Session = Depends(get_db)):
    """Kira' ResolveClosedPeriodTransactionChangeField: an approver rejects one proposed field (with a reason) or
    substitutes another value for it (Edit…, with a reason). The proposal stays pending until Approve or Reject…."""
    if not is_approver(request):
        raise HTTPException(403, "Only approvers can change a proposal.")
    r = db.get(ClosedPeriodRequest, request_id)
    if r is None or r.status != "pending":
        raise HTTPException(404, "That proposal isn't waiting for review.")
    changes = json.loads(r.changes or "[]")
    c = next((c for c in changes if c.get("id") == change_id), None)
    if c is None:
        raise HTTPException(404, "That change isn't part of the proposal.")
    if body.resolution == "reject":
        c["status"], c["rejection_reason"] = "rejected", (body.rejection_reason or "")[:2000]
    elif body.resolution == "edit":
        model = next((m for key, _k, _l, m in FIELD_KINDS if key == c["field"]), None)
        value = body.new_value
        if c["field"] == "amount":
            try:
                value = float(value)
            except (TypeError, ValueError):
                raise HTTPException(422, "Enter an amount.")
        if model is not None and value not in (None, "") and not str(value).isdigit():
            raise HTTPException(422, f"Pick a {c['label'].lower()}.")
        if model is not None and value not in (None, ""):
            value = int(value)
        c.setdefault("original_proposed", c.get("proposed"))
        c["override"] = value
        c["proposed"] = (_name(db, model, value) if model else value) if value not in (None, "") else None
        c["status"], c["edit_reason"] = "edited", (body.rejection_reason or "")[:2000]
    elif body.resolution == "restore":
        if "original_proposed" in c:
            c["proposed"] = c.pop("original_proposed")
        c.pop("override", None)
        c["status"], c["rejection_reason"] = "pending", ""
    else:
        raise HTTPException(422, "Reject, edit or restore.")
    r.changes = json.dumps(changes)
    db.commit()
    return _out(r, _who(request)[0])


@router.post("/{request_id}/cancel")
def cancel(request: Request, request_id: str, db: Session = Depends(get_db)):
    r = db.get(ClosedPeriodRequest, request_id)
    if r is None or r.status != "pending":
        raise HTTPException(404, "That proposal isn't waiting for review.")
    if r.author_identity != _who(request)[0]:
        raise HTTPException(403, "Only whoever proposed it can cancel it.")
    r.status, r.resolved_at, r.resolved_by = "canceled", _now(), r.author_name
    db.commit()
    return _out(r, r.author_identity)


async def approve_reopened(request: Request, db: Session, new_lock: date | None) -> int:
    """Unlocking approves the pending proposals in the range it reopens (Kira)."""
    n = 0
    for r in _reopened(db, new_lock):
        try:
            await replay(request, r)
            r.status, r.resolved_at, r.resolved_by = "applied", _now(), _who(request)[1]
            n += 1
        except HTTPException as e:
            r.status, r.rejection_reason, r.resolved_at = "rejected", f"Couldn't be applied after unlocking: {e.detail}", _now()
    db.commit()
    return n


def lock_message(d: date) -> str:
    return f"Books are locked through {long_date(d)}."
