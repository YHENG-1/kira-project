"""Kira' comments and follow-ups (read from its CreateThread / ReplyThread / ResolveThread / ReadAssociatedThreads /
ListNotifications / NotificationCreated operations and its report Comments panel, 2026-11-20).

A thread hangs off something in the books (a report, a transaction, a category, a bill, …). Each comment can assign
the thread to someone for a follow-up — a person on the books, the client (the business's own team) or the firm (its
colleagues working in the books); open assigned threads are listed on that person's Checklist → Comments. Everyone in
the thread, whoever it's assigned to and anyone @mentioned is notified: a card pops up in Kira, and assignments and
mentions are emailed. A thread can be resolved (and reopened); comments can be edited, deleted and reacted to.
"""
from __future__ import annotations

import base64
import binascii
import json
import re
import uuid
from datetime import datetime, timezone
from html import escape

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import platform
from .db import get_db
from .models import Thread, ThreadAttachment, ThreadComment
from .vault import safe_download_name

router = APIRouter(prefix="/api/threads", tags=["threads"])
notifications_router = APIRouter(prefix="/api/notifications", tags=["notifications"])

KINDS = {"report", "transaction", "category", "party", "bill", "invoice", "journal", "department", "location", "reconciliation", "schedule", "product", "discount"}
REACTIONS = ("like", "love", "celebrate", "check", "question")
MAX_TEXT = 4000
MAX_ATTACHMENTS = 5
MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _iso(d: datetime | None) -> str | None:
    return d.isoformat() if d else None


class Me:
    """Who's commenting: their identity, and the business they're in (and whether as the firm)."""

    def __init__(self, request: Request):
        ident = getattr(request.state, "identity", None)
        user = getattr(request.state, "user", None)
        if ident is None:
            raise HTTPException(401, "Sign in to comment.")
        self.id = ident.id
        self.email = ident.email
        self.name = (" ".join(x for x in (ident.first_name, ident.last_name) if x) or getattr(user, "name", "") or ident.email).strip()
        self.slug = getattr(request.state, "legal_entity", "") or ""
        self.side = "client"
        with platform.PlatformSessionLocal() as pdb:
            le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == self.slug)) if self.slug else None
            if le is not None:
                m = pdb.scalar(select(platform.Membership).where(platform.Membership.identity_id == self.id, platform.Membership.legal_entity_id == le.id))
                self.side = "firm" if (m is not None and m.affiliation_id) else "client"


def people(slug: str) -> dict:
    """Who can be assigned or mentioned on these books: each person with access, the client, the firm."""
    with platform.PlatformSessionLocal() as pdb:
        le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == slug))
        if le is None:
            return {"people": [], "client": None, "firm": None}
        out = []
        for m in pdb.scalars(select(platform.Membership).where(platform.Membership.legal_entity_id == le.id)).all():
            ident = pdb.get(platform.Identity, m.identity_id)
            if ident is None:
                continue
            name = " ".join(x for x in (ident.first_name, ident.last_name) if x) or ident.email
            out.append({"id": str(ident.id), "name": name, "email": ident.email, "side": "firm" if m.affiliation_id else "client"})
        firm = platform.firm_of(pdb, le)
        return {"people": sorted(out, key=lambda p: p["name"].lower()),
                "client": {"kind": "client", "id": le.slug, "name": le.name},
                "firm": {"kind": "firm", "id": firm.slug, "name": firm.name} if firm is not None else None}


def _assignee(slug: str, raw: dict | None) -> tuple[str, str, str]:
    if not raw or not raw.get("kind"):
        return "", "", ""
    roster = people(slug)
    kind, ident = raw.get("kind"), str(raw.get("id") or "")
    if kind == "user":
        p = next((p for p in roster["people"] if p["id"] == ident), None)
        if p is None:
            raise HTTPException(422, "That person doesn't have access to these books.")
        return "user", p["id"], p["name"]
    if kind in ("client", "firm") and roster[kind]:
        return kind, roster[kind]["id"], roster[kind]["name"]
    raise HTTPException(422, "Choose someone to assign this to.")


def _assignee_ids(slug: str, kind: str, ident: str) -> set[int]:
    roster = people(slug)["people"]
    if kind == "user":
        return {int(ident)} if ident.isdigit() else set()
    if kind in ("client", "firm"):
        return {int(p["id"]) for p in roster if p["side"] == kind}
    return set()


def _mentions(slug: str, text: str) -> set[int]:
    """@Name mentions of people on the books (their full name, as the composer inserts it)."""
    found = set()
    for p in people(slug)["people"]:
        if re.search(rf"@{re.escape(p['name'])}(?!\w)", text, re.I):
            found.add(int(p["id"]))
    return found


def _comment_json(c: ThreadComment, me_id: int, attachments: list[ThreadAttachment] | None = None) -> dict:
    deleted = c.deleted_at is not None
    reactions = json.loads(c.reactions or "{}")
    atts = [] if deleted else [
        {"id": a.id, "filename": a.filename, "content_type": a.content_type, "size": a.size,
         "url": f"/api/threads/{c.thread_id}/attachments/{a.id}"}
        for a in (attachments or [])
    ]
    return {"id": c.id, "author_id": c.author_identity, "author": c.author_name, "author_email": c.author_email,
            "text": "" if deleted else c.text, "created_at": _iso(c.created_at), "edited_at": _iso(c.edited_at),
            "deleted": deleted, "mine": c.author_identity == me_id, "attachments": atts,
            "reactions": [{"reaction": k, "count": len(v), "mine": me_id in v} for k, v in reactions.items() if v]}


def _thread_json(db: Session, t: Thread, me: Me) -> dict:
    comments = db.scalars(select(ThreadComment).where(ThreadComment.thread_id == t.id).order_by(ThreadComment.created_at)).all()
    att_by_comment: dict[str, list[ThreadAttachment]] = {}
    if comments:
        cids = [c.id for c in comments]
        for a in db.scalars(select(ThreadAttachment).where(ThreadAttachment.comment_id.in_(cids)).order_by(ThreadAttachment.created_at)).all():
            att_by_comment.setdefault(a.comment_id, []).append(a)
    return {"id": t.id, "kind": t.object_kind, "object_id": t.object_id, "object_name": t.object_name, "link": t.link,
            "assignee": {"kind": t.assignee_kind, "id": t.assignee_id, "name": t.assignee_name} if t.assignee_kind else None,
            "assigned_to_me": me.id in _assignee_ids(me.slug, t.assignee_kind, t.assignee_id) if t.assignee_kind else False,
            "resolved_at": _iso(t.resolved_at), "resolved_by": t.resolved_by, "created_at": _iso(t.created_at),
            "updated_at": _iso(t.updated_at), "comments": [_comment_json(c, me.id, att_by_comment.get(c.id)) for c in comments]}


def _origin(request: Request) -> str:
    from .custom_reports import _origin as origin

    return origin(request)


def _notify(db: Session, request: Request, me: Me, t: Thread, text: str, mentioned: set[int], assigned: set[int]) -> None:
    """Cards for everyone in the thread, its assignee(s) and mentions (never the author); emails for assignments
    and mentions."""
    db_participants = {c.author_identity for c in db.scalars(select(ThreadComment).where(ThreadComment.thread_id == t.id)).all() if c.author_identity}
    with platform.PlatformSessionLocal() as pdb:
        targets: dict[int, str] = {}
        for i in db_participants | _assignee_ids(me.slug, t.assignee_kind, t.assignee_id):
            targets[i] = "ObjectComment"
        for i in assigned:
            targets[i] = "ObjectAssignment"
        for i in mentioned:
            targets[i] = "ObjectMention"
        targets.pop(me.id, None)
        what = t.object_name or "a comment thread"
        snippet = text if len(text) <= 160 else text[:157] + "…"
        for ident_id, event in targets.items():
            ident = pdb.get(platform.Identity, ident_id)
            if ident is None:
                continue
            message = {"ObjectAssignment": f"{me.name} assigned you a comment on {what}",
                       "ObjectMention": f"{me.name} mentioned you on {what}"}.get(event, f"{me.name} commented on {what}")
            pdb.add(platform.Notification(id=uuid.uuid4().hex, identity_id=ident_id, legal_entity=me.slug, event_type=event,
                                          message=f"{message}: “{snippet}”", target=t.link, actor_name=me.name, actor_email=me.email))
            if event in ("ObjectAssignment", "ObjectMention"):
                from . import mailer

                link = _origin(request) + (t.link or "")
                html = (f"<p>{escape(message)}.</p><blockquote style=\"border-left:3px solid #c1c8d9;margin:0;padding:4px 12px;color:#32497f\">"
                        f"{escape(text)}</blockquote><p><a href=\"{escape(link)}\">Open in Kira</a></p>")
                try:
                    mailer.send(pdb, ident.email, message, html, f"{message}.\n\n{text}\n\nOpen in Kira: {link}", mailbox="notifications")
                except Exception:  # the card still shows; a mail problem never loses the comment
                    pass
        pdb.commit()


# ---------------------------------------------------------------- threads
class AssigneeIn(BaseModel):
    kind: str = ""
    id: str = ""


class AttachmentIn(BaseModel):
    filename: str = Field(max_length=200)
    content_type: str = Field(default="", max_length=120)
    data_base64: str


class ThreadIn(BaseModel):
    kind: str
    object_id: str = Field(max_length=80)
    object_name: str = Field(default="", max_length=200)
    link: str = Field(default="", max_length=300)
    text: str = Field(default="", max_length=MAX_TEXT)
    assignee: AssigneeIn | None = None
    attachments: list[AttachmentIn] = Field(default_factory=list)


class CommentIn(BaseModel):
    text: str = Field(default="", max_length=MAX_TEXT)
    assignee: AssigneeIn | None = None
    attachments: list[AttachmentIn] = Field(default_factory=list)


class EditIn(BaseModel):
    text: str = Field(max_length=MAX_TEXT)


class ReactionIn(BaseModel):
    reaction: str


def _save_attachments(db: Session, comment_id: str, items: list[AttachmentIn], now: datetime) -> list[ThreadAttachment]:
    if len(items) > MAX_ATTACHMENTS:
        raise HTTPException(422, f"Attach up to {MAX_ATTACHMENTS} files per comment.")
    saved: list[ThreadAttachment] = []
    for item in items:
        raw_b64 = (item.data_base64 or "").strip()
        if "," in raw_b64 and raw_b64.startswith("data:"):
            raw_b64 = raw_b64.split(",", 1)[1]
        try:
            data = base64.b64decode(raw_b64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(422, f"Couldn't read attachment {item.filename or 'file'}.") from exc
        if len(data) > MAX_ATTACHMENT_BYTES:
            raise HTTPException(422, f"{item.filename or 'Attachment'} is larger than 10 MB.")
        name = (item.filename or "attachment").strip()[:200] or "attachment"
        ct = (item.content_type or "application/octet-stream").strip()[:120] or "application/octet-stream"
        att = ThreadAttachment(id=uuid.uuid4().hex, comment_id=comment_id, filename=name, content_type=ct, size=len(data), content=data, created_at=now)
        db.add(att)
        saved.append(att)
    return saved


def _get(db: Session, thread_id: str) -> Thread:
    t = db.get(Thread, thread_id)
    if t is None:
        raise HTTPException(404, "That comment thread doesn't exist.")
    return t


@router.get("")
def list_threads(kind: str, object_id: str, request: Request, resolved: bool = True, db: Session = Depends(get_db)):
    """Kira' ReadAssociatedThreads: an item's threads, oldest first, with who can be assigned or mentioned."""
    me = Me(request)
    q = select(Thread).where(Thread.object_kind == kind, Thread.object_id == object_id)
    if not resolved:
        q = q.where(Thread.resolved_at.is_(None))
    threads = db.scalars(q.order_by(Thread.created_at)).all()
    roster = people(me.slug)
    # The firm assigns follow-ups to the client by default, the client to the firm (Kira' "Assign to").
    default = roster["client"] if me.side == "firm" else roster["firm"]
    return {"threads": [_thread_json(db, t, me) for t in threads], "people": roster["people"], "client": roster["client"],
            "firm": roster["firm"], "default_assignee": default, "me": {"id": str(me.id), "name": me.name, "side": me.side}}


@router.post("")
def create_thread(body: ThreadIn, request: Request, db: Session = Depends(get_db)):
    """Kira' CreateThread: the first comment, maybe assigned to someone."""
    me = Me(request)
    if body.kind not in KINDS:
        raise HTTPException(422, "Comments aren't available here.")
    text = body.text.strip()
    if not text and not body.attachments:
        raise HTTPException(422, "Write a comment first.")
    kind, ident, name = _assignee(me.slug, body.assignee.model_dump() if body.assignee else None)
    now = _now()
    t = Thread(id=uuid.uuid4().hex, object_kind=body.kind, object_id=body.object_id, object_name=body.object_name.strip(),
               link=body.link.strip(), created_by_identity=me.id, created_by_name=me.name, assignee_kind=kind, assignee_id=ident,
               assignee_name=name, assigned_at=now if kind else None, created_at=now, updated_at=now)
    db.add(t)
    mentioned = _mentions(me.slug, text)
    cid = uuid.uuid4().hex
    db.add(ThreadComment(id=cid, thread_id=t.id, author_identity=me.id, author_name=me.name, author_email=me.email,
                         text=text, mentions=json.dumps(sorted(mentioned)), created_at=now))
    saved_atts = _save_attachments(db, cid, body.attachments, now)
    db.commit()
    note_text = text or f"Attached {', '.join(a.filename for a in saved_atts)}"
    _notify(db, request, me, t, note_text, mentioned, _assignee_ids(me.slug, kind, ident) if kind else set())
    return _thread_json(db, t, me)


@router.post("/{thread_id}/comments")
def reply(thread_id: str, body: CommentIn, request: Request, db: Session = Depends(get_db)):
    """Kira' ReplyThread: a reply, which can (re)assign the thread; replying reopens a resolved one."""
    me = Me(request)
    t = _get(db, thread_id)
    text = body.text.strip()
    if not text and not body.attachments:
        raise HTTPException(422, "Write a comment first.")
    assigned: set[int] = set()
    if body.assignee is not None:
        kind, ident, name = _assignee(me.slug, body.assignee.model_dump())
        if (kind, ident) != (t.assignee_kind, t.assignee_id):
            t.assignee_kind, t.assignee_id, t.assignee_name, t.assigned_at = kind, ident, name, _now() if kind else None
            assigned = _assignee_ids(me.slug, kind, ident) if kind else set()
    now = _now()
    t.resolved_at, t.resolved_by, t.updated_at = None, "", now
    mentioned = _mentions(me.slug, text)
    cid = uuid.uuid4().hex
    db.add(ThreadComment(id=cid, thread_id=t.id, author_identity=me.id, author_name=me.name, author_email=me.email,
                         text=text, mentions=json.dumps(sorted(mentioned)), created_at=now))
    saved_atts = _save_attachments(db, cid, body.attachments, now)
    db.commit()
    note_text = text or f"Attached {', '.join(a.filename for a in saved_atts)}"
    _notify(db, request, me, t, note_text, mentioned, assigned)
    return _thread_json(db, t, me)


@router.post("/{thread_id}/resolve")
def resolve(thread_id: str, request: Request, db: Session = Depends(get_db)):
    """Kira' ResolveThread: done; it leaves the assignee's Checklist."""
    me = Me(request)
    t = _get(db, thread_id)
    t.resolved_at, t.resolved_by, t.updated_at = _now(), me.name, _now()
    db.commit()
    return _thread_json(db, t, me)


@router.post("/{thread_id}/reopen")
def reopen(thread_id: str, request: Request, db: Session = Depends(get_db)):
    me = Me(request)
    t = _get(db, thread_id)
    t.resolved_at, t.resolved_by, t.updated_at = None, "", _now()
    db.commit()
    return _thread_json(db, t, me)


def _own_comment(db: Session, thread_id: str, comment_id: str, me: Me) -> ThreadComment:
    c = db.get(ThreadComment, comment_id)
    if c is None or c.thread_id != thread_id or c.deleted_at is not None:
        raise HTTPException(404, "That comment doesn't exist.")
    if c.author_identity != me.id:
        raise HTTPException(403, "Only the person who wrote a comment can change it.")
    return c


@router.patch("/{thread_id}/comments/{comment_id}")
def edit_comment(thread_id: str, comment_id: str, body: EditIn, request: Request, db: Session = Depends(get_db)):
    me = Me(request)
    c = _own_comment(db, thread_id, comment_id, me)
    if not body.text.strip():
        raise HTTPException(422, "A comment can't be empty.")
    c.text, c.edited_at = body.text.strip(), _now()
    db.commit()
    return _thread_json(db, _get(db, thread_id), me)


@router.delete("/{thread_id}/comments/{comment_id}")
def delete_comment(thread_id: str, comment_id: str, request: Request, db: Session = Depends(get_db)):
    """Kira' DeleteComment: the comment shows as deleted; a thread whose every comment is deleted goes."""
    me = Me(request)
    c = _own_comment(db, thread_id, comment_id, me)
    c.deleted_at = _now()
    db.query(ThreadAttachment).filter(ThreadAttachment.comment_id == comment_id).delete()
    db.flush()
    t = _get(db, thread_id)
    left = db.scalars(select(ThreadComment).where(ThreadComment.thread_id == thread_id, ThreadComment.deleted_at.is_(None))).all()
    if not left:
        all_cids = [x.id for x in db.scalars(select(ThreadComment).where(ThreadComment.thread_id == thread_id)).all()]
        if all_cids:
            db.query(ThreadAttachment).filter(ThreadAttachment.comment_id.in_(all_cids)).delete(synchronize_session=False)
        db.query(ThreadComment).filter(ThreadComment.thread_id == thread_id).delete()
        db.delete(t)
        db.commit()
        return {"deleted": thread_id}
    db.commit()
    return _thread_json(db, t, me)


@router.get("/{thread_id}/attachments/{attachment_id}")
def download_attachment(thread_id: str, attachment_id: str, request: Request, db: Session = Depends(get_db)):
    """Download a file attached to a comment (served as attachment only, never rendered inline)."""
    Me(request)
    att = db.get(ThreadAttachment, attachment_id)
    if att is None:
        raise HTTPException(404, "That attachment doesn't exist.")
    comment = db.get(ThreadComment, att.comment_id)
    if comment is None or comment.thread_id != thread_id or comment.deleted_at is not None:
        raise HTTPException(404, "That attachment doesn't exist.")
    # The uploader names the type; anything a browser could run as a page is served as plain bytes.
    ctype = (att.content_type or "").split(";")[0].strip().lower()
    if not ctype or "html" in ctype or "xml" in ctype or "svg" in ctype or "javascript" in ctype:
        ctype = "application/octet-stream"
    return Response(
        content=att.content,
        media_type=ctype,
        headers={
            "Content-Disposition": f'attachment; filename="{safe_download_name(att.filename)}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/{thread_id}/comments/{comment_id}/reactions")
def react(thread_id: str, comment_id: str, body: ReactionIn, request: Request, db: Session = Depends(get_db)):
    """Kira' CreateReaction / DeleteReaction: toggles the viewer's reaction."""
    me = Me(request)
    if body.reaction not in REACTIONS:
        raise HTTPException(422, "Unknown reaction.")
    c = db.get(ThreadComment, comment_id)
    if c is None or c.thread_id != thread_id:
        raise HTTPException(404, "That comment doesn't exist.")
    r = json.loads(c.reactions or "{}")
    who = set(r.get(body.reaction, []))
    who.symmetric_difference_update({me.id})
    r[body.reaction] = sorted(who)
    c.reactions = json.dumps(r)
    db.commit()
    return _thread_json(db, _get(db, thread_id), me)


@router.get("/assigned")
def assigned(request: Request, db: Session = Depends(get_db)):
    """Checklist → Comments: open threads assigned to the viewer (directly, or to their side: the client or the firm)."""
    me = Me(request)
    rows = db.scalars(select(Thread).where(Thread.resolved_at.is_(None), Thread.assignee_kind != "").order_by(Thread.updated_at.desc())).all()
    mine = [t for t in rows if me.id in _assignee_ids(me.slug, t.assignee_kind, t.assignee_id)]
    return {"count": len(mine), "threads": [_thread_json(db, t, me) for t in mine]}


# ---------------------------------------------------------------- notifications
def _note_json(n: platform.Notification) -> dict:
    return {"id": n.id, "legal_entity": n.legal_entity, "event_type": n.event_type, "message": n.message, "target": n.target,
            "actor_name": n.actor_name, "actor_email": n.actor_email, "status": n.status, "created_at": _iso(n.created_at)}


@notifications_router.get("")
def list_notifications(request: Request, fresh: bool = False):
    """Kira' ListNotifications. `fresh` returns the ones not yet shown (unread), marking them received — the cards
    that pop up (Kira' NotificationCreated)."""
    ident = getattr(request.state, "identity", None)
    if ident is None:
        raise HTTPException(401, "Sign in first.")
    with platform.PlatformSessionLocal() as pdb:
        q = select(platform.Notification).where(platform.Notification.identity_id == ident.id)
        if fresh:
            q = q.where(platform.Notification.status == "unread")
        rows = pdb.scalars(q.order_by(platform.Notification.created_at.desc()).limit(50)).all()
        out = [_note_json(n) for n in rows]
        if fresh:
            for n in rows:
                n.status = "received"
            pdb.commit()
        return {"notifications": out}


class StatusIn(BaseModel):
    status: str


@notifications_router.post("/{note_id}")
def set_status(note_id: str, body: StatusIn, request: Request):
    """Kira' UpdateNotificationStatus: received or read."""
    ident = getattr(request.state, "identity", None)
    if ident is None or body.status not in ("received", "read"):
        raise HTTPException(422, "Unknown status.")
    with platform.PlatformSessionLocal() as pdb:
        n = pdb.get(platform.Notification, note_id)
        if n is None or n.identity_id != ident.id:
            raise HTTPException(404, "Not found")
        n.status = body.status
        pdb.commit()
        return _note_json(n)
