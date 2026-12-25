"""The platform: people, businesses and who belongs to which — kept apart from any one business's books.

Kira signs a person in once (an identity, by email) and lets them work in every business (legal entity)
they belong to; each business's books are separate. Kira does the same: this database holds identities,
businesses, memberships, sign-in sessions and one-time sign-in links, and app/db.py opens the right
business's database for each request.

The books Kira had before it held several businesses become the first business, and the people who could
sign in to them become its members, the first time this runs.
"""
from __future__ import annotations

import json
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, create_engine, delete, inspect, select, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from . import db as books

PLATFORM_URL = os.getenv("KIRA_PLATFORM_DB", "sqlite:///" + os.path.join(books.BACKEND_DIR, "kira_platform.db").replace("\\", "/"))


class PlatformBase(DeclarativeBase):
    pass


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Identity(PlatformBase):
    """A person, known by email. They sign in with one-time links; there is no password."""
    __tablename__ = "identities"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(160), unique=True)
    first_name: Mapped[str] = mapped_column(String(80), default="")
    last_name: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    # Runs Kira itself (its email settings); set with `python -m backend.app.kira_admin grant <email>`, never in the app.
    platform_admin: Mapped[bool] = mapped_column(Boolean, default=False)

    @property
    def name(self) -> str:
        return " ".join(p for p in (self.first_name, self.last_name) if p).strip() or self.email.split("@")[0]


class Organization(PlatformBase):
    """Kira' organization: the account a person's businesses (legal entities) and team belong to. Recorded in the
    user's Kira account 2026-11-15 (my.kira.local/organization/@slug): its own name, website, logo and slug (the
    first entity's), team members with an organization role (Admin / Read Only) and a default entity role, and the
    entities. `kind` is Kira' OrganizationKind: "operator" (a business, shown as "Business"; a firm's client is one too),
    or "accounting_firm" (Kira' AccountingFirm, which Kira sends to its client list)."""
    __tablename__ = "organizations"
    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    website: Mapped[str] = mapped_column(String(200), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    icon: Mapped[str] = mapped_column(Text, default="")  # a data: URL, as Kira' uploadOrganizationIcon(iconBase64)
    kind: Mapped[str] = mapped_column(String(20), default="operator")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("identities.id"), nullable=True)
    # Kira' readOrganizationPreferences.negativeNumberFormat (Firm Settings → Accounting → Number format): the
    # default every entity of the organization (and every client of a firm) shows until it picks its own.
    negative_number_format: Mapped[str] = mapped_column(String(20), default="minus")  # minus | parentheses


# Kira' role ids (ListOrganizationRoleOptions): com.kira.roles.organization.{admin,readonly} and
# com.kira.roles.legalentity.{manager,readonly,noaccess}.
ORG_ROLES = ("admin", "readonly")
# An accounting firm's roles (Kira): Admin, Account Manager, Associate ("limited").
FIRM_ROLES = ("admin", "accountmanager", "limited")
# A colleague's role on one client (Kira' affiliation roles); no row = No Access.
CLIENT_ACCESS_ROLES = ("admin", "accountant", "associate", "noaccess")
ENTITY_ROLES = ("manager", "readonly", "noaccess")


class Employee(PlatformBase):
    """A person on an organization's team (Kira: Employee): their organization role, the role they get on every new
    entity (defaultEntityRole), and whether they have joined ("active") or only been invited ("pending").
    `public_id` is the id in Kira-style addresses (/organization/@slug/team/<id>)."""
    __tablename__ = "employees"
    __table_args__ = (UniqueConstraint("organization_id", "email"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    public_id: Mapped[str] = mapped_column(String(36), unique=True, default=lambda: str(uuid.uuid4()))
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    identity_id: Mapped[int | None] = mapped_column(ForeignKey("identities.id"), nullable=True, index=True)
    email: Mapped[str] = mapped_column(String(160))
    given_name: Mapped[str] = mapped_column(String(80), default="")
    family_name: Mapped[str] = mapped_column(String(80), default="")
    role: Mapped[str] = mapped_column(String(20), default="readonly")
    default_entity_role: Mapped[str] = mapped_column(String(20), default="manager")
    status: Mapped[str] = mapped_column(String(20), default="active")  # active | pending
    invite_hash: Mapped[str] = mapped_column(String(64), default="", index=True)
    invited_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    invited_by: Mapped[int | None] = mapped_column(ForeignKey("identities.id"), nullable=True)
    last_active_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)

    @property
    def name(self) -> str:
        return " ".join(p for p in (self.given_name, self.family_name) if p).strip()


class PendingAccess(PlatformBase):
    """The entity roles an invitation will grant once accepted (Kira: SendInvitation's legalEntityRoles)."""
    __tablename__ = "pending_access"
    __table_args__ = (UniqueConstraint("employee_id", "legal_entity_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    legal_entity_id: Mapped[int] = mapped_column(ForeignKey("legal_entities.id"))
    role: Mapped[str] = mapped_column(String(20), default="manager")


class LegalEntity(PlatformBase):
    """A business (Kira: legal entity) with its own books in its own database."""
    __tablename__ = "legal_entities"
    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    organization_id: Mapped[int | None] = mapped_column(ForeignKey("organizations.id"), nullable=True, index=True)
    country: Mapped[str] = mapped_column(String(80), default="")
    db_url: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("identities.id"), nullable=True)
    website: Mapped[str] = mapped_column(String(200), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    business_types: Mapped[str] = mapped_column(Text, default="[]")
    # Kira' LegalEntityOnboarding: where the books come from, and how far setup has got.
    # setup: "choose" (the Customize-your-setup card is waiting), "importing" (the setup wizard), "done".
    setup: Mapped[str] = mapped_column(String(20), default="done")
    ledger_source: Mapped[str] = mapped_column(String(30), default="")
    chart_document_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    chart_applied_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    books_start_at: Mapped[str] = mapped_column(String(10), default="")
    opening_balances_skipped: Mapped[bool] = mapped_column(Boolean, default=False)
    opening_balances_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    setup_finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Kira' PLG checkpoint while signing up (/join/business/@slug): "chart_upload" (Manual Upload chosen), "banks",
    # "other", "invite" (a firm's client); "" once Kira is activated.
    onboard_step: Mapped[str] = mapped_column(String(20), default="")
    # A firm's client (Kira' Invite your client): who the firm keeps the books for.
    contact_name: Mapped[str] = mapped_column(String(160), default="")
    contact_email: Mapped[str] = mapped_column(String(160), default="")
    archived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Notification(PlatformBase):
    """Kira' web notification: someone commented on, mentioned you in, or assigned you a thread. Shown as a card
    that pops up in Kira (status unread → received → read), and listed for the person it's for."""
    __tablename__ = "notifications"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    identity_id: Mapped[int] = mapped_column(ForeignKey("identities.id"), index=True)
    legal_entity: Mapped[str] = mapped_column(String(80), default="", index=True)
    event_type: Mapped[str] = mapped_column(String(30), default="ObjectComment")
    message: Mapped[str] = mapped_column(Text, default="")
    target: Mapped[str] = mapped_column(String(300), default="")
    actor_name: Mapped[str] = mapped_column(String(120), default="")
    actor_email: Mapped[str] = mapped_column(String(160), default="")
    status: Mapped[str] = mapped_column(String(12), default="unread")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now, index=True)


class Membership(PlatformBase):
    __tablename__ = "memberships"
    __table_args__ = (UniqueConstraint("identity_id", "legal_entity_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    identity_id: Mapped[int] = mapped_column(ForeignKey("identities.id"), index=True)
    legal_entity_id: Mapped[int] = mapped_column(ForeignKey("legal_entities.id"), index=True)
    # The entity role (Kira): "manager" or "readonly"; no row is "noaccess". Older rows say admin/member (= manager).
    role: Mapped[str] = mapped_column(String(20), default="manager")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    # Set when the access comes from an accounting firm's affiliation with this business (Kira: the firm's colleagues
    # reach a client's entity through the affiliation, not as members of the client's organization).
    affiliation_id: Mapped[int | None] = mapped_column(ForeignKey("affiliations.id"), nullable=True, index=True)


class ReportAutomation(PlatformBase):
    """Kira' ReportAutomationSettings (Firm Settings → Accounting → Scheduled reports): per organization and interval
    (month | quarter), the firm's default (legal_entity_id NULL) or one client's own schedule (legal_entity_id set,
    edited from the client's books). Auto-create draft makes the completed period's report on the 1st of the next;
    Auto-publish draft / final share it with the client on the chosen day (2nd–28th)."""

    __tablename__ = "report_automation"
    __table_args__ = (UniqueConstraint("organization_id", "legal_entity_id", "interval"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    legal_entity_id: Mapped[int | None] = mapped_column(ForeignKey("legal_entities.id"), nullable=True, index=True)
    interval: Mapped[str] = mapped_column(String(10))  # month | quarter
    auto_create_draft: Mapped[bool] = mapped_column(Boolean, default=False)
    auto_publish_draft: Mapped[bool] = mapped_column(Boolean, default=False)
    auto_publish_draft_day: Mapped[int] = mapped_column(Integer, default=8)
    auto_publish_final: Mapped[bool] = mapped_column(Boolean, default=False)
    auto_publish_final_day: Mapped[int] = mapped_column(Integer, default=15)
    # When Auto-create draft was last turned on: a period whose 1st came before it isn't made after the fact.
    create_enabled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("identities.id"), nullable=True)


class Affiliation(PlatformBase):
    """An accounting firm keeping a client's books (Kira' firm affiliation, AffiliateType Accounting). The client's
    entity lives in the client's own organization; the firm reaches it through this. Removing it (Kira' Remove
    Client Affiliation) archives the entity: the firm and the client lose access, the books are kept."""

    __tablename__ = "affiliations"
    id: Mapped[int] = mapped_column(primary_key=True)
    firm_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    client_org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), index=True)
    legal_entity_id: Mapped[int] = mapped_column(ForeignKey("legal_entities.id"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="active")  # active | removed
    created_by: Mapped[int | None] = mapped_column(ForeignKey("identities.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    removed_by: Mapped[int | None] = mapped_column(ForeignKey("identities.id"), nullable=True)
    removed_reason: Mapped[str] = mapped_column(Text, default="")


class AffiliationAccess(PlatformBase):
    """A firm colleague's role on one client, when it isn't their default (Kira' Firm Settings → Clients →
    Colleagues). Firm admins are always Admin there."""

    __tablename__ = "affiliation_access"
    __table_args__ = (UniqueConstraint("affiliation_id", "employee_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    affiliation_id: Mapped[int] = mapped_column(ForeignKey("affiliations.id"), index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"), index=True)
    role: Mapped[str] = mapped_column(String(20), default="noaccess")  # admin | accountant | associate | noaccess


class PlatformSession(PlatformBase):
    """A signed-in browser. Only a hash of the token is stored. `business` is the one it last worked in."""
    __tablename__ = "platform_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    identity_id: Mapped[int] = mapped_column(ForeignKey("identities.id"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    legal_entity: Mapped[str] = mapped_column(String(80), default="")


class MagicLink(PlatformBase):
    """A one-time sign-in link (Kira: "Here is your one-time link to access Kira without a password.")."""
    __tablename__ = "magic_links"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    email: Mapped[str] = mapped_column(String(160), index=True)
    purpose: Mapped[str] = mapped_column(String(20))  # login|signup
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class OutboxEmail(PlatformBase):
    """Every email Kira sends, kept briefly; when no mail server is set up, this is the only copy."""
    __tablename__ = "outbox"
    id: Mapped[int] = mapped_column(primary_key=True)
    to: Mapped[str] = mapped_column(String(160), index=True)
    subject: Mapped[str] = mapped_column(String(200))
    html: Mapped[str] = mapped_column(Text)
    text: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    sent: Mapped[bool] = mapped_column(Boolean, default=False)
    error: Mapped[str] = mapped_column(Text, default="")


class PlatformSetting(PlatformBase):
    __tablename__ = "platform_settings"
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default="")


engine = books.memory_map(create_engine(PLATFORM_URL, connect_args={"check_same_thread": False} if PLATFORM_URL.startswith("sqlite") else {}))
PlatformSessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_platform_db():
    db = PlatformSessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------------------------------------------------------------- slugs
def slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s[:60].strip("-") or "business"


RESERVED = {"api", "login", "start", "join", "welcome", "signup", "setup", "onboard", "assets", "logout", "organization", "firm"}


def unique_slug(db: Session, name: str, model=None) -> str:
    model = model or LegalEntity
    base = slugify(name)
    slug, n = base, 2
    while slug in RESERVED or db.scalar(select(model.id).where(model.slug == slug)):
        slug, n = f"{base}-{n}", n + 1
    return slug


# ---------------------------------------------------------------- the registry app/db.py asks
def _resolve(slug: str) -> str | None:
    with PlatformSessionLocal() as db:
        return db.scalar(select(LegalEntity.db_url).where(LegalEntity.slug == slug))


def setting(db: Session, key: str, default: str = "") -> str:
    row = db.get(PlatformSetting, key)
    return row.value if row else default


def set_setting(db: Session, key: str, value: str) -> None:
    row = db.get(PlatformSetting, key)
    if row:
        row.value = value
    else:
        db.add(PlatformSetting(key=key, value=value))


def _migrate() -> None:
    """Columns added after a platform database was first made (SQLite's create_all never alters tables)."""
    added = {"legal_entities": {"organization_id": "INTEGER", "country": "VARCHAR(80) DEFAULT ''", "onboard_step": "VARCHAR(20) DEFAULT ''",
                            "contact_name": "VARCHAR(160) DEFAULT ''", "contact_email": "VARCHAR(160) DEFAULT ''",
                            "archived_at": "DATETIME"},
             "memberships": {"affiliation_id": "INTEGER"},
             "identities": {"platform_admin": "BOOLEAN DEFAULT 0"},
             "organizations": {"negative_number_format": "VARCHAR(20) DEFAULT 'minus'"},
             "report_automation": {"create_enabled_at": "DATETIME"}}
    insp = inspect(engine)
    with engine.begin() as conn:
        for table, cols in added.items():
            if not insp.has_table(table):
                continue
            have = {c["name"] for c in insp.get_columns(table)}
            for col, ddl in cols.items():
                if col not in have:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}"))
        if insp.has_table("organizations"):  # Kira' Operator / AccountingFirm, which Kira called "business" / "firm" until 2026-11-19
            conn.execute(text("UPDATE organizations SET kind = 'operator' WHERE kind = 'business'"))
            conn.execute(text("UPDATE organizations SET kind = 'accounting_firm' WHERE kind = 'firm'"))  # Kira' AccountingFirm


_LEGACY_BOOKS_DIR = os.path.join(books.BACKEND_DIR, "businesses")


def _rename_to_legal_entities() -> None:
    """Kira called each company's books a "business" until 2026-11-19; Kira calls them legal entities, and so does
    Kira now. Rename a platform database made before then in place: the table, its foreign-key columns, the session's
    entity, the indexes, and (unless a folder was chosen with KIRA_LEGAL_ENTITY_DIR) the folder of books files."""
    insp = inspect(engine)
    if insp.has_table("businesses") and not insp.has_table("legal_entities"):
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE businesses RENAME TO legal_entities"))
            for table, old, new in (("memberships", "business_id", "legal_entity_id"), ("pending_access", "business_id", "legal_entity_id"),
                                    ("affiliations", "business_id", "legal_entity_id"), ("platform_sessions", "business", "legal_entity")):
                if insp.has_table(table) and old in {c["name"] for c in insp.get_columns(table)}:
                    conn.execute(text(f"ALTER TABLE {table} RENAME COLUMN {old} TO {new}"))
            for old, table, col in (("ix_businesses_organization_id", "legal_entities", "organization_id"),
                                    ("ix_memberships_business_id", "memberships", "legal_entity_id"),
                                    ("ix_affiliations_business_id", "affiliations", "legal_entity_id")):
                conn.execute(text(f"DROP INDEX IF EXISTS {old}"))
                if inspect(conn).has_table(table):
                    conn.execute(text(f"CREATE INDEX IF NOT EXISTS ix_{table}_{col} ON {table} ({col})"))
    old_dir, new_dir = os.path.normcase(os.path.abspath(_LEGACY_BOOKS_DIR)), os.path.normcase(os.path.abspath(books.LEGAL_ENTITY_DIR))
    if os.getenv("KIRA_LEGAL_ENTITY_DIR") or old_dir == new_dir or not os.path.isdir(_LEGACY_BOOKS_DIR) or os.path.exists(books.LEGAL_ENTITY_DIR):
        return
    if not inspect(engine).has_table("legal_entities"):
        return
    try:
        os.rename(_LEGACY_BOOKS_DIR, books.LEGAL_ENTITY_DIR)
    except OSError:
        return  # a file is held open somewhere: the books stay where they are (their rows still point there)
    with engine.begin() as conn:
        for eid, url in conn.execute(text("SELECT id, db_url FROM legal_entities")).all():
            path = url[len("sqlite:///"):] if url.startswith("sqlite:///") else ""
            if path and os.path.normcase(os.path.dirname(os.path.abspath(path))) == old_dir:
                moved = os.path.join(books.LEGAL_ENTITY_DIR, os.path.basename(path)).replace("\\", "/")
                conn.execute(text("UPDATE legal_entities SET db_url = :u WHERE id = :i"), {"u": "sqlite:///" + moved, "i": eid})


def bootstrap(prepare) -> None:
    """Create the platform tables; the first time, register the existing books as the first business
    and bring its people (and their signed-in browsers) across. Every business ends up in an organization."""
    _rename_to_legal_entities()
    PlatformBase.metadata.create_all(bind=engine)
    _migrate()
    books.configure(_resolve, prepare)
    with PlatformSessionLocal() as db:
        first = db.scalar(select(LegalEntity).order_by(LegalEntity.id).limit(1))
        if first is None:
            first = _adopt_existing_books(db)
        books.set_default_legal_entity(first.slug)
        adopt_organizations(db)


def adopt_organizations(db: Session) -> None:
    """Give every business without an organization one of its own (named and slugged after it, as Kira names a new
    organization after its first entity), with its members as the team: admins as organization admins."""
    for legal_entity in db.scalars(select(LegalEntity).where(LegalEntity.organization_id.is_(None)).order_by(LegalEntity.id)).all():
        org = Organization(slug=unique_slug(db, legal_entity.slug, Organization), name=legal_entity.name, website=legal_entity.website,
                           phone=legal_entity.phone, created_by=legal_entity.created_by)
        db.add(org)
        db.flush()
        legal_entity.organization_id = org.id
        for m in db.scalars(select(Membership).where(Membership.legal_entity_id == legal_entity.id)).all():
            ident = db.get(Identity, m.identity_id)
            if ident is None:
                continue
            if employee_for(db, org.id, ident.id) is None:
                db.add(Employee(organization_id=org.id, identity_id=ident.id, email=ident.email, given_name=ident.first_name,
                                family_name=ident.last_name, role="admin" if m.role == "admin" else "readonly",
                                default_entity_role="manager", status="active"))
                db.flush()
            if m.role in ("admin", "member"):
                m.role = "manager"
    db.commit()


def _adopt_existing_books(db: Session) -> LegalEntity:
    from sqlalchemy import inspect

    from .models import AuthSession, Company, User

    slug = books.DEFAULT_LEGAL_ENTITY
    name = "My Business"
    people, sessions = [], []
    tables = inspect(books.engine)
    if tables.has_table("company"):
        with books.session_for(slug) as bdb:
            company = bdb.scalar(select(Company))
            if company:
                name = company.name
            if tables.has_table("users"):
                people = [(u.id, u.email, u.name, u.role) for u in bdb.scalars(select(User).order_by(User.id))]
            if tables.has_table("auth_sessions"):
                sessions = [(s.token_hash, s.user_id, s.expires_at) for s in bdb.scalars(select(AuthSession)) if s.expires_at > _now()]
    legal_entity = LegalEntity(slug=slug, name=name, db_url=str(books.engine.url), setup="done")
    db.add(legal_entity)
    db.flush()
    by_user: dict[int, int] = {}
    for uid, email, full, role in people:
        first, _, last = (full or "").partition(" ")
        ident = db.scalar(select(Identity).where(Identity.email == email.lower())) or Identity(email=email.lower(), first_name=first, last_name=last)
        db.add(ident)
        db.flush()
        db.add(Membership(identity_id=ident.id, legal_entity_id=legal_entity.id, role=role if role in ("admin", "member") else "member"))
        by_user[uid] = ident.id
    for token_hash, uid, expires in sessions:
        if uid in by_user:
            db.add(PlatformSession(token_hash=token_hash, identity_id=by_user[uid], expires_at=expires, legal_entity=slug))
    db.commit()
    return legal_entity


# ---------------------------------------------------------------- memberships and the business user
def memberships(db: Session, identity_id: int) -> list[tuple[Membership, LegalEntity]]:
    rows = db.execute(
        select(Membership, LegalEntity).join(LegalEntity, LegalEntity.id == Membership.legal_entity_id)
        .where(Membership.identity_id == identity_id, LegalEntity.archived_at.is_(None)).order_by(LegalEntity.name)
    ).all()
    return [(m, b) for m, b in rows]


def membership(db: Session, identity_id: int, slug: str) -> tuple[Membership, LegalEntity] | None:
    row = db.execute(
        select(Membership, LegalEntity).join(LegalEntity, LegalEntity.id == Membership.legal_entity_id)
        .where(Membership.identity_id == identity_id, LegalEntity.slug == slug, LegalEntity.archived_at.is_(None))
    ).first()
    return (row[0], row[1]) if row else None


def employee_for(db: Session, organization_id: int | None, identity_id: int) -> Employee | None:
    if organization_id is None:
        return None
    return db.scalar(select(Employee).where(Employee.organization_id == organization_id, Employee.identity_id == identity_id, Employee.status == "active"))


def books_role(db: Session, identity_id: int, member: Membership, legal_entity: LegalEntity) -> str:
    """The role the books know someone by: "readonly" for Kira' Read Only entity role, "admin" for an organization
    admin, else "member" (Kira' Manager: all tools, comment, tag and share)."""
    if member.role == "readonly":
        return "readonly"
    if member.role == "admin":
        return "admin"
    if member.affiliation_id:
        aff = db.get(Affiliation, member.affiliation_id)
        emp = employee_for(db, aff.firm_id, identity_id) if aff else None
        if (emp is not None and emp.role == "admin") or member.role == "admin":
            return "admin"
        # Accountant: all tools (Kira has no in-app bill payments yet); Associate: books and Pay, no comments or sharing.
        return "associate" if member.role == "associate" else "member"
    emp = employee_for(db, legal_entity.organization_id, identity_id)
    return "admin" if emp is not None and emp.role == "admin" else "member"


def legal_entity_user(identity: Identity, role: str, slug: str):
    """The person as their business's books know them (a row in that business's `users`), made on first visit.
    Everything inside the books (who entered a transaction, approvers, comments) refers to this row."""
    from .models import User

    with books.session_for(slug) as bdb:
        user = bdb.scalar(select(User).where(User.email == identity.email))
        if user is None:
            user = User(email=identity.email, name=identity.name, password_hash="!", role=role)
            bdb.add(user)
            bdb.commit()
        elif user.role != role or (identity.name and user.name != identity.name and user.name == identity.email.split("@")[0]):
            user.role = role
            bdb.commit()
        bdb.expunge(user)
        return user


def create_legal_entity(db: Session, identity: Identity, name: str, *, website: str = "", phone: str = "", business_types: list[str] | None = None,
                    organization: Organization | None = None, country: str = "", currency: str = "USD") -> LegalEntity:
    """A new business with empty books (no categories yet: the setup card asks how to start them).
    Without an organization (signing up) it gets one of its own, named after it, with the person as its admin;
    added to an organization (Kira' Add Entity), every team member gets their default entity role on it."""
    from .models import Company

    slug = unique_slug(db, name)
    legal_entity = LegalEntity(
        slug=slug, name=name.strip()[:160], db_url=books.legal_entity_url(slug), created_by=identity.id, website=website.strip()[:200],
        phone=phone.strip()[:40], business_types=json.dumps(business_types or []), setup="choose", country=country.strip()[:80],
    )
    db.add(legal_entity)
    db.flush()
    firm = organization if organization is not None and organization.kind == "accounting_firm" else None
    if firm is not None:
        # Kira: a firm's client is a separate Operator organization (the client claims it later); the firm keeps the
        # books through an affiliation. Nobody is on the client's team until the client is invited.
        organization = Organization(slug=unique_slug(db, slug, Organization), name=legal_entity.name, website=legal_entity.website,
                                    phone=legal_entity.phone, created_by=identity.id)
        db.add(organization)
        db.flush()
        legal_entity.organization_id = organization.id
        aff = Affiliation(firm_id=firm.id, client_org_id=organization.id, legal_entity_id=legal_entity.id, created_by=identity.id)
        db.add(aff)
        db.flush()
        adder = employee_for(db, firm.id, identity.id)
        if adder is not None and adder.role != "admin":
            db.add(AffiliationAccess(affiliation_id=aff.id, employee_id=adder.id, role="admin"))
            db.flush()
        sync_firm_access(db, firm)
        db.commit()
        with books.session_for(slug) as bdb:
            if not bdb.scalar(select(Company)):
                bdb.add(Company(name=legal_entity.name, currency=currency, industry=", ".join(business_types or [])[:80]))
                bdb.commit()
        member = db.scalar(select(Membership).where(Membership.identity_id == identity.id, Membership.legal_entity_id == legal_entity.id))
        if member is not None:
            legal_entity_user(identity, books_role(db, identity.id, member, legal_entity), slug)
        return legal_entity
    if organization is None:
        organization = Organization(slug=unique_slug(db, slug, Organization), name=legal_entity.name, website=legal_entity.website,
                                    phone=legal_entity.phone, created_by=identity.id)
        db.add(organization)
        db.flush()
        db.add(Employee(organization_id=organization.id, identity_id=identity.id, email=identity.email, given_name=identity.first_name,
                        family_name=identity.last_name, role="admin", default_entity_role="manager", status="active"))
        db.flush()
    legal_entity.organization_id = organization.id
    granted = False
    for emp in db.scalars(select(Employee).where(Employee.organization_id == organization.id)).all():
        role = emp.default_entity_role
        if emp.identity_id == identity.id and role == "noaccess":
            role = "manager"  # whoever adds an entity can always open it
        if role == "noaccess":
            continue
        if emp.status == "active" and emp.identity_id:
            db.add(Membership(identity_id=emp.identity_id, legal_entity_id=legal_entity.id, role=role))
            granted = granted or emp.identity_id == identity.id
        elif emp.status == "pending":
            db.add(PendingAccess(employee_id=emp.id, legal_entity_id=legal_entity.id, role=role))
    if not granted:
        db.add(Membership(identity_id=identity.id, legal_entity_id=legal_entity.id, role="manager"))
    db.commit()
    with books.session_for(slug) as bdb:
        if not bdb.scalar(select(Company)):
            bdb.add(Company(name=legal_entity.name, currency=currency, industry=", ".join(business_types or [])[:80]))
            bdb.commit()
    member = db.scalar(select(Membership).where(Membership.identity_id == identity.id, Membership.legal_entity_id == legal_entity.id))
    legal_entity_user(identity, books_role(db, identity.id, member, legal_entity), slug)
    return legal_entity


# ---------------------------------------------------------------- accounting firms and their clients
def firm_affiliation(db: Session, legal_entity: LegalEntity) -> Affiliation | None:
    """The active firm affiliation keeping this business's books, if any."""
    return db.scalar(select(Affiliation).where(Affiliation.legal_entity_id == legal_entity.id, Affiliation.status == "active").order_by(Affiliation.id))


def firm_of(db: Session, legal_entity: LegalEntity) -> Organization | None:
    """The accounting firm keeping this business's books: through an affiliation, or (books made before
    affiliations) a business that sits in the firm's own organization."""
    aff = firm_affiliation(db, legal_entity)
    if aff is not None:
        return db.get(Organization, aff.firm_id)
    org = db.get(Organization, legal_entity.organization_id) if legal_entity.organization_id else None
    return org if org is not None and org.kind == "accounting_firm" else None


def firm_clients(db: Session, firm: Organization) -> list[tuple[LegalEntity, Affiliation | None]]:
    """A firm's clients: every active affiliation's business, and any (older) business in the firm's own organization."""
    rows = db.execute(select(LegalEntity, Affiliation).join(Affiliation, Affiliation.legal_entity_id == LegalEntity.id)
                      .where(Affiliation.firm_id == firm.id, Affiliation.status == "active", LegalEntity.archived_at.is_(None))).all()
    out = [(b, a) for b, a in rows]
    out += [(b, None) for b in db.scalars(select(LegalEntity).where(LegalEntity.organization_id == firm.id, LegalEntity.archived_at.is_(None))).all()]
    return sorted(out, key=lambda r: r[0].name.lower())


def firm_role(emp: Employee) -> str:
    """Admin, Account Manager or Associate (older firm colleagues saved as Read Only are Associates)."""
    return emp.role if emp.role in FIRM_ROLES else "limited"


def colleague_role(db: Session, aff: Affiliation, emp: Employee) -> str:
    """A firm colleague's role on one client (Kira): firm admins are Admin on every client; anyone else has what they
    were given on this client, else No Access ("Can view clients they've been given access to")."""
    if emp.role == "admin":
        return "admin"
    row = db.scalar(select(AffiliationAccess).where(AffiliationAccess.affiliation_id == aff.id, AffiliationAccess.employee_id == emp.id))
    if row is None:
        return "noaccess"
    return {"manager": "accountant", "readonly": "associate"}.get(row.role, row.role)


def sync_firm_access(db: Session, firm: Organization) -> None:
    """Make every active colleague's access to the firm's clients match their roles, and take it away from anyone
    no longer on the firm's team (access they have as the client's own team stays)."""
    affs = db.scalars(select(Affiliation).where(Affiliation.firm_id == firm.id, Affiliation.status == "active")).all()
    team = [e for e in db.scalars(select(Employee).where(Employee.organization_id == firm.id, Employee.status == "active")).all() if e.identity_id]
    for aff in affs:
        want: dict[int, str] = {}
        for emp in team:
            role = colleague_role(db, aff, emp)
            if role != "noaccess":
                want[emp.identity_id] = role
        for m in db.scalars(select(Membership).where(Membership.legal_entity_id == aff.legal_entity_id, Membership.affiliation_id == aff.id)).all():
            if m.identity_id not in want:
                db.delete(m)
            else:
                m.role = want.pop(m.identity_id)
        for identity_id, role in want.items():
            if not db.scalar(select(Membership.id).where(Membership.identity_id == identity_id, Membership.legal_entity_id == aff.legal_entity_id)):
                db.add(Membership(identity_id=identity_id, legal_entity_id=aff.legal_entity_id, role=role, affiliation_id=aff.id))
    db.flush()


def firms_of(db: Session, identity_id: int) -> list[Organization]:
    return list(db.scalars(select(Organization).join(Employee, Employee.organization_id == Organization.id)
                           .where(Employee.identity_id == identity_id, Employee.status == "active", Organization.kind == "accounting_firm")).all())


def remove_affiliation(db: Session, aff: Affiliation, by: Identity, reason: str) -> None:
    """Kira' Remove Client Affiliation: the entity is archived — the firm and the client lose access at once — and
    its books are kept."""
    legal_entity = db.get(LegalEntity, aff.legal_entity_id)
    aff.status, aff.removed_at, aff.removed_by, aff.removed_reason = "removed", _now(), by.id, reason.strip()[:2000]
    db.execute(delete(Membership).where(Membership.affiliation_id == aff.id))
    db.execute(delete(AffiliationAccess).where(AffiliationAccess.affiliation_id == aff.id))
    if legal_entity is not None:
        legal_entity.archived_at = _now()
    db.flush()


def reset_legal_entity(db: Session, legal_entity: LegalEntity) -> str:
    """Kira' Start over (ResetOperatorLegalEntity): the business's books are emptied and setup begins again. Kira
    keeps the old database file beside the new one (<name>.before-start-over-<time>.db), so nothing is lost for good."""
    from .models import Company

    path = legal_entity.db_url[len("sqlite:///"):] if legal_entity.db_url.startswith("sqlite:///") else ""
    backup = ""
    books.discard(legal_entity.slug)
    if path and os.path.exists(path):
        stem = path[:-3] if path.endswith(".db") else path
        backup = f"{stem}.before-start-over-{_now().strftime('%Y%m%d-%H%M%S')}.db"
        os.replace(path, backup)
    for k, v in {"setup": "choose", "ledger_source": "", "chart_document_id": None, "chart_applied_at": None, "books_start_at": "",
                 "opening_balances_skipped": False, "opening_balances_at": None, "setup_finished_at": None}.items():
        setattr(legal_entity, k, v)
    db.commit()
    with books.session_for(legal_entity.slug) as bdb:
        bdb.add(Company(name=legal_entity.name, currency="USD"))
        bdb.commit()
    for m in db.scalars(select(Membership).where(Membership.legal_entity_id == legal_entity.id)).all():
        ident = db.get(Identity, m.identity_id)
        if ident is not None:
            legal_entity_user(ident, books_role(db, ident.id, m, legal_entity), legal_entity.slug)
    return backup


def new_token() -> str:
    return secrets.token_urlsafe(32)


SESSION_LENGTH = timedelta(days=7)
LINK_LENGTH = timedelta(hours=1)
