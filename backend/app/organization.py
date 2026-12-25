"""Organization management pages (/organization/@slug): All Entities, Manage Team, Manage Entities, Connections, Organization Settings
(Profile, Subscription), Developer, and Add Entity.

Kira' operations and what they are here:
  ReadOrganization / ListOrganizationLegalEntities / ListEmployees      GET    /api/org/{slug}
  UpdateOrganization / UploadOrganizationIcon                           PATCH  /api/org/{slug}
  SendInvitation (+ ValidateEmployeeInvitationEmail)                    POST   /api/org/{slug}/invitations
  ResendInvitation / CancelInvitation                                   POST/DELETE /api/org/{slug}/invitations/{id}
  UpdateEmployee (role | defaultEntityRole)                             PATCH  /api/org/{slug}/employees/{id}
  DeactivateEmployee ("Remove: Team member will be removed …")          DELETE /api/org/{slug}/employees/{id}
  UpdateOrganizationUserLegalEntityRoles                                PUT    /api/org/{slug}/employees/{id}/entities/{entity}
  ProvisionLegalEntity (Add an entity to <org>)                         POST   /api/org/{slug}/entities
  CanResetLegalEntity / ResetOperatorLegalEntity (Start over…)          POST   /api/org/{slug}/entities/{entity}/reset
Accepting an invitation is in auth.py (public, like Kira' RegisterInvitePasswordless).

Only an organization admin changes anything; a Read Only team member sees the pages. The organization keeps at
least one admin. Kira has no billing: the Subscription page says so instead of a plan and card.
"""
from __future__ import annotations

import hashlib
import os
import re
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from . import db as books
from . import mailer, platform
from .platform import LegalEntity, Employee, Identity, Membership, Organization, PendingAccess, get_platform_db

router = APIRouter(prefix="/api/org")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_LOGO = 400 * 1024


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _iso(d: datetime | None) -> str | None:
    return d.replace(tzinfo=timezone.utc).isoformat() if d else None


def _identity(request: Request) -> Identity:
    identity = getattr(request.state, "identity", None)
    if identity is None:
        raise HTTPException(401, "Please sign in.")
    return identity


def _load(pdb: Session, slug: str, identity: Identity) -> tuple[Organization, Employee]:
    org = pdb.scalar(select(Organization).where(Organization.slug == slug))
    me = platform.employee_for(pdb, org.id, identity.id) if org else None
    if org is None or me is None:
        raise HTTPException(404, "That organization isn't one of yours.")
    return org, me


def _admin(me: Employee) -> None:
    if me.role != "admin":
        raise HTTPException(403, "Only an organization admin can do that.")


def _firm_manager(me: Employee) -> None:
    """Kira: a firm's Admins and Account Managers add clients and colleagues and give access to clients; Associates
    can't ("Cannot add new users or clients")."""
    if me.role not in ("admin", "accountmanager"):
        raise HTTPException(403, "Only firm admins and account managers can do that.")


def _org_roles(org: Organization) -> tuple[str, ...]:
    return platform.FIRM_ROLES if org.kind == "accounting_firm" else platform.ORG_ROLES


def _employee(pdb: Session, org: Organization, public_id: str) -> Employee:
    emp = pdb.scalar(select(Employee).where(Employee.organization_id == org.id, Employee.public_id == public_id))
    if emp is None:
        raise HTTPException(404, "Could not find team member")
    return emp


def _legal_entity(pdb: Session, org: Organization, slug: str) -> LegalEntity:
    b = pdb.scalar(select(LegalEntity).where(LegalEntity.organization_id == org.id, LegalEntity.slug == slug, LegalEntity.archived_at.is_(None)))
    if b is None and org.kind == "accounting_firm":
        b = next((c for c, _ in platform.firm_clients(pdb, org) if c.slug == slug), None)
    if b is None:
        raise HTTPException(404, "Could not find the entity. Refresh the page and try again.")
    return b


def _admins(pdb: Session, org: Organization) -> int:
    return pdb.scalar(select(func.count()).select_from(Employee).where(Employee.organization_id == org.id, Employee.role == "admin", Employee.status == "active")) or 0


# ---------------------------------------------------------------- reading
def _entity_extras(slug: str) -> dict:
    """What the entity cards show from inside the books: the logo and the checklist count."""
    from . import review_checks, settings

    out = {"icon": "", "checklist": 0}
    try:
        with books.session_for(slug) as bdb:
            try:
                out["icon"] = (settings.read(bdb, slug).get("entity") or {}).get("logo") or ""
            except Exception:
                pass
            try:
                out["checklist"] = sum(1 for i in review_checks.items(bdb, date.today()) if not i.get("dismissed_at"))
            except Exception:
                pass
    except Exception:
        pass
    return out


def _payload(pdb: Session, org: Organization, me: Employee) -> dict:
    legal_entities = pdb.scalars(select(LegalEntity).where(LegalEntity.organization_id == org.id, LegalEntity.archived_at.is_(None)).order_by(LegalEntity.name)).all()
    employees = pdb.scalars(select(Employee).where(Employee.organization_id == org.id).order_by(Employee.created_at, Employee.id)).all()
    by_identity = {e.identity_id: e for e in employees if e.identity_id}
    access: dict[int, dict[int, str]] = {e.id: {} for e in employees}
    for m in pdb.scalars(select(Membership).where(Membership.legal_entity_id.in_([b.id for b in legal_entities] or [0]))).all():
        emp = by_identity.get(m.identity_id)
        if emp is not None:
            access[emp.id][m.legal_entity_id] = "manager" if m.role in ("admin", "member", "manager") else m.role
    for p in pdb.scalars(select(PendingAccess).where(PendingAccess.employee_id.in_([e.id for e in employees] or [0]))).all():
        access.setdefault(p.employee_id, {})[p.legal_entity_id] = p.role
    members_of = {b.id: sum(1 for e in employees if b.id in access.get(e.id, {}) and access[e.id][b.id] != "noaccess") for b in legal_entities}
    entities = []
    for b in legal_entities:
        extras = _entity_extras(b.slug)
        entities.append({"slug": b.slug, "name": b.name, "icon": extras["icon"], "setup": b.setup, "checklist": extras["checklist"],
                         "members": members_of[b.id], "country": b.country, "plan": "Kira"})
    slugs = {b.id: b.slug for b in legal_entities}
    people = []
    for e in employees:
        ident = pdb.get(Identity, e.identity_id) if e.identity_id else None
        given = e.given_name or (ident.first_name if ident else "")
        family = e.family_name or (ident.last_name if ident else "")
        people.append({
            "id": e.public_id, "email": e.email, "given_name": given, "family_name": family,
            "name": " ".join(p for p in (given, family) if p) or e.email, "role": e.role, "default_entity_role": e.default_entity_role,
            "status": e.status, "last_active_at": _iso(e.last_active_at), "invited_at": _iso(e.invited_at), "you": e.id == me.id,
            "entities": [{"slug": slugs[bid], "role": r} for bid, r in access.get(e.id, {}).items() if bid in slugs],
        })
    return {
        "organization": {"slug": org.slug, "name": org.name, "website": org.website, "phone": org.phone, "icon": org.icon, "kind": org.kind},
        "me": {"id": me.public_id, "role": me.role},
        "entities": entities,
        "employees": people,
        "role_options": {"organization": list(platform.ORG_ROLES), "entity": list(platform.ENTITY_ROLES)},
    }


@router.get("/{slug}")
def read_organization(slug: str, request: Request, pdb: Session = Depends(get_platform_db)):
    org, me = _load(pdb, slug, _identity(request))
    return _payload(pdb, org, me)


# ---------------------------------------------------------------- the organization's profile
class OrgChange(BaseModel):
    name: str | None = None
    website: str | None = None
    phone: str | None = None
    icon: str | None = None


@router.patch("/{slug}")
def update_organization(slug: str, body: OrgChange, request: Request, pdb: Session = Depends(get_platform_db)):
    org, me = _load(pdb, slug, _identity(request))
    _admin(me)
    if body.name is not None:
        name = body.name.strip()
        if not name:
            raise HTTPException(422, "Enter an organization name")
        org.name = name[:160]
    if body.website is not None:
        site = body.website.strip()
        if site and not re.match(r"^(https?://)?[^\s/]+\.[^\s]+$", site):
            raise HTTPException(422, "Enter a valid URL")
        org.website = site[:200]
    if body.phone is not None:
        org.phone = body.phone.strip()[:40]
    if body.icon is not None:
        if body.icon and (not body.icon.startswith("data:image/") or len(body.icon) > MAX_LOGO * 4 // 3 + 100):
            raise HTTPException(422, "Use a PNG, JPEG, GIF or WebP logo under 400 KB.")
        org.icon = body.icon
    pdb.commit()
    return _payload(pdb, org, me)


# ---------------------------------------------------------------- the team
class EntityRole(BaseModel):
    entity: str
    role: str


class InviteBody(BaseModel):
    email: str
    role: str = "admin"
    default_entity_role: str = "manager"
    entities: list[EntityRole] = []
    given_name: str = ""
    family_name: str = ""
    # A firm's Invite Colleague → Assign Clients: a role per client (Admin / Accountant / Associate / No Access).
    clients: list[EntityRole] = []


def _send_invite(pdb: Session, request: Request, org: Organization, emp: Employee, inviter: Identity) -> platform.OutboxEmail:
    from .auth import SUPPORT, _origin

    token = platform.new_token()
    emp.invite_hash, emp.invited_at, emp.invited_by = _hash(token), _now(), inviter.id
    pdb.flush()
    url = f"{_origin(request)}/start/setup?t={token}"  # Kira: /onboard/join?t= → /start/setup?t=
    clients = []
    if org.kind == "accounting_firm":
        # Kira: a colleague given access to a client gets "You're invited — X added you to a client on Kira".
        rows = pdb.execute(select(LegalEntity.name).join(platform.Affiliation, platform.Affiliation.legal_entity_id == LegalEntity.id)
                           .join(platform.AffiliationAccess, platform.AffiliationAccess.affiliation_id == platform.Affiliation.id)
                           .where(platform.AffiliationAccess.employee_id == emp.id, platform.AffiliationAccess.role != "noaccess")
                           .order_by(LegalEntity.name)).scalars().all()
        clients = list(rows)
    if clients:
        subject, html, text = mailer.client_access_email(url, inviter.name, org.name, clients, SUPPORT)
    else:
        subject, html, text = mailer.invite_email(url, org.name, inviter.first_name or inviter.name, inviter.name, SUPPORT)
    return mailer.send(pdb, emp.email, subject, html, text)


def _sent(record: platform.OutboxEmail, request: Request, pdb: Session) -> dict:
    from .auth import _is_local

    out = {"email_sent": record.sent}
    if not record.sent:
        out["email_error"] = record.error or ("" if mailer.is_configured(pdb) else "not_configured")
        if _is_local(request):
            out["outbox_id"] = record.id
    return out


NO_MAIL = "Couldn’t send invite. Kira can’t send email right now — please try again later."


def _require_mail(pdb: Session) -> None:
    """Kira always emails an invitation; Kira sends them through the organization's Gmail (Gmail API), so without a
    connected mailbox nothing is invited (unless KIRA_DEMO_OUTBOX=1 is enabled for demo environments)."""
    if os.getenv("KIRA_DEMO_OUTBOX") == "1":
        return
    if not mailer.is_configured(pdb):
        raise HTTPException(503, NO_MAIL)


@router.post("/{slug}/invitations")
def send_invitation(slug: str, body: InviteBody, request: Request, pdb: Session = Depends(get_platform_db)):
    """Add Team Member → Send Invite: Email Address, Organization Role, and Entity Access (a role per entity)."""
    identity = _identity(request)
    org, me = _load(pdb, slug, identity)
    if org.kind == "accounting_firm":
        _firm_manager(me)
        if me.role != "admin" and body.role == "admin":
            raise HTTPException(403, "Only a firm admin can add another admin.")
    else:
        _admin(me)
    email = body.email.strip().lower()
    if not EMAIL.match(email):
        raise HTTPException(422, "Enter a valid email address.")
    if body.role not in _org_roles(org) or body.default_entity_role not in platform.ENTITY_ROLES:
        raise HTTPException(422, "Choose a role.")
    existing = pdb.scalar(select(Employee).where(Employee.organization_id == org.id, Employee.email == email))
    if existing is None:
        _require_mail(pdb)
    if existing is not None:
        raise HTTPException(409, f"{email} is already a member of your team." if existing.status == "active" else f"{email} has already been invited to your team.")
    emp = Employee(organization_id=org.id, email=email, given_name=body.given_name.strip()[:80], family_name=body.family_name.strip()[:80],
                   role=body.role, default_entity_role=body.default_entity_role, status="pending")
    pdb.add(emp)
    pdb.flush()
    if org.kind == "accounting_firm":
        by_slug = {b.slug: a for b, a in platform.firm_clients(pdb, org) if a is not None}
        for c in body.clients:
            if c.role not in platform.CLIENT_ACCESS_ROLES or c.entity not in by_slug:
                raise HTTPException(422, "Choose a role.")
            if c.role != "noaccess" and body.role != "admin":
                pdb.add(platform.AffiliationAccess(affiliation_id=by_slug[c.entity].id, employee_id=emp.id, role=c.role))
    chosen = {e.entity: e.role for e in body.entities}
    for b in pdb.scalars(select(LegalEntity).where(LegalEntity.organization_id == org.id)).all():
        role = chosen.get(b.slug, body.default_entity_role)
        if role not in platform.ENTITY_ROLES:
            raise HTTPException(422, "Choose a role.")
        if role != "noaccess":
            pdb.add(PendingAccess(employee_id=emp.id, legal_entity_id=b.id, role=role))
    record = _send_invite(pdb, request, org, emp, identity)
    if not record.sent and mailer.is_configured(pdb):
        # Kira: an invite exists only once it's sent; the dialog stays open with "Couldn't send invite."
        pdb.execute(delete(PendingAccess).where(PendingAccess.employee_id == emp.id))
        pdb.execute(delete(platform.AffiliationAccess).where(platform.AffiliationAccess.employee_id == emp.id))
        pdb.delete(emp)
        pdb.commit()
        raise HTTPException(502, f"Couldn’t send invite. {record.error or 'Try again.'}")
    pdb.commit()
    out = {**_payload(pdb, org, me), **_sent(record, request, pdb), "invited": emp.public_id}
    if org.kind == "accounting_firm":
        # Kira' snackbar: "<Name> was given <Role> access to <Firm>"
        who = " ".join(x for x in (emp.given_name, emp.family_name) if x) or emp.email
        label = {"admin": "Admin", "accountmanager": "Account Manager", "limited": "Associate"}[body.role]
        out["message"] = f"{who} was given {label} access to {org.name}"
    return out


@router.post("/{slug}/invitations/{employee_id}/resend")
def resend_invitation(slug: str, employee_id: str, request: Request, pdb: Session = Depends(get_platform_db)):
    identity = _identity(request)
    org, me = _load(pdb, slug, identity)
    _admin(me)
    emp = _employee(pdb, org, employee_id)
    if emp.status != "pending":
        raise HTTPException(409, "Pending invite not found")
    if os.getenv("KIRA_DEMO_OUTBOX") != "1" and not mailer.is_configured(pdb):
        raise HTTPException(503, "The invite was not resent. Kira can’t send email right now — please try again later.")
    before = (emp.invite_hash, emp.invited_at, emp.invited_by)
    record = _send_invite(pdb, request, org, emp, identity)
    if not record.sent and mailer.is_configured(pdb):
        # Kira' "Resend invite failed — The invite was not resent.": the link already emailed keeps working.
        emp.invite_hash, emp.invited_at, emp.invited_by = before
        pdb.commit()
        raise HTTPException(502, f"The invite was not resent. {record.error or ''}".strip())
    pdb.commit()
    return {**_payload(pdb, org, me), **_sent(record, request, pdb)}


@router.delete("/{slug}/invitations/{employee_id}")
def revoke_invitation(slug: str, employee_id: str, request: Request, pdb: Session = Depends(get_platform_db)):
    org, me = _load(pdb, slug, _identity(request))
    _admin(me)
    emp = _employee(pdb, org, employee_id)
    if emp.status != "pending":
        raise HTTPException(409, "Pending invite not found")
    pdb.execute(delete(PendingAccess).where(PendingAccess.employee_id == emp.id))
    pdb.delete(emp)
    pdb.commit()
    return _payload(pdb, org, me)


class EmployeeChange(BaseModel):
    role: str | None = None
    default_entity_role: str | None = None


@router.patch("/{slug}/employees/{employee_id}")
def update_employee(slug: str, employee_id: str, body: EmployeeChange, request: Request, pdb: Session = Depends(get_platform_db)):
    org, me = _load(pdb, slug, _identity(request))
    emp = _employee(pdb, org, employee_id)
    if org.kind == "accounting_firm":
        _firm_manager(me)
        if me.role != "admin" and (body.role == "admin" or emp.role == "admin"):
            raise HTTPException(403, "Only a firm admin can change an admin.")
    else:
        _admin(me)
    if body.role is not None:
        if body.role not in _org_roles(org):
            raise HTTPException(422, "Choose a role.")
        if emp.role == "admin" and body.role != "admin" and emp.status == "active" and _admins(pdb, org) <= 1:
            raise HTTPException(409, "An organization needs at least one admin.")
        emp.role = body.role
    if body.default_entity_role is not None:
        if body.default_entity_role not in platform.ENTITY_ROLES:
            raise HTTPException(422, "Choose a role.")
        emp.default_entity_role = body.default_entity_role
    if org.kind == "accounting_firm":
        platform.sync_firm_access(pdb, org)
    pdb.commit()
    return _payload(pdb, org, me)


@router.delete("/{slug}/employees/{employee_id}")
def remove_employee(slug: str, employee_id: str, request: Request, pdb: Session = Depends(get_platform_db)):
    """Remove: "Team member will be removed from this organization." Their access to every entity goes with it."""
    org, me = _load(pdb, slug, _identity(request))
    _admin(me)
    emp = _employee(pdb, org, employee_id)
    if emp.role == "admin" and emp.status == "active" and _admins(pdb, org) <= 1:
        # Kira' wording (its server answers "no active visible administrators"; the app shows these).
        raise HTTPException(409, "You can’t leave this organization because you’re the only active administrator. Promote another administrator first, then try again."
                            if emp.id == me.id else
                            "You can’t remove this team member because they’re the only active administrator. Promote another administrator first, then try again.")
    ids = [b.id for b in pdb.scalars(select(LegalEntity).where(LegalEntity.organization_id == org.id)).all()]
    if emp.identity_id and ids:
        pdb.execute(delete(Membership).where(Membership.identity_id == emp.identity_id, Membership.legal_entity_id.in_(ids)))
    pdb.execute(delete(PendingAccess).where(PendingAccess.employee_id == emp.id))
    pdb.execute(delete(platform.AffiliationAccess).where(platform.AffiliationAccess.employee_id == emp.id))
    pdb.delete(emp)
    if org.kind == "accounting_firm":
        pdb.flush()
        platform.sync_firm_access(pdb, org)
    pdb.commit()
    if emp.id == me.id:
        return {"removed_self": True}
    return _payload(pdb, org, me)


class AccessBody(BaseModel):
    role: str


@router.put("/{slug}/employees/{employee_id}/entities/{entity}")
def set_entity_access(slug: str, employee_id: str, entity: str, body: AccessBody, request: Request, pdb: Session = Depends(get_platform_db)):
    """A team member's role on one entity: Manager, Read Only or No Access."""
    org, me = _load(pdb, slug, _identity(request))
    _admin(me)
    emp = _employee(pdb, org, employee_id)
    legal_entity = _legal_entity(pdb, org, entity)
    if body.role not in platform.ENTITY_ROLES:
        raise HTTPException(422, "Choose a role.")
    if emp.status == "pending":
        row = pdb.scalar(select(PendingAccess).where(PendingAccess.employee_id == emp.id, PendingAccess.legal_entity_id == legal_entity.id))
        if body.role == "noaccess":
            if row is not None:
                pdb.delete(row)
        elif row is None:
            pdb.add(PendingAccess(employee_id=emp.id, legal_entity_id=legal_entity.id, role=body.role))
        else:
            row.role = body.role
    else:
        row = pdb.scalar(select(Membership).where(Membership.identity_id == emp.identity_id, Membership.legal_entity_id == legal_entity.id))
        if body.role == "noaccess":
            if row is not None:
                others = pdb.scalar(select(func.count()).select_from(Membership).where(Membership.legal_entity_id == legal_entity.id, Membership.id != row.id)) or 0
                if not others:
                    raise HTTPException(409, "Someone has to keep access to this entity.")
                pdb.delete(row)
        elif row is None:
            pdb.add(Membership(identity_id=emp.identity_id, legal_entity_id=legal_entity.id, role=body.role))
        else:
            row.role = body.role
    pdb.commit()
    return _payload(pdb, org, me)


# ---------------------------------------------------------------- entities
class NewEntity(BaseModel):
    name: str
    website: str = ""
    country: str = "Malaysia"
    icon: str = ""


CURRENCY = {"Malaysia": "MYR", "Singapore": "SGD", "United States": "USD", "United Kingdom": "GBP", "Australia": "AUD", "Indonesia": "IDR",
            "Thailand": "THB", "Philippines": "PHP", "Hong Kong": "HKD", "Canada": "CAD", "India": "INR", "China": "CNY", "Japan": "JPY"}


@router.post("/{slug}/entities")
def add_entity(slug: str, body: NewEntity, request: Request, pdb: Session = Depends(get_platform_db)):
    """Add an entity to <org>: "Tell us about your entity to start automating its books." Entity Name, Website
    (Optional), Country, Upload Logo. The new entity starts at setup, like a new sign-up."""
    from . import settings

    identity = _identity(request)
    org, me = _load(pdb, slug, identity)
    _admin(me)
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "Enter an entity name.")
    if body.icon and not body.icon.startswith("data:image/"):
        raise HTTPException(422, "Use a PNG, JPEG, GIF or WebP logo.")
    legal_entity = platform.create_legal_entity(pdb, identity, name, website=body.website, organization=org, country=body.country,
                                        currency=CURRENCY.get(body.country, "MYR"))
    if body.icon:
        try:
            with books.use_legal_entity(legal_entity.slug), books.session_for(legal_entity.slug) as bdb:
                settings.update(bdb, {"entity": {"logo": body.icon}}, legal_entity.slug)
                bdb.commit()
        except Exception:
            pass
    return {**_payload(pdb, org, me), "created": legal_entity.slug}


class ResetBody(BaseModel):
    reason: str


@router.post("/{slug}/entities/{entity}/reset")
def start_over(slug: str, entity: str, body: ResetBody, request: Request, pdb: Session = Depends(get_platform_db)):
    """Start over: "This will completely reset <entity> on Kira." A reason is required, as on Kira."""
    org, me = _load(pdb, slug, _identity(request))
    _admin(me)
    if not body.reason.strip():
        raise HTTPException(422, "Please tell us why you are starting over")
    legal_entity = _legal_entity(pdb, org, entity)
    backup = platform.reset_legal_entity(pdb, legal_entity)
    return {**_payload(pdb, org, me), "reset": legal_entity.slug, "backup": backup.rsplit("/", 1)[-1].rsplit("\\", 1)[-1] if backup else ""}


# ---------------------------------------------------------------- an accounting firm's client list (Kira: /firm/@slug/list/YYYY/quarter/Q)
def _quarter_months(year: int, quarter: int) -> list[str]:
    return [f"{year}-{m:02d}" for m in range(3 * quarter - 2, 3 * quarter + 1)]


def _client_status(slug: str, year: int, quarter: int) -> dict:
    """The columns Kira shows for each client in a quarter: Setup, Comments, Proposals, Book, Schedule, Reconcile,
    Review, Report. Each is "todo" with a count (Kira' orange number), "done" (green tick) or "none" (grey tick)."""
    from . import review_checks
    from .models import Account, PeriodLock, Reconciliation, Transaction

    start = date(year, 3 * quarter - 2, 1)
    end = date(year + (quarter == 4), (3 * quarter) % 12 + 1, 1)
    today = date.today()
    ended = [m for m in _quarter_months(year, quarter) if date(int(m[:4]), int(m[5:]), 1) < today.replace(day=1)]
    out = {k: {"state": "none", "count": 0} for k in ("setup", "comments", "proposals", "book", "schedule", "reconcile", "review", "report")}
    try:
        with books.session_for(slug) as bdb:
            n = bdb.scalar(select(func.count()).select_from(Transaction).where(Transaction.status == "needs_review", Transaction.date >= start,
                                                                                 Transaction.date < end)) or 0
            out["book"] = {"state": "todo" if n else "done", "count": n}
            out["schedule"] = {"state": "done", "count": 0}
            cash = [a.id for a in bdb.scalars(select(Account).where(Account.subtype.in_(("bank", "credit_card")), Account.active.is_(True))).all()]
            done = {(r.account_id, r.month) for r in bdb.scalars(select(Reconciliation).where(Reconciliation.state == "finalized",
                                                                                                Reconciliation.month.in_(ended or ["-"]))).all()}
            used = set(bdb.scalars(select(Transaction.source_account_id).where(Transaction.date >= start, Transaction.date < end).distinct()).all())
            missing = sum(1 for a in cash if a in used for m in ended if (a, m) not in done)
            out["reconcile"] = {"state": "todo" if missing else "done", "count": missing}
            try:
                left = sum(1 for i in review_checks.items(bdb, min(today, end)) if not i.get("dismissed_at"))
            except Exception:
                left = 0
            out["review"] = {"state": "todo" if left else "done", "count": left}
            locked = set(bdb.scalars(select(PeriodLock.month).where(PeriodLock.month.in_(ended or ["-"]))).all())
            out["report"] = {"state": "done" if ended and len(locked) == len(ended) else "none", "count": 0}
    except Exception:
        pass
    return out


@router.get("/{slug}/clients")
def list_clients(slug: str, request: Request, year: int = 0, quarter: int = 0, pdb: Session = Depends(get_platform_db)):
    org, me = _load(pdb, slug, _identity(request))
    today = date.today()
    year = year or today.year
    quarter = quarter if 1 <= quarter <= 4 else (today.month - 1) // 3 + 1
    clients = []
    for b, aff in platform.firm_clients(pdb, org):
        status = _client_status(b.slug, year, quarter)
        if b.onboard_step:
            status["setup"] = {"state": "todo", "count": 1}
        creator = pdb.get(Identity, b.created_by) if b.created_by else None
        team = _client_team(pdb, b)
        clients.append({"slug": b.slug, "name": b.name, "icon": _entity_extras(b.slug)["icon"],
                        "email": b.contact_email or (team[0]["email"] if team else "") or f"{b.slug}@kira.local",
                        "contact": b.contact_name, "onboard_step": b.onboard_step or "", "status": status,
                        "affiliated": aff is not None, "plan": "",
                        "lead": {"name": creator.name, "email": creator.email} if creator else None})
    return {"organization": {"slug": org.slug, "name": org.name, "kind": org.kind, "icon": org.icon}, "me": {"role": me.role},
            "year": year, "quarter": quarter, "clients": clients}


# ---------------------------------------------------------------- a firm's clients (Kira: affiliations)
CLIENT_ROLES = {"client": ("admin", "manager"), "readonly": ("readonly", "readonly")}  # Invite Client → Role


def _client_team(pdb: Session, legal_entity: LegalEntity) -> list[dict]:
    """The client's own people (their organization's team), the firm's colleagues aside."""
    if not legal_entity.organization_id:
        return []
    out = []
    for e in pdb.scalars(select(Employee).where(Employee.organization_id == legal_entity.organization_id).order_by(Employee.created_at, Employee.id)).all():
        ident = pdb.get(Identity, e.identity_id) if e.identity_id else None
        given = e.given_name or (ident.first_name if ident else "")
        family = e.family_name or (ident.last_name if ident else "")
        out.append({"id": e.public_id, "email": e.email, "name": " ".join(x for x in (given, family) if x) or e.email,
                    "role": "client" if e.role == "admin" else "readonly", "status": e.status, "invited_at": _iso(e.invited_at)})
    return out


def _client(pdb: Session, firm: Organization, slug: str) -> tuple[LegalEntity, platform.Affiliation]:
    for b, aff in platform.firm_clients(pdb, firm):
        if b.slug == slug:
            if aff is None:
                raise HTTPException(409, "This client was added before Kira kept clients in their own organization. Start it over to move it.")
            return b, aff
    raise HTTPException(404, "Could not find the client. Refresh the page and try again.")


def _firm(pdb: Session, slug: str, request: Request) -> tuple[Organization, Employee, Identity]:
    identity = _identity(request)
    org, me = _load(pdb, slug, identity)
    if org.kind != "accounting_firm":
        raise HTTPException(404, "That firm isn't one of yours.")
    return org, me, identity


def _client_admin(pdb: Session, me: Employee, aff: platform.Affiliation) -> None:
    """Kira: changing a client's access or inviting its people needs Admin on that client (firm admins always are)."""
    _firm_manager(me)
    if platform.colleague_role(pdb, aff, me) != "admin":
        raise HTTPException(403, "Only an admin of this client can do that.")


def _client_payload(pdb: Session, firm: Organization, me: Employee, legal_entity: LegalEntity, aff: platform.Affiliation) -> dict:
    colleagues = []
    for e in pdb.scalars(select(Employee).where(Employee.organization_id == firm.id).order_by(Employee.created_at, Employee.id)).all():
        ident = pdb.get(Identity, e.identity_id) if e.identity_id else None
        given = e.given_name or (ident.first_name if ident else "")
        family = e.family_name or (ident.last_name if ident else "")
        colleagues.append({"id": e.public_id, "email": e.email, "name": " ".join(x for x in (given, family) if x) or e.email,
                           "role": platform.colleague_role(pdb, aff, e), "firm_role": platform.firm_role(e), "locked": e.role == "admin",
                           "status": e.status, "you": e.id == me.id})
    client_org = pdb.get(Organization, aff.client_org_id)
    return {"client": {"slug": legal_entity.slug, "name": legal_entity.name, "icon": _entity_extras(legal_entity.slug)["icon"],
                       "organization": client_org.slug if client_org else "", "onboard_step": legal_entity.onboard_step or "",
                       "team": _client_team(pdb, legal_entity)},
            "colleagues": colleagues, "me": {"role": platform.firm_role(me), "client_role": platform.colleague_role(pdb, aff, me)}}


@router.get("/{slug}/clients/{client}")
def read_client(slug: str, client: str, request: Request, pdb: Session = Depends(get_platform_db)):
    """Kira' Firm Settings → Clients → a client: its card, and the firm's Colleagues with their role on it."""
    firm, me, _ = _firm(pdb, slug, request)
    legal_entity, aff = _client(pdb, firm, client)
    return _client_payload(pdb, firm, me, legal_entity, aff)


class ClientEdit(BaseModel):
    name: str


class ClientLogo(BaseModel):
    icon: str  # a data: URL ("" removes it)


@router.post("/{slug}/clients/{client}/logo")
def upload_client_logo(slug: str, client: str, body: ClientLogo, request: Request, pdb: Session = Depends(get_platform_db)):
    """Edit → Upload Logo (Kira' UploadLegalEntityIcon), saved before the name."""
    from . import settings

    firm, me, _ = _firm(pdb, slug, request)
    legal_entity, aff = _client(pdb, firm, client)
    _client_admin(pdb, me, aff)
    with books.session_for(legal_entity.slug) as bdb:
        try:
            settings.update(bdb, {"entity": {"logo": body.icon}}, legal_entity.slug)
            bdb.commit()
        except (settings.SettingRefused, ValueError):
            raise HTTPException(422, "We couldn’t upload the logo. Please try again.") from None
    return _client_payload(pdb, firm, me, legal_entity, aff)


@router.patch("/{slug}/clients/{client}")
def edit_client(slug: str, client: str, body: ClientEdit, request: Request, pdb: Session = Depends(get_platform_db)):
    """Client Menu → Edit → Save (Kira' UpdateLegalEntity(id, name)): renames the client's entity — in Kira's list of
    businesses and in its books. The client's organization keeps its own name, as in Kira."""
    firm, me, _ = _firm(pdb, slug, request)
    legal_entity, aff = _client(pdb, firm, client)
    _client_admin(pdb, me, aff)
    name = body.name.strip()[:160]
    if not name:
        raise HTTPException(422, "Please enter your client’s legal name")
    from . import settings

    legal_entity.name = name
    # The books keep the name too (Settings → Entity, reports, invoices), as Settings' own rename does the other way.
    with books.session_for(legal_entity.slug) as bdb:
        try:
            settings.update(bdb, {"entity": {"name": name}}, legal_entity.slug)
            bdb.commit()
        except settings.SettingRefused as refusal:
            raise HTTPException(422, str(refusal)) from None
    pdb.commit()
    return _client_payload(pdb, firm, me, legal_entity, aff)


class ColleagueRole(BaseModel):
    role: str


@router.put("/{slug}/clients/{client}/colleagues/{employee_id}")
def set_colleague_role(slug: str, client: str, employee_id: str, body: ColleagueRole, request: Request, pdb: Session = Depends(get_platform_db)):
    """A colleague's role on one client (Kira: Admin / Accountant / Associate / No Access). Firm admins are always
    Admin; No Access removes the client from their list (Kira' DeleteEmployeeAffiliations)."""
    firm, me, _ = _firm(pdb, slug, request)
    legal_entity, aff = _client(pdb, firm, client)
    _client_admin(pdb, me, aff)
    emp = _employee(pdb, firm, employee_id)
    if emp.role == "admin":
        raise HTTPException(409, "Firm admins have admin access to every client.")
    if body.role not in platform.CLIENT_ACCESS_ROLES:
        raise HTTPException(422, "Choose a role.")
    row = pdb.scalar(select(platform.AffiliationAccess).where(platform.AffiliationAccess.affiliation_id == aff.id,
                                                               platform.AffiliationAccess.employee_id == emp.id))
    if body.role == "noaccess":
        if row is not None:
            pdb.delete(row)
    elif row is None:
        pdb.add(platform.AffiliationAccess(affiliation_id=aff.id, employee_id=emp.id, role=body.role))
    else:
        row.role = body.role
    pdb.flush()
    platform.sync_firm_access(pdb, firm)
    pdb.commit()
    return _client_payload(pdb, firm, me, legal_entity, aff)


class ClientInvite(BaseModel):
    given_name: str = ""
    family_name: str = ""
    email: str
    role: str = "client"  # client | readonly
    message: str = ""


@router.post("/{slug}/clients/{client}/invite")
def invite_client(slug: str, client: str, body: ClientInvite, request: Request, pdb: Session = Depends(get_platform_db)):
    """Kira' Invite Client (SendManagedOperatorInvitation): the client joins their own organization — as its admin
    with the Client role (all tools, comment, tag and share), or Read Only — and the firm's message goes in the email."""
    from .auth import SUPPORT, _origin

    firm, me, identity = _firm(pdb, slug, request)
    legal_entity, aff = _client(pdb, firm, client)
    _client_admin(pdb, me, aff)
    first, last, email = body.given_name.strip()[:80], body.family_name.strip()[:80], body.email.strip().lower()
    if not first:
        raise HTTPException(422, "Please enter your client’s first name")
    if not last:
        raise HTTPException(422, "Please enter your client’s last name")
    if not EMAIL.match(email):
        raise HTTPException(422, "Enter a valid email address.")
    if body.role not in CLIENT_ROLES:
        raise HTTPException(422, "Choose a role.")
    # Kira' InviteClientModal checks, in its order: yourself, your colleague, someone the client already has.
    if email == identity.email.lower():
        raise HTTPException(409, "You cannot invite yourself to your client’s legal entity")
    # A colleague is anyone on the firm's team who has joined or is still invited (Kira: Activated or Initialized).
    if pdb.scalar(select(Employee).where(Employee.organization_id == firm.id, func.lower(Employee.email) == email,
                                         Employee.status.in_(("active", "pending")))):
        raise HTTPException(409, "You cannot invite your colleague as a client.")
    existing = pdb.scalar(select(Employee).where(Employee.organization_id == aff.client_org_id, Employee.email == email))
    if existing is not None:
        raise HTTPException(409, "You are already a member" if existing.status == "active" and existing.identity_id == identity.id
                            else "This person has already been invited")
    _require_mail(pdb)
    org_role, entity_role = CLIENT_ROLES[body.role]
    client_org = pdb.get(Organization, aff.client_org_id)
    emp = Employee(organization_id=aff.client_org_id, email=email, given_name=first, family_name=last, role=org_role,
                   default_entity_role=entity_role, status="pending")
    pdb.add(emp)
    pdb.flush()
    for b in pdb.scalars(select(LegalEntity).where(LegalEntity.organization_id == aff.client_org_id, LegalEntity.archived_at.is_(None))).all():
        pdb.add(PendingAccess(employee_id=emp.id, legal_entity_id=b.id, role=entity_role))
    record = _send_client_invite(pdb, request, firm, legal_entity, emp, identity, body.message)
    if not record.sent and mailer.is_configured(pdb):
        pdb.execute(delete(PendingAccess).where(PendingAccess.employee_id == emp.id))
        pdb.delete(emp)
        pdb.commit()
        raise HTTPException(502, f"We’re sorry — Invites failed to send. {record.error or ''}".strip())
    if not legal_entity.contact_email:
        legal_entity.contact_name, legal_entity.contact_email = f"{first} {last}", email
    pdb.commit()
    return {**_client_payload(pdb, firm, me, legal_entity, aff), **_sent(record, request, pdb), "invited": emp.public_id}


def _send_client_invite(pdb: Session, request: Request, firm: Organization, legal_entity: LegalEntity, emp: Employee,
                        identity: Identity, message: str):
    """Email a client their invitation (a fresh link each time; the earlier one stops working)."""
    from .auth import SUPPORT, _origin

    token = platform.new_token()
    emp.invite_hash, emp.invited_at, emp.invited_by = _hash(token), _now(), identity.id
    pdb.flush()
    client_org = pdb.get(Organization, emp.organization_id)
    url = f"{_origin(request)}/start/setup?t={token}"
    sender_first = identity.first_name or identity.name
    subject, html, text = mailer.invite_email(url, client_org.name if client_org else legal_entity.name, sender_first, identity.name, SUPPORT,
                                              note=message, subject=f"{sender_first} from {firm.name} has invited you to {legal_entity.name} on Kira")
    return mailer.send(pdb, emp.email, subject, html, text)


def _client_invitee(pdb: Session, aff: platform.Affiliation, employee_id: str) -> Employee:
    emp = pdb.scalar(select(Employee).where(Employee.organization_id == aff.client_org_id, Employee.public_id == employee_id))
    if emp is None or emp.status != "pending":
        raise HTTPException(404, "This invitation has already been used or revoked.")
    return emp


def _default_client_message(legal_entity: LegalEntity, identity: Identity) -> str:
    """Kira resends with the dialog's default message (useDefaultClientMessage)."""
    return (f"Excited to share {legal_entity.name}’s finances on Kira! Stay up to date on your finances and monthly reports."
            f"\n\nBest,\n{identity.first_name or identity.name}")


@router.post("/{slug}/clients/{client}/invitations/{employee_id}/resend")
def resend_client_invitation(slug: str, client: str, employee_id: str, request: Request, pdb: Session = Depends(get_platform_db)):
    """Invite Client → View All Clients → ⋮ Resend Invitation (Kira' ResendManagedOperatorInvitation) → "Invitation Resent"."""
    firm, me, identity = _firm(pdb, slug, request)
    legal_entity, aff = _client(pdb, firm, client)
    _client_admin(pdb, me, aff)
    emp = _client_invitee(pdb, aff, employee_id)
    _require_mail(pdb)
    before = (emp.invite_hash, emp.invited_at, emp.invited_by)
    record = _send_client_invite(pdb, request, firm, legal_entity, emp, identity, _default_client_message(legal_entity, identity))
    if not record.sent and mailer.is_configured(pdb):
        emp.invite_hash, emp.invited_at, emp.invited_by = before  # the link already emailed keeps working
        pdb.commit()
        raise HTTPException(502, f"The invitation was not resent. {record.error or ''}".strip())
    pdb.commit()
    return {**_client_payload(pdb, firm, me, legal_entity, aff), **_sent(record, request, pdb)}


@router.delete("/{slug}/clients/{client}/invitations/{employee_id}")
def revoke_client_invitation(slug: str, client: str, employee_id: str, request: Request, pdb: Session = Depends(get_platform_db)):
    """Invite Client → View All Clients → ⋮ Revoke Invitation… → "Are you sure you want to revoke this invitation?" → Revoke
    (Kira' CancelInvitation): the link stops working and the client's place on their team goes."""
    firm, me, _ = _firm(pdb, slug, request)
    legal_entity, aff = _client(pdb, firm, client)
    _client_admin(pdb, me, aff)
    emp = _client_invitee(pdb, aff, employee_id)
    pdb.execute(delete(PendingAccess).where(PendingAccess.employee_id == emp.id))
    pdb.delete(emp)
    pdb.commit()
    return _client_payload(pdb, firm, me, legal_entity, aff)


class ClientRemoval(BaseModel):
    reason: str


@router.post("/{slug}/clients/{client}/remove")
def remove_client(slug: str, client: str, body: ClientRemoval, request: Request, pdb: Session = Depends(get_platform_db)):
    """Kira' Remove Client Affiliation: "<Client> will be archived. Your firm and the client will lose access
    immediately, but its data will be retained." A reason is required."""
    firm, me, identity = _firm(pdb, slug, request)
    _admin(me)
    legal_entity, aff = _client(pdb, firm, client)
    if not body.reason.strip():
        raise HTTPException(422, "Please tell us why you are removing this client.")
    platform.remove_affiliation(pdb, aff, identity, body.reason)
    pdb.commit()
    return {"removed": legal_entity.slug}


class ClientEntity(BaseModel):
    name: str
    website: str = ""
    country: str = ""


@router.post("/{slug}/clients/{client}/entities")
def add_client_entity(slug: str, client: str, body: ClientEntity, request: Request, pdb: Session = Depends(get_platform_db)):
    """The client row's Add Entity: another entity in the client's organization (a subsidiary), kept by the firm
    through its own affiliation. The client's team gets their default role on it, as on any new entity."""
    firm, me, identity = _firm(pdb, slug, request)
    legal_entity, aff = _client(pdb, firm, client)
    _client_admin(pdb, me, aff)
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "Please enter the entity’s name")
    client_org = pdb.get(Organization, aff.client_org_id)
    made = platform.create_legal_entity(pdb, identity, name, website=body.website, organization=client_org,
                                    country=(body.country or legal_entity.country).strip()[:80])
    # create_business gave the firm admin a plain membership; the firm reaches it through an affiliation instead.
    pdb.execute(delete(Membership).where(Membership.legal_entity_id == made.id, Membership.identity_id == identity.id,
                                         Membership.affiliation_id.is_(None)))
    pdb.add(platform.Affiliation(firm_id=firm.id, client_org_id=aff.client_org_id, legal_entity_id=made.id, created_by=identity.id))
    pdb.flush()
    platform.sync_firm_access(pdb, firm)
    pdb.commit()
    member = pdb.scalar(select(Membership).where(Membership.identity_id == identity.id, Membership.legal_entity_id == made.id))
    if member is not None:
        platform.legal_entity_user(identity, platform.books_role(pdb, identity.id, member, made), made.slug)
    return {"slug": made.slug, "name": made.name}


@router.get("/{slug}/colleagues/{employee_id}")
def read_colleague(slug: str, employee_id: str, request: Request, pdb: Session = Depends(get_platform_db)):
    """Kira' Firm Settings → Colleagues → a colleague: their Firm Role and each client's role ("<First>'s Clients").
    Firm admins are Admin (locked) on every client."""
    firm, me, _ = _firm(pdb, slug, request)
    emp = _employee(pdb, firm, employee_id)
    clients = []
    for b, aff in platform.firm_clients(pdb, firm):
        if aff is None:
            continue
        role = platform.colleague_role(pdb, aff, emp)
        if role == "noaccess":
            continue
        clients.append({"slug": b.slug, "name": b.name, "icon": _entity_extras(b.slug)["icon"], "role": role, "locked": emp.role == "admin"})
    ident = pdb.get(Identity, emp.identity_id) if emp.identity_id else None
    given = emp.given_name or (ident.first_name if ident else "")
    family = emp.family_name or (ident.last_name if ident else "")
    return {"colleague": {"id": emp.public_id, "email": emp.email, "given_name": given, "name": " ".join(x for x in (given, family) if x) or emp.email,
                          "firm_role": platform.firm_role(emp), "status": emp.status, "you": emp.id == me.id},
            "clients": clients, "me": {"role": platform.firm_role(me)},
            "all_clients": [{"slug": b.slug, "name": b.name, "icon": _entity_extras(b.slug)["icon"]} for b, a in platform.firm_clients(pdb, firm) if a]}
