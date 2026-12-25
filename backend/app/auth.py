"""Sign-in, sessions, legal entities and roles — the way Kira does it.

People sign in with a one-time link sent to their email (Kira: "Here is your one-time link to access Kira
without a password."); there are no passwords. A signed-in person (an identity) can belong to several
legal entities (Kira' name for a company's books), each with its own books; every /api request works on one of
them, named by the X-Kira-Legal-Entity header (the /@slug in the page address), and is refused if the person isn't a member.

Every /api route needs a signed-in person unless it's in PUBLIC_PATHS, so a new route is protected by default.
Routes under /api/auth/ and /api/onboard/ need a person but no legal entity (signing up comes before one).
The session token lives in an HttpOnly cookie; only its hash is stored.
"""
from __future__ import annotations

import hashlib
import os
import re
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from . import db as books
from . import developer, mailer, platform
from .platform import Identity, MagicLink, Membership, OutboxEmail, PlatformSession, get_platform_db

COOKIE = "kira_session"
LEGAL_ENTITY_HEADER = "x-kira-legal-entity"
# The outbox page is public only to the computer running Kira (checked in the route itself).
PUBLIC_PATHS = {"/api/auth/status", "/api/auth/link", "/api/auth/link/verify", "/api/auth/outbox/{email_id}", "/api/auth/invite/accept", "/api/auth/invite/link", "/api/auth/invite/{token}",
                "/api/auth/google/start", "/api/auth/google/callback"}
PUBLIC_PREFIXES = ("/api/auth/outbox/", "/api/auth/invite/")
IDENTITY_ONLY = ("/api/auth/", "/api/onboard/", "/api/org/")
READ_METHODS = {"GET", "HEAD", "OPTIONS"}
ACTIVE_EVERY = 300  # seconds between "last active" updates for one person
# Opening an email kept in the outbox (no mail server yet) is only allowed on the computer running Kira.
LOCAL_CLIENTS = {"127.0.0.1", "::1"}
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_LINKS = 5
LINK_WINDOW_SECONDS = 600
SUPPORT = "support@kira.local"

_link_requests: dict[str, list[float]] = {}
_failures = _link_requests  # tests clear this between runs
router = APIRouter(prefix="/api")


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _is_local(request) -> bool:
    if os.getenv("KIRA_DEMO_OUTBOX") == "1":
        return True
    return bool(request.client) and request.client.host in LOCAL_CLIENTS


# ---------------------------------------------------------------- who is asking
def _session(db: Session, token: str | None) -> PlatformSession | None:
    if not token:
        return None
    s = db.get(PlatformSession, _token_hash(token))
    if not s or s.expires_at <= _now():
        return None
    return s


def _wanted_legal_entity(connection, session: PlatformSession | None, db: Session, identity_id: int) -> str | None:
    """The business a request asks for: the X-Kira-Business header (or ?business= on a WebSocket), else the one this
    browser last used, else the person's first."""
    slug = connection.headers.get(LEGAL_ENTITY_HEADER) or connection.query_params.get("legal_entity")
    if slug:
        return slug
    if session and session.legal_entity and platform.membership(db, identity_id, session.legal_entity):
        return session.legal_entity
    rows = platform.memberships(db, identity_id)
    return rows[0][1].slug if rows else None


def resolve(connection) -> tuple[Identity | None, str | None, object | None]:
    """(identity, business slug, the person as that business's books know them) for a request or WebSocket."""
    with platform.PlatformSessionLocal() as db:
        session = _session(db, connection.cookies.get(COOKIE))
        if not session:
            return None, None, None
        identity = db.get(Identity, session.identity_id)
        if identity is None:
            return None, None, None
        slug = _wanted_legal_entity(connection, session, db, identity.id)
        found = platform.membership(db, identity.id, slug) if slug else None
        if not found:
            db.expunge(identity)
            return identity, None, None
        member, legal_entity = found
        if session.legal_entity != legal_entity.slug:
            session.legal_entity = legal_entity.slug
        role = platform.books_role(db, identity.id, member, legal_entity)
        _touch(db, identity.id, legal_entity.organization_id)
        db.commit()
        db.expunge(identity)
    return identity, legal_entity.slug, platform.legal_entity_user(identity, role, legal_entity.slug)


_last_touch: dict[tuple[int, int], float] = {}


def _touch(db: Session, identity_id: int, organization_id: int | None) -> None:
    """Kira' "Last active" on a team member: noted at most every few minutes."""
    if organization_id is None or time.monotonic() - _last_touch.get((identity_id, organization_id), -ACTIVE_EVERY) < ACTIVE_EVERY:
        return
    _last_touch[(identity_id, organization_id)] = time.monotonic()
    emp = platform.employee_for(db, organization_id, identity_id)
    if emp is not None:
        emp.last_active_at = _now()


def signed_in_user(connection):
    """The person a request or WebSocket belongs to, as their business's books know them (None if signed out or
    not a member). A WebSocket names its business with ?business=; its business is kept on connection.state."""
    identity, slug, user = resolve(connection)
    if user is not None:
        connection.state.legal_entity = slug
        connection.state.identity = identity
    return user


async def require_login(request: Request, call_next):
    """Middleware: refuse every /api route not explicitly public without a session; run the rest on the books of
    the business the request names. Middleware never sees WebSockets; /api/graphql checks those itself."""
    path = request.url.path
    if not (path == "/api" or path.startswith("/api/")) or path in PUBLIC_PATHS or path.startswith(PUBLIC_PREFIXES):
        return await call_next(request)
    identity, slug, user = resolve(request)
    if identity is None:
        # A service account's key (GraphQL only) works on the business named by the header, else the first.
        key_legal_entity = request.headers.get(LEGAL_ENTITY_HEADER) or books.DEFAULT_LEGAL_ENTITY
        try:
            with books.use_legal_entity(key_legal_entity):
                principal = developer.principal_for(request)
        except books.UnknownLegalEntity:
            principal = None
        if not principal:
            return JSONResponse(status_code=401, content={"detail": "Please sign in."})
        request.state.user = principal
        request.state.legal_entity = key_legal_entity
        with books.use_legal_entity(key_legal_entity):
            return await call_next(request)
    request.state.identity = identity
    if path.startswith(IDENTITY_ONLY):
        request.state.user = user
        request.state.legal_entity = slug
        if slug:
            with books.use_legal_entity(slug):
                return await call_next(request)
        return await call_next(request)
    if user is None:
        if request.headers.get(LEGAL_ENTITY_HEADER):
            return JSONResponse(status_code=403, content={"detail": "You don't have access to that business.", "code": "no_access"})
        return JSONResponse(status_code=409, content={"detail": "Set up your business first.", "code": "no_legal_entity"})
    request.state.user = user
    request.state.legal_entity = slug
    # Kira' Read Only entity role: everything can be looked at, nothing changed (GraphQL checks its mutations).
    if getattr(user, "role", "") == "associate" and request.method not in READ_METHODS and ("/comment" in path or "/share" in path):
        return JSONResponse(status_code=403, content={"detail": "Your role on this client can’t comment or share.", "code": "no_comments"})
    if getattr(user, "role", "") == "readonly" and request.method not in READ_METHODS and path != "/api/graphql":
        return JSONResponse(status_code=403, content={"detail": "You have read-only access to this business.", "code": "read_only"})
    with books.use_legal_entity(slug):
        return await call_next(request)


def current_user(request: Request):
    return request.state.user


def current_identity(request: Request) -> Identity:
    identity = getattr(request.state, "identity", None)
    if identity is None:
        raise HTTPException(401, "Please sign in.")
    return identity


def require_admin(request: Request):
    user = request.state.user
    if user is None or user.role != "admin":
        raise HTTPException(403, "Only an admin can do that.")
    return user


# ---------------------------------------------------------------- what the browser is shown
def _legal_entity_public(m: Membership, b: platform.LegalEntity, org: platform.Organization | None = None) -> dict:
    from sqlalchemy.orm import object_session

    pdb = object_session(b)
    firm = platform.firm_of(pdb, b) if pdb is not None else None
    # A firm's client (its own organization, kept through an affiliation) reads as the firm's, as before affiliations.
    return {"slug": b.slug, "name": b.name, "role": m.role, "setup": b.setup, "ledger_source": b.ledger_source,
            "organization": org.slug if org else "", "organization_kind": "accounting_firm" if firm is not None else (org.kind if org else ""),
            "firm": firm.slug if firm is not None else "", "onboard_step": b.onboard_step or "",
            # Kira' isAffiliatedSession: this person reaches the books through their firm's affiliation, not as one
            # of the client's own team; such a session's sidebar offers Invite Client instead of Add Team Member.
            "affiliated": m.affiliation_id is not None,
            "can_invite_client": pdb is not None and _can_invite_client(pdb, m)}


def _can_invite_client(pdb: Session, m: Membership) -> bool:
    """Kira' Invitations permission on the client, as Kira's Invite Client checks it: a firm Admin or Account Manager
    who is Admin on this client."""
    if m.affiliation_id is None:
        return False
    aff = pdb.get(platform.Affiliation, m.affiliation_id)
    if aff is None or aff.status != "active":
        return False
    emp = pdb.scalar(select(platform.Employee).where(platform.Employee.organization_id == aff.firm_id,
                                                     platform.Employee.identity_id == m.identity_id,
                                                     platform.Employee.status == "active"))
    return emp is not None and emp.role in ("admin", "accountmanager") and platform.colleague_role(pdb, aff, emp) == "admin"


def landing_path(pdb: Session, identity: Identity, purpose: str = "") -> str:
    """Where someone goes once signed in (Kira' PLG checkpoint): a business still signing up resumes its step;
    a firm's people go to the firm's client list; someone new chooses how to start (or, for a firm, makes it)."""
    rows = platform.memberships(pdb, identity.id)
    firms = [o for o in _organizations_public(pdb, identity.id) if o["kind"] == "accounting_firm"]
    if purpose == "signup_firm" and not rows and not firms:
        return "/join/accountant"
    for m, b in rows:
        if b.onboard_step and platform.firm_of(pdb, b) is None:
            return f"/join/business/@{b.slug}"
    if firms:
        return f"/firm/@{firms[0]['slug']}"
    if rows:
        return f"/@{rows[0][1].slug}/home"
    return "/join/business"


def _organizations_public(pdb: Session, identity_id: int) -> list[dict]:
    rows = pdb.execute(
        select(platform.Employee, platform.Organization).join(platform.Organization, platform.Organization.id == platform.Employee.organization_id)
        .where(platform.Employee.identity_id == identity_id, platform.Employee.status == "active").order_by(platform.Organization.name)
    ).all()
    return [{"slug": o.slug, "name": o.name, "kind": o.kind, "role": e.role, "icon": o.icon} for e, o in rows]


def _identity_public(i: Identity) -> dict:
    return {"id": i.id, "email": i.email, "first_name": i.first_name, "last_name": i.last_name, "name": i.name}


@router.get("/auth/status")
def auth_status(request: Request, pdb: Session = Depends(get_platform_db)):
    session = _session(pdb, request.cookies.get(COOKIE))
    identity = pdb.get(Identity, session.identity_id) if session else None
    from . import google_auth

    out = {"user": None, "identity": None, "legal_entities": [], "legal_entity": None, "email_ready": mailer.is_configured(pdb),
           "google_ready": google_auth.is_ready(pdb)}
    if identity is None:
        return out
    rows = platform.memberships(pdb, identity.id)
    orgs = {o.id: o for o in pdb.scalars(select(platform.Organization)).all()}
    out["identity"] = _identity_public(identity)
    out["legal_entities"] = [_legal_entity_public(m, b, orgs.get(b.organization_id)) for m, b in rows]
    out["organizations"] = _organizations_public(pdb, identity.id)
    slug = _wanted_legal_entity(request, session, pdb, identity.id)
    found = platform.membership(pdb, identity.id, slug) if slug else None
    if found:
        member, legal_entity = found
        user = platform.legal_entity_user(identity, platform.books_role(pdb, identity.id, member, legal_entity), legal_entity.slug)
        out["legal_entity"] = _legal_entity_public(member, legal_entity, orgs.get(legal_entity.organization_id))
        out["user"] = {"id": user.id, "name": user.name, "email": user.email, "role": user.role}
    return out


# ---------------------------------------------------------------- one-time sign-in links
class LinkBody(BaseModel):
    email: str
    purpose: str = "login"  # login|signup|signup_firm (Kira' /join/accountant)


def _start_session(pdb: Session, identity: Identity, request: Request, response: Response, legal_entity: str = "") -> None:
    pdb.execute(delete(PlatformSession).where(PlatformSession.expires_at <= _now()))
    token = platform.new_token()
    pdb.add(PlatformSession(token_hash=_token_hash(token), identity_id=identity.id, expires_at=_now() + platform.SESSION_LENGTH, legal_entity=legal_entity))
    pdb.commit()
    response.set_cookie(
        COOKIE, token, max_age=int(platform.SESSION_LENGTH.total_seconds()), httponly=True, samesite="lax",
        secure=request.url.scheme == "https", path="/",
    )


def _origin(request: Request) -> str:
    """Where the link in the email points: the address the page was opened at."""
    origin = request.headers.get("origin")
    if origin and re.match(r"^https?://[^/\s]+$", origin):
        return origin
    return f"{request.url.scheme}://{request.url.netloc}"


def send_link(pdb: Session, request: Request, email: str, purpose: str) -> OutboxEmail:
    token = platform.new_token()
    pdb.add(MagicLink(token_hash=_token_hash(token), email=email, purpose=purpose, expires_at=_now() + platform.LINK_LENGTH))
    pdb.flush()
    url = f"{_origin(request)}/login/link?token={token}"
    subject, html, text = (mailer.sign_up_email if purpose in ("signup", "signup_firm") else mailer.sign_in_email)(url, SUPPORT)
    return mailer.send(pdb, email, subject, html, text)


@router.post("/auth/link")
def request_link(body: LinkBody, request: Request, pdb: Session = Depends(get_platform_db)):
    """Continue with Email: on the sign-in page for someone who has an account, on the sign-up page for someone
    who doesn't. Kira answers 'This email is already registered' when signing up with a known email."""
    email = body.email.strip().lower()
    if not EMAIL.match(email):
        raise HTTPException(400, "Please enter a valid email address.")
    if body.purpose not in ("login", "signup", "signup_firm"):
        raise HTTPException(400, "Unknown request.")
    recent = [t for t in _link_requests.get(email, []) if time.monotonic() - t < LINK_WINDOW_SECONDS]
    if len(recent) >= MAX_LINKS:
        raise HTTPException(429, "Too many links were sent to that email. Wait a few minutes and try again.")
    known = pdb.scalar(select(Identity).where(Identity.email == email))
    if body.purpose in ("signup", "signup_firm") and known:
        return JSONResponse(status_code=409, content={"detail": "This email is already registered", "code": "already_registered"})
    if body.purpose == "login" and not known:
        return JSONResponse(status_code=404, content={"detail": "We couldn't find a Kira account for that email.", "code": "no_account"})
    _link_requests[email] = [*recent, time.monotonic()]
    record = send_link(pdb, request, email, body.purpose)
    out = {"sent": record.sent, "email": email}
    if not record.sent:
        out["error"] = record.error or ("" if mailer.is_configured(pdb) else "not_configured")
        # Before email is set up, the person at the computer running Kira can open the email here.
        if _is_local(request):
            out["outbox_id"] = record.id
    return out


class VerifyBody(BaseModel):
    token: str


@router.post("/auth/link/verify")
def verify_link(body: VerifyBody, request: Request, response: Response, pdb: Session = Depends(get_platform_db)):
    link = pdb.get(MagicLink, _token_hash(body.token.strip()))
    if not link or link.used_at or link.expires_at <= _now():
        return JSONResponse(status_code=410, content={"detail": "This link may have expired or already been used.", "code": "link_used",
                                                     "email": link.email if link else ""})
    link.used_at = _now()
    identity = pdb.scalar(select(Identity).where(Identity.email == link.email))
    if identity is None:
        identity = Identity(email=link.email)
        pdb.add(identity)
        pdb.flush()
    rows = platform.memberships(pdb, identity.id)
    _start_session(pdb, identity, request, response, rows[0][1].slug if rows else "")
    return {"next": landing_path(pdb, identity, link.purpose), "identity": _identity_public(identity)}


@router.get("/auth/outbox/{email_id}", response_class=HTMLResponse)
def open_outbox_email(email_id: int, request: Request, pdb: Session = Depends(get_platform_db)):
    """An email that couldn't be sent, opened on the computer running Kira (before email is set up)."""
    if not _is_local(request):
        raise HTTPException(403, "Open this on the computer running Kira.")
    record = pdb.get(OutboxEmail, email_id)
    if not record or record.sent:
        raise HTTPException(404, "That email isn't waiting.")
    return HTMLResponse(mailer.inline_images(record.html),
                        headers={"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:", "Referrer-Policy": "no-referrer"})


@router.post("/auth/logout")
def logout(request: Request, response: Response, pdb: Session = Depends(get_platform_db)):
    token = request.cookies.get(COOKIE)
    if token:
        pdb.execute(delete(PlatformSession).where(PlatformSession.token_hash == _token_hash(token)))
        pdb.commit()
    response.delete_cookie(COOKIE, path="/")
    return {"signed_out": True}


class SwitchBody(BaseModel):
    slug: str


@router.post("/auth/switch")
def switch_legal_entity(body: SwitchBody, request: Request, identity: Identity = Depends(current_identity), pdb: Session = Depends(get_platform_db)):
    found = platform.membership(pdb, identity.id, body.slug)
    if not found:
        raise HTTPException(403, "You don't have access to that business.")
    session = _session(pdb, request.cookies.get(COOKIE))
    if session:
        session.legal_entity = body.slug
        pdb.commit()
    return _legal_entity_public(*found)


# ---------------------------------------------------------------- the team (members of the current business)
def list_team(db: Session = Depends(books.get_db)):
    """Everyone on the team, for picking who to ask about a transaction."""
    from .models import User

    return [{"id": u.id, "name": u.name, "email": u.email} for u in db.scalars(select(User).where(User.role != "removed").order_by(User.name))]


def _member_public(u) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role}


@router.get("/users", dependencies=[Depends(require_admin)])
def list_users(request: Request, db: Session = Depends(books.get_db), pdb: Session = Depends(get_platform_db)):
    from .models import User

    slug = request.state.legal_entity
    legal_entity = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == slug))
    emails = {i.email for m, i in pdb.execute(select(Membership, Identity).join(Identity, Identity.id == Membership.identity_id).where(Membership.legal_entity_id == legal_entity.id)).all()}
    return [_member_public(u) for u in db.scalars(select(User).order_by(User.created_at, User.id)) if u.email in emails]


class NewMemberBody(BaseModel):
    name: str
    email: str
    role: str = "member"


@router.post("/users", dependencies=[Depends(require_admin)])
def add_member(body: NewMemberBody, request: Request, pdb: Session = Depends(get_platform_db)):
    """Add someone to this business and email them a sign-in link."""
    email, name = body.email.strip().lower(), body.name.strip()
    if not EMAIL.match(email):
        raise HTTPException(400, "Enter a valid email address.")
    if not name:
        raise HTTPException(400, "Enter a name.")
    if body.role not in ("admin", "member"):
        raise HTTPException(400, "Choose admin or member.")
    slug = request.state.legal_entity
    legal_entity = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == slug))
    identity = pdb.scalar(select(Identity).where(Identity.email == email))
    if identity is None:
        first, _, last = name.partition(" ")
        identity = Identity(email=email, first_name=first, last_name=last)
        pdb.add(identity)
        pdb.flush()
    if pdb.scalar(select(Membership.id).where(Membership.identity_id == identity.id, Membership.legal_entity_id == legal_entity.id)):
        raise HTTPException(409, "Someone with that email is already on this team.")
    member = Membership(identity_id=identity.id, legal_entity_id=legal_entity.id, role="manager")
    pdb.add(member)
    # They join the business's organization too (Kira: an employee), so Manage Team lists them.
    if legal_entity.organization_id and platform.employee_for(pdb, legal_entity.organization_id, identity.id) is None:
        pending = pdb.scalar(select(platform.Employee).where(platform.Employee.organization_id == legal_entity.organization_id, platform.Employee.email == email))
        if pending is not None:
            pending.identity_id, pending.status, pending.invite_hash = identity.id, "active", ""
            pending.role = "admin" if body.role == "admin" else pending.role
        else:
            pdb.add(platform.Employee(organization_id=legal_entity.organization_id, identity_id=identity.id, email=email, given_name=identity.first_name,
                                      family_name=identity.last_name, role="admin" if body.role == "admin" else "readonly", default_entity_role="manager"))
    pdb.commit()
    user = platform.legal_entity_user(identity, platform.books_role(pdb, identity.id, member, legal_entity), slug)
    record = send_link(pdb, request, email, "login")
    out = _member_public(user)
    out["email_sent"] = record.sent
    if not record.sent and _is_local(request):
        out["outbox_id"] = record.id
    return out


@router.delete("/users/{user_id}")
def remove_member(user_id: int, request: Request, admin=Depends(require_admin), db: Session = Depends(books.get_db), pdb: Session = Depends(get_platform_db)):
    from .models import User

    if user_id == admin.id:
        raise HTTPException(409, "You can't remove your own account.")
    user = db.get(User, user_id)
    if user:
        legal_entity = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == request.state.legal_entity))
        identity = pdb.scalar(select(Identity).where(Identity.email == user.email))
        if identity:
            pdb.execute(delete(Membership).where(Membership.identity_id == identity.id, Membership.legal_entity_id == legal_entity.id))
            pdb.commit()
        db.delete(user)
        db.commit()
    return {"deleted": True}


# ---------------------------------------------------------------- invitations (Kira: ReadInvitation, RegisterInvitePasswordless)
def _invitation(pdb: Session, token: str) -> tuple[platform.Employee, platform.Organization] | None:
    """The team member an invitation link belongs to, pending or already accepted (the link is kept after it is
    used, so a second visit can say so, as Kira does)."""
    if not token:
        return None
    emp = pdb.scalar(select(platform.Employee).where(platform.Employee.invite_hash == _token_hash(token.strip())))
    if emp is None:
        return None
    return emp, pdb.get(platform.Organization, emp.organization_id)


INVITE_UNREADABLE = "Sorry, we could not read your invitation."


@router.get("/auth/invite/{token}")
def read_invitation(token: str, pdb: Session = Depends(get_platform_db)):
    """Kira' ReadInvitation: who is invited (recipient), by whom (sender), to which organization."""
    found = _invitation(pdb, token)
    if not found:
        return JSONResponse(status_code=404, content={"detail": INVITE_UNREADABLE, "code": "invite_invalid"})
    emp, org = found
    if emp.status != "pending":
        return JSONResponse(status_code=409, content={"detail": "This invitation has already been used.", "code": "invite_accepted",
                                                      "given_name": emp.given_name, "email": emp.email})
    inviter = pdb.get(Identity, emp.invited_by) if emp.invited_by else None
    return {"email": emp.email, "organization": org.name, "inviter": inviter.name if inviter else "", "given_name": emp.given_name, "family_name": emp.family_name}


def join_invitation(pdb: Session, emp: platform.Employee, identity: Identity) -> str:
    """Accept an invitation as `identity`: they become an active member with the roles they were invited with.
    Returns the slug of the first entity they can open ("" when none). The link stays on record, used."""
    emp.identity_id, emp.status = identity.id, "active"
    emp.given_name, emp.family_name = identity.first_name or emp.given_name, identity.last_name or emp.family_name
    first_slug = ""
    for p in pdb.scalars(select(platform.PendingAccess).where(platform.PendingAccess.employee_id == emp.id)).all():
        if not pdb.scalar(select(Membership.id).where(Membership.identity_id == identity.id, Membership.legal_entity_id == p.legal_entity_id)):
            pdb.add(Membership(identity_id=identity.id, legal_entity_id=p.legal_entity_id, role=p.role))
        legal_entity = pdb.get(platform.LegalEntity, p.legal_entity_id)
        first_slug = first_slug or (legal_entity.slug if legal_entity else "")
        pdb.delete(p)
    org = pdb.get(platform.Organization, emp.organization_id)
    if org is not None and org.kind == "accounting_firm":
        # A new colleague of an accounting firm reaches the firm's clients with their default role (Kira).
        pdb.flush()
        platform.sync_firm_access(pdb, org)
    return first_slug


class InviteLinkBody(BaseModel):
    token: str


@router.post("/auth/invite/link")
def invite_new_link(body: InviteLinkBody, request: Request, pdb: Session = Depends(get_platform_db)):
    """Kira' "Create a New Link" (SendAcceptedInvitationMagicLink): an invitation already used signs the person in
    with a fresh link sent to the invited email."""
    found = _invitation(pdb, body.token)
    if not found or found[0].status == "pending":
        raise HTTPException(404, INVITE_UNREADABLE)
    record = send_link(pdb, request, found[0].email, "login")
    pdb.commit()
    out = {"sent": record.sent}
    if not record.sent and _is_local(request):
        out["outbox_id"] = record.id
    return out


class NameBody(BaseModel):
    first_name: str
    last_name: str


@router.patch("/auth/me/name")
def confirm_name(body: NameBody, request: Request, pdb: Session = Depends(get_platform_db)):
    """Kira' "Did I get your name right? … my name is [given] [family]" (UpdateUser)."""
    session = _session(pdb, request.cookies.get(COOKIE))
    if session is None:
        raise HTTPException(401, "Please sign in.")
    first, last = body.first_name.strip()[:80], body.last_name.strip()[:80]
    if not first or not last:
        raise HTTPException(422, "Sorry, We could not confirm your information")
    identity = pdb.get(Identity, session.identity_id)
    identity.first_name, identity.last_name = first, last
    for emp in pdb.scalars(select(platform.Employee).where(platform.Employee.identity_id == identity.id)).all():
        emp.given_name, emp.family_name = first, last
    pdb.commit()
    return {"identity": _identity_public(identity)}


class AcceptBody(BaseModel):
    token: str
    first_name: str = ""
    last_name: str = ""


@router.post("/auth/invite/accept")
def accept_invitation(body: AcceptBody, request: Request, response: Response, pdb: Session = Depends(get_platform_db)):
    """The link in the invitation proves the email, so accepting it signs the person in (there's no password):
    they join the organization with the roles they were invited with."""
    found = _invitation(pdb, body.token)
    if not found:
        return JSONResponse(status_code=404, content={"detail": INVITE_UNREADABLE, "code": "invite_invalid"})
    emp, org = found
    if emp.status != "pending":
        return JSONResponse(status_code=409, content={"detail": "This invitation has already been used.", "code": "invite_accepted",
                                                      "given_name": emp.given_name, "email": emp.email})
    identity = pdb.scalar(select(Identity).where(Identity.email == emp.email))
    first = body.first_name.strip()[:80] or emp.given_name
    last = body.last_name.strip()[:80] or emp.family_name
    if identity is None:
        identity = Identity(email=emp.email, first_name=first, last_name=last)
        pdb.add(identity)
        pdb.flush()
    elif first and not identity.first_name:
        identity.first_name, identity.last_name = first, last
    first_slug = join_invitation(pdb, emp, identity)
    pdb.commit()
    _start_session(pdb, identity, request, response, first_slug)
    return {"next": f"/@{first_slug}/home" if first_slug else f"/organization/@{org.slug}", "identity": _identity_public(identity)}


@router.get("/auth/me/organizations")
def my_organizations(request: Request, pdb: Session = Depends(get_platform_db)):
    """Kira' My Dashboard (/me): every organization the person is on — and every client organization whose books
    they keep through their firm — with where Launch opens."""
    session = _session(pdb, request.cookies.get(COOKIE))
    identity = pdb.get(Identity, session.identity_id) if session else None
    if identity is None:
        raise HTTPException(401, "Please sign in.")
    reach = {b.organization_id: b for _, b in platform.memberships(pdb, identity.id)}
    out, seen = [], set()
    for o in _organizations_public(pdb, identity.id):
        org = pdb.scalar(select(platform.Organization).where(platform.Organization.slug == o["slug"]))
        first = reach.get(org.id) if org else None
        launch = f"/firm/@{o['slug']}" if o["kind"] == "accounting_firm" else (f"/@{first.slug}/home" if first else f"/organization/@{o['slug']}")
        out.append({**o, "launch": launch})
        seen.add(o["slug"])
    return {"identity": _identity_public(identity), "organizations": out}
