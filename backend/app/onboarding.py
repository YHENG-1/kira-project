"""Signing up and setting up a business.

Kira' sign-up (PlgSignupApp, read from its public bundle 2026-11-15) is what /join/business follows now:
  Choose your software ("How would you like to get started?": Start fresh with Kira, or migrate from Bukku)
  → Start fresh: "Choose your accounting categories" (Auto Create = Kira's chart; Manual Upload = a CSV, later)
  → Bukku: connect it, then the cutover date ("When should Kira take over your books?")
  → "Complete your company profile" (first/last name, company, website, country, phone, business types), which makes
    the business (Kira' onboardLegalEntity, minimalCoa when Manual Upload was chosen)      POST /api/onboard/company
  → Manual Upload: "Import specific categories" (Download Template / Upload CSV)              /chart/upload, /chart/approve
  → "Connect your banks & credit cards" (RHB Bank here)  → "Connect other financial systems" (AutoCount here)
  → Activate Kira → "Good news! Your dashboard is ready!" (a firm's client: Invite your client, then the client list).
Accounting firms sign up at /join/accountant: "Complete your firm's profile" → Create Firm   POST /api/onboard/firm
Kira gives every new business a fixed starting chart (Auto Create); no AI is involved in making it.

The older flow below (recorded 2026-11-15 on my.kira.local/onboard) is kept for businesses made before:

  1. "Complete your company profile" (first name, last name, company name, website, phone, business types) makes the
     business, with empty books.                                                         POST /api/onboard/company
  2. On its dashboard, "<Company> is now on Kira! — Customize your setup": "Import my Chart of Accounts" or
     "Start Fresh with Kira" (Kira creates Kira' chart).                         /source, /start-fresh
  3. Importing (the setup wizard): Chart of accounts (connect Bukku, or upload a file → preview → Import),
     Kira start date ("When should Kira take over your books?"; can't be changed later), Opening balances (upload a
     trial balance, enter them, or Skip), Setup complete.
Only an admin of the business can set it up. Uploaded files are kept in the Vault, as Kira keeps them.
"""
from __future__ import annotations

import base64
import binascii
import json
import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import auth, bukku, coa_import, platform, trial_balance
from .db import get_db, utcnow
from .models import Account, Document, Setting
from .platform import LegalEntity, Identity, get_platform_db

router = APIRouter(prefix="/api/onboard")
MAX_UPLOAD = 15 * 1024 * 1024
SOURCES = ("bukku", "quickbooks", "xero", "other")
URL = re.compile(r"^(https?://)?([a-z0-9-]+\.)+[a-z]{2,}(/\S*)?$", re.I)
PHONE = re.compile(r"^\+?[0-9 ()\-]{7,20}$")
BUSINESS_TYPES = [
    "Advertising & Marketing", "AI Software", "Banking & Finance", "Biotech", "Bookkeeping & Accounting", "Capital Markets",
    "Construction & Engineering", "Consumer Goods", "Crypto", "Enterprise Software", "Fashion & Apparel", "Food & Beverage",
    "Health Care Providers & Services", "Marketplaces", "Operations & HR", "Professional Services", "Real Estate",
    "Restaurants, Hotel & Leisure", "SaaS Software", "Other",
]


# ---------------------------------------------------------------- helpers
def _legal_entity(pdb: Session, request: Request) -> LegalEntity:
    slug = getattr(request.state, "legal_entity", None)
    legal_entity = pdb.scalar(select(LegalEntity).where(LegalEntity.slug == slug)) if slug else None
    if legal_entity is None:
        raise HTTPException(409, "Set up your business first.")
    return legal_entity


def _admin(request: Request):
    user = getattr(request.state, "user", None)
    if user is None or user.role != "admin":
        raise HTTPException(403, "Only an admin can set up the books.")
    return user


def _get(db: Session, key: str, default=None):
    row = db.get(Setting, key)
    return json.loads(row.value) if row and row.value else default


def _put(db: Session, key: str, value) -> None:
    row = db.get(Setting, key) or Setting(key=key)
    row.value = json.dumps(value)
    db.add(row)


def _file(filename: str, file_base64: str) -> bytes:
    try:
        data = base64.b64decode(file_base64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "That file couldn't be read.") from None
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "That file is too large. Upload a file under 15 MB")
    if not data:
        raise HTTPException(400, "That file is empty.")
    return data


def _keep(db: Session, filename: str, data: bytes, by: str, note: str) -> Document:
    doc = Document(filename=filename[:200], content=data, size=len(data), uploaded_by=by, uploaded_at=utcnow(), kind="document",
                   status="stored", note=note)
    db.add(doc)
    db.flush()
    return doc


def state_of(pdb: Session, db: Session, legal_entity: LegalEntity) -> dict:
    chart = _get(db, "onboard_chart") or {}
    tb = _get(db, "onboard_trial_balance") or {}
    has_accounts = bool(db.scalar(select(Account.id).limit(1)))
    steps = [
        {"key": "chart", "done": bool(legal_entity.chart_applied_at) or (has_accounts and legal_entity.setup == "done")},
        {"key": "start_date", "done": bool(legal_entity.books_start_at)},
        {"key": "opening_balances", "done": bool(legal_entity.opening_balances_at or legal_entity.opening_balances_skipped)},
        {"key": "complete", "done": legal_entity.setup == "done"},
    ]
    return {
        "slug": legal_entity.slug, "name": legal_entity.name, "setup": legal_entity.setup, "ledger_source": legal_entity.ledger_source,
        "has_accounts": has_accounts, "chart_applied_at": legal_entity.chart_applied_at.isoformat() if legal_entity.chart_applied_at else "",
        "books_start_at": legal_entity.books_start_at, "opening_balances_skipped": legal_entity.opening_balances_skipped,
        "opening_balances_at": legal_entity.opening_balances_at.isoformat() if legal_entity.opening_balances_at else "",
        "steps": steps,
        "onboard_step": legal_entity.onboard_step or "",
        "chart": {k: chart.get(k) for k in ("source", "filename", "document_id", "preview", "bukku_subdomain", "bukku_server")} if chart else None,
        "trial_balance": tb or None,
        "today": date.today().isoformat(),
    }


# ---------------------------------------------------------------- 1. the company profile (no business yet)
class CompanyBody(BaseModel):
    first_name: str = ""
    last_name: str = ""
    company_name: str
    website: str = ""
    phone: str = ""
    business_types: list[str] = []
    country: str = ""
    # Kira' PLG preferences, chosen before the company profile:
    software: str = ""  # "kira" (Start fresh) | "bukku"; "" = the older flow (setup card on the dashboard)
    chart_source: str = "gifted"  # gifted (Auto Create) | manual (Manual Upload)
    cutover_date: str = ""  # Bukku: when Kira takes over the books
    bukku_subdomain: str = ""
    bukku_token: str = ""
    bukku_server: str = "production"
    firm: str = ""  # a firm adding a client: the firm's organization slug


@router.post("/company")
def create_company(body: CompanyBody, request: Request, identity: Identity = Depends(auth.current_identity), pdb: Session = Depends(get_platform_db)):
    """Kira' "Complete your company profile" — its own messages for what's missing. With the PLG preferences it
    also starts the books the way that was chosen (Kira' onboardLegalEntity)."""
    firm = _firm_of(pdb, identity, body.firm) if body.firm else None
    if firm is None:
        if not body.first_name.strip():
            raise HTTPException(400, "Please enter your first name")
        if not body.last_name.strip():
            raise HTTPException(400, "Please enter your last name")
    if not body.company_name.strip():
        raise HTTPException(400, "Please enter your client’s company name" if firm else "Please enter your company’s name")
    if body.website.strip() and not URL.match(body.website.strip()):
        raise HTTPException(400, "Please enter a valid website")
    if body.phone.strip() and not PHONE.match(body.phone.strip()):
        raise HTTPException(400, "Please enter a valid phone number")
    types = [t for t in body.business_types if t in BUSINESS_TYPES]
    if not types and firm is None:
        raise HTTPException(400, "Please select at least one business type")
    if body.software and body.country.strip() not in COUNTRIES:
        raise HTTPException(400, "Please fill out all required fields")
    software = body.software if body.software in ("kira", "bukku") else ""
    bukku_chart = None
    if software == "bukku":
        try:
            sub = bukku.clean_subdomain(body.bukku_subdomain)
            server = body.bukku_server if body.bukku_server in bukku.SERVERS else "production"
            if not body.bukku_token.strip():
                raise bukku.BukkuError("Paste the access token from Bukku → Control Panel → Integrations.")
            bukku_chart = bukku.list_accounts(server, sub, body.bukku_token.strip())
        except bukku.BukkuError as e:
            raise HTTPException(400, str(e)) from None
        if not bukku_chart:
            raise HTTPException(400, "No accounts were returned.")
        try:
            cutover = date.fromisoformat(body.cutover_date)
        except ValueError:
            raise HTTPException(400, "Choose the date Kira takes over your books.") from None
        if cutover > date.today():
            raise HTTPException(400, "Choose a date that isn't in the future.")
    me = pdb.get(Identity, identity.id)
    if firm is None:
        me.first_name, me.last_name = body.first_name.strip()[:80], body.last_name.strip()[:80]
        pdb.commit()
    country = body.country.strip()[:80]
    legal_entity = platform.create_legal_entity(pdb, me, body.company_name, website=body.website, phone=body.phone, business_types=types,
                                        organization=firm, country=country, currency=CURRENCY.get(country, "USD"))
    if software:
        from . import db as books

        with books.session_for(legal_entity.slug) as bdb:
            if software == "bukku":
                coa_import.apply_import(bdb, coa_import.preview(bukku_chart))
                bukku.save_token(legal_entity.slug, sub, body.bukku_token.strip())
                _put(bdb, "bukku_connection", {"subdomain": sub, "server": server})
                legal_entity.ledger_source, legal_entity.books_start_at = "bukku", cutover.isoformat()
                legal_entity.chart_applied_at = utcnow()
            elif body.chart_source == "manual":
                legal_entity.ledger_source = "manual"
            else:
                coa_import.apply_fresh(bdb)
                legal_entity.ledger_source, legal_entity.chart_applied_at = "fresh", utcnow()
            bdb.commit()
        legal_entity.setup = "importing"
        legal_entity.onboard_step = "chart_upload" if legal_entity.ledger_source == "manual" else "banks"
        pdb.commit()
    token = request.cookies.get(auth.COOKIE)
    session = auth._session(pdb, token)
    if session:
        session.legal_entity = legal_entity.slug
        pdb.commit()
    return {"slug": legal_entity.slug, "name": legal_entity.name, "setup": legal_entity.setup, "onboard_step": legal_entity.onboard_step,
            "organization": firm.slug if firm else ""}


@router.get("/business-types")
def business_types():
    return BUSINESS_TYPES


# ---------------------------------------------------------------- 2. Customize your setup
@router.get("/state")
def onboarding_state(request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    return state_of(pdb, db, _legal_entity(pdb, request))


@router.post("/start-fresh")
def start_fresh(request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Start Fresh with Kira: Kira' chart of accounts, and the books are ready for live data."""
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    if not db.scalar(select(Account.id).limit(1)):
        coa_import.apply_fresh(db)
        db.commit()
    legal_entity.ledger_source, legal_entity.setup = "fresh", "done"
    legal_entity.chart_applied_at = legal_entity.setup_finished_at = utcnow()
    pdb.commit()
    return state_of(pdb, db, legal_entity)


class SourceBody(BaseModel):
    source: str


@router.post("/source")
def choose_source(body: SourceBody, request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Where are you migrating from? — opens the setup wizard."""
    _admin(request)
    if body.source not in SOURCES:
        raise HTTPException(400, "Choose where you're migrating from.")
    legal_entity = _legal_entity(pdb, request)
    if legal_entity.chart_applied_at and legal_entity.ledger_source != body.source:
        raise HTTPException(409, "Your chart of accounts is already imported.")
    legal_entity.ledger_source, legal_entity.setup = body.source, "importing"
    pdb.commit()
    return state_of(pdb, db, legal_entity)


@router.post("/exit")
def exit_setup(request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Exit setup: "Your progress in this setup will be discarded." Back to the Customize-your-setup card (unless the
    chart was already imported, which can't be undone)."""
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    chart = _get(db, "onboard_chart") or {}
    if chart.get("bukku_subdomain"):
        bukku.forget_token(legal_entity.slug, chart["bukku_subdomain"])
    for key in ("onboard_chart", "onboard_trial_balance"):
        row = db.get(Setting, key)
        if row:
            db.delete(row)
    db.commit()
    if not legal_entity.chart_applied_at:
        legal_entity.setup, legal_entity.ledger_source = "choose", ""
    pdb.commit()
    return state_of(pdb, db, legal_entity)


# ---------------------------------------------------------------- 3a. chart of accounts
class UploadBody(BaseModel):
    filename: str
    file_base64: str


@router.post("/chart/upload")
def upload_chart(body: UploadBody, request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    user = _admin(request)
    legal_entity = _legal_entity(pdb, request)
    if legal_entity.chart_applied_at:
        raise HTTPException(409, "Your chart of accounts is already imported.")
    data = _file(body.filename, body.file_base64)
    try:
        source = coa_import.read_file(body.filename, data)
    except coa_import.ImportRefused as e:
        raise HTTPException(400, str(e)) from None
    doc = _keep(db, body.filename, data, user.name, "Chart of accounts uploaded during setup")
    shown = coa_import.preview(source)
    if not shown:
        raise HTTPException(400, "No accounts were returned.")
    _put(db, "onboard_chart", {"source": legal_entity.ledger_source or "other", "filename": body.filename, "document_id": doc.id,
                               "accounts": json.loads(coa_import.to_json(source)), "preview": shown})
    db.commit()
    legal_entity.chart_document_id = doc.id
    pdb.commit()
    return state_of(pdb, db, legal_entity)


class BukkuBody(BaseModel):
    subdomain: str
    token: str = ""
    server: str = "production"


@router.post("/bukku/connect")
def connect_bukku(body: BukkuBody, request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Connect Bukku (Kira's QuickBooks): its chart of accounts, previewed before anything is imported."""
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    if legal_entity.chart_applied_at:
        raise HTTPException(409, "Your chart of accounts is already imported.")
    try:
        sub = bukku.clean_subdomain(body.subdomain)
        server = body.server if body.server in bukku.SERVERS else "production"
        token = body.token.strip() or bukku.token_for(legal_entity.slug, sub)
        if not token:
            raise bukku.BukkuError("Paste the access token from Bukku → Control Panel → Integrations.")
        source = bukku.list_accounts(server, sub, token)
    except bukku.BukkuError as e:
        raise HTTPException(400, str(e)) from None
    if not source:
        raise HTTPException(400, "No accounts were returned.")
    if body.token.strip():
        bukku.save_token(legal_entity.slug, sub, body.token.strip())
    _put(db, "onboard_chart", {"source": "bukku", "filename": f"{sub}.bukku.my", "document_id": None, "bukku_subdomain": sub,
                               "bukku_server": server, "accounts": json.loads(coa_import.to_json(source)), "preview": coa_import.preview(source)})
    db.commit()
    legal_entity.ledger_source = "bukku"
    pdb.commit()
    return state_of(pdb, db, legal_entity)


class ChartEdits(BaseModel):
    removed: list[str] = []


@router.post("/chart/approve")
def approve_chart(body: ChartEdits, request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Import Chart of Accounts (Kira: approveChartOfAccountsImport → categoryCount)."""
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    chart = _get(db, "onboard_chart")
    if not chart or not chart.get("preview"):
        raise HTTPException(409, "Upload your chart of accounts first.")
    keep = [a for a in chart["preview"] if a["id"] not in set(body.removed)]
    try:
        count = coa_import.apply_import(db, keep)
    except coa_import.ImportRefused as e:
        db.rollback()
        raise HTTPException(409, str(e)) from None
    db.commit()
    legal_entity.chart_applied_at = utcnow()
    if legal_entity.onboard_step == "chart_upload":
        legal_entity.onboard_step = "banks"
    pdb.commit()
    out = state_of(pdb, db, legal_entity)
    out["category_count"] = count
    return out


@router.post("/chart/discard")
def discard_chart(request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    row = db.get(Setting, "onboard_chart")
    if row:
        db.delete(row)
        db.commit()
    legal_entity.chart_document_id = None
    pdb.commit()
    return state_of(pdb, db, legal_entity)


# ---------------------------------------------------------------- 3b. start date
class StartDateBody(BaseModel):
    date: str


@router.post("/start-date")
def set_start_date(body: StartDateBody, request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Kira' setBooksStartDate. "Your start date cannot be edited later.\""""
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    try:
        when = date.fromisoformat(body.date)
    except ValueError:
        raise HTTPException(400, "Choose a date.") from None
    if legal_entity.books_start_at and legal_entity.books_start_at != when.isoformat():
        raise HTTPException(409, f"Your start date was already set to {legal_entity.books_start_at} and cannot be changed. Continue with that date.")
    if when > date.today():
        raise HTTPException(400, "Choose a date that isn't in the future.")
    legal_entity.books_start_at = when.isoformat()
    pdb.commit()
    return state_of(pdb, db, legal_entity)


# ---------------------------------------------------------------- 3c. opening balances
@router.post("/trial-balance/upload")
def upload_trial_balance(body: UploadBody, request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    user = _admin(request)
    legal_entity = _legal_entity(pdb, request)
    data = _file(body.filename, body.file_base64)
    try:
        lines, as_of = trial_balance.read(body.filename, data)
    except (trial_balance.TrialBalanceRefused, coa_import.ImportRefused) as e:
        raise HTTPException(400, str(e)) from None
    doc = _keep(db, body.filename, data, user.name, "Trial balance uploaded during setup")
    shown = trial_balance.preview(db, lines, as_of)
    shown.update({"document_id": doc.id, "filename": body.filename, "raw": lines})
    _put(db, "onboard_trial_balance", shown)
    db.commit()
    return state_of(pdb, db, legal_entity)


@router.post("/trial-balance/from-bukku")
def trial_balance_from_bukku(request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Bukku's balances as the opening balances (Bukku reports them as they stand now)."""
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    chart = _get(db, "onboard_chart") or {}
    sub = chart.get("bukku_subdomain")
    if not sub:
        raise HTTPException(409, "Connect Bukku first.")
    try:
        source = bukku.list_accounts(chart.get("bukku_server") or "production", sub, bukku.token_for(legal_entity.slug, sub))
    except bukku.BukkuError as e:
        raise HTTPException(400, str(e)) from None
    lines = trial_balance.from_bukku(db, source)
    if not lines:
        raise HTTPException(400, "Bukku has no balances to bring forward.")
    shown = trial_balance.preview(db, lines, date.today())
    shown.update({"document_id": None, "filename": f"{sub}.bukku.my", "raw": lines, "from_bukku": True})
    _put(db, "onboard_trial_balance", shown)
    db.commit()
    return state_of(pdb, db, legal_entity)


class ChangesBody(BaseModel):
    accepted: list[str]


@router.post("/trial-balance/changes")
def apply_trial_balance_changes(body: ChangesBody, request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Kira' amendChartOfAccountsFromTrialBalance, then the preview read again."""
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    tb = _get(db, "onboard_trial_balance")
    if not tb:
        raise HTTPException(409, "Upload a trial balance first.")
    counts = trial_balance.apply_changes(db, tb["changes"], set(body.accepted))
    db.flush()
    again = trial_balance.preview(db, tb["raw"], date.fromisoformat(tb["as_of"]) if tb.get("as_of") else None)
    again.update({k: tb.get(k) for k in ("document_id", "filename", "raw", "from_bukku")})
    again["applied"] = counts
    _put(db, "onboard_trial_balance", again)
    db.commit()
    out = state_of(pdb, db, legal_entity)
    out.update(counts)
    return out


class OpeningLine(BaseModel):
    category_id: int
    debit: float = 0
    credit: float = 0


class OpeningBody(BaseModel):
    lines: list[OpeningLine]


@router.post("/opening-balances")
def save_opening_balances(body: OpeningBody, request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Save Opening Balances (Kira: approveOpeningBalances → the ledger transaction)."""
    user = _admin(request)
    legal_entity = _legal_entity(pdb, request)
    if not legal_entity.books_start_at:
        raise HTTPException(409, "Set your start date first.")
    try:
        entry_id = trial_balance.approve(db, [l.model_dump() for l in body.lines if l.debit or l.credit], date.fromisoformat(legal_entity.books_start_at), user.name)
    except trial_balance.TrialBalanceRefused as e:
        db.rollback()
        raise HTTPException(400, str(e)) from None
    db.commit()
    legal_entity.opening_balances_at, legal_entity.opening_balances_skipped = utcnow(), False
    pdb.commit()
    out = state_of(pdb, db, legal_entity)
    out["entry_id"] = entry_id
    return out


@router.post("/opening-balances/skip")
def skip_opening_balances(request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    legal_entity.opening_balances_skipped = True
    pdb.commit()
    return state_of(pdb, db, legal_entity)


@router.post("/finish")
def finish_setup(request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Setup complete: "Review your books set up and start using Kira!\""""
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    if not db.scalar(select(Account.id).limit(1)):
        raise HTTPException(409, "Import your chart of accounts first.")
    legal_entity.setup, legal_entity.setup_finished_at = "done", utcnow()
    pdb.commit()
    for key in ("onboard_chart", "onboard_trial_balance"):
        row = db.get(Setting, key)
        if row:
            db.delete(row)
    db.commit()
    return state_of(pdb, db, legal_entity)


# ---------------------------------------------------------------- Kira' PLG sign-up (/join/business, /join/accountant)
COUNTRIES = [
    "Malaysia", "Singapore", "Indonesia", "Thailand", "Philippines", "Vietnam", "Brunei", "Hong Kong", "China", "Taiwan", "Japan",
    "South Korea", "India", "Australia", "New Zealand", "United Kingdom", "United States", "Canada", "United Arab Emirates", "Other",
]
CURRENCY = {"Malaysia": "MYR", "Singapore": "SGD", "United States": "USD", "United Kingdom": "GBP", "Australia": "AUD", "Indonesia": "IDR",
            "Thailand": "THB", "Philippines": "PHP", "Hong Kong": "HKD", "Canada": "CAD", "India": "INR", "China": "CNY", "Japan": "JPY",
            "Vietnam": "VND", "Brunei": "BND", "Taiwan": "TWD", "South Korea": "KRW", "New Zealand": "NZD", "United Arab Emirates": "AED"}
STEPS = ("chart_upload", "banks", "other", "invite")
EMAIL_ADDRESS = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _firm_of(pdb: Session, identity: Identity, slug: str) -> platform.Organization:
    """A firm the person is an admin of (only they add clients)."""
    org = pdb.scalar(select(platform.Organization).where(platform.Organization.slug == slug, platform.Organization.kind == "accounting_firm"))
    me = platform.employee_for(pdb, org.id, identity.id) if org else None
    if org is None or me is None:
        raise HTTPException(404, "That firm isn't one of yours.")
    if me.role not in ("admin", "accountmanager"):
        raise HTTPException(403, "Only firm admins and account managers can add a client.")
    return org


def _onboarding(pdb: Session, request: Request) -> LegalEntity:
    _admin(request)
    legal_entity = _legal_entity(pdb, request)
    if not legal_entity.onboard_step:
        raise HTTPException(409, "This business is already set up.")
    return legal_entity


def firm_list_path(org: platform.Organization) -> str:
    today = date.today()
    return f"/firm/@{org.slug}/list/{today.year}/quarter/{(today.month - 1) // 3 + 1}"


@router.get("/countries")
def countries():
    return COUNTRIES


class BukkuCheckBody(BaseModel):
    subdomain: str
    token: str
    server: str = "production"


@router.post("/bukku/check")
def check_bukku(body: BukkuCheckBody, identity: Identity = Depends(auth.current_identity)):
    """Connect Bukku before the business exists (Kira connects QuickBooks first): read its chart to prove it works."""
    try:
        sub = bukku.clean_subdomain(body.subdomain)
        server = body.server if body.server in bukku.SERVERS else "production"
        if not body.token.strip():
            raise bukku.BukkuError("Paste the access token from Bukku → Control Panel → Integrations.")
        accounts = bukku.list_accounts(server, sub, body.token.strip())
    except bukku.BukkuError as e:
        raise HTTPException(400, str(e)) from None
    if not accounts:
        raise HTTPException(400, "No accounts were returned.")
    return {"subdomain": sub, "server": server, "accounts": len(accounts)}


@router.get("/chart/template")
def chart_template(identity: Identity = Depends(auth.current_identity)):
    """Kira' Download Template: a CSV of the columns an import reads, filled with Kira's own starting chart."""
    import csv
    import io

    from fastapi.responses import Response

    from . import coa_default, subtypes

    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["Number", "Name", "Type", "Detail Type", "Description", "Parent Number"])
    for number, name, detail, parent, description in coa_default.CATEGORIES:
        w.writerow([number, name, subtypes.BY_KEY[detail][3].title(), subtypes.BY_KEY[detail][1], description, parent or ""])
    return Response(out.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="kira-categories-template.csv"'})


class FirmBody(BaseModel):
    first_name: str
    last_name: str
    firm_name: str
    website: str = ""
    country: str = ""


@router.post("/firm")
def create_firm(body: FirmBody, identity: Identity = Depends(auth.current_identity), pdb: Session = Depends(get_platform_db)):
    """Kira' "Complete your firm's profile" → Create Firm: an accounting firm (an organization of kind "accounting_firm") with
    the person as its admin. Its clients are added from its client list."""
    if not body.first_name.strip():
        raise HTTPException(400, "Please enter your first name")
    if not body.last_name.strip():
        raise HTTPException(400, "Please enter your last name")
    if not body.firm_name.strip():
        raise HTTPException(400, "Please enter your firm’s name")
    if body.website.strip() and not URL.match(body.website.strip()):
        raise HTTPException(400, "Please enter a valid website")
    if body.country.strip() not in COUNTRIES:
        raise HTTPException(400, "Please select the country that your firm operates in")
    me = pdb.get(Identity, identity.id)
    me.first_name, me.last_name = body.first_name.strip()[:80], body.last_name.strip()[:80]
    org = platform.Organization(slug=platform.unique_slug(pdb, body.firm_name, platform.Organization), name=body.firm_name.strip()[:160],
                                website=body.website.strip()[:200], kind="accounting_firm", created_by=me.id)
    pdb.add(org)
    pdb.flush()
    pdb.add(platform.Employee(organization_id=org.id, identity_id=me.id, email=me.email, given_name=me.first_name, family_name=me.last_name,
                              role="admin", default_entity_role="manager", status="active"))
    pdb.commit()
    return {"organization": org.slug, "name": org.name, "next": firm_list_path(org)}


@router.get("/connections")
def onboarding_connections(request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """The rows of "Connect your banks & credit cards" and "Connect other financial systems"."""
    from . import autocount
    from .banks import rhb
    from .models import BankConnection

    legal_entity = _legal_entity(pdb, request)
    bank = db.scalar(select(BankConnection).where(BankConnection.institution == rhb.INSTITUTION, BankConnection.status != "disconnected")
                     .order_by(BankConnection.id.desc()))
    ac = autocount.status(db, legal_entity.slug)
    return {
        "banks": [{"key": "rhb", "name": rhb.NAME, "domain": rhb.DOMAIN, "connected": bool(bank and bank.status == "active"),
                   "status": bank.status if bank else ""}],
        "other": [{"key": "autocount", "name": "AutoCount Cloud Accounting", "domain": "autocountcloud.com", "connected": ac["connected"],
                   "status": ac["status"], "company": ac.get("company_name", "")}],
    }


class StepBody(BaseModel):
    step: str


@router.post("/step")
def set_step(body: StepBody, request: Request, pdb: Session = Depends(get_platform_db), db: Session = Depends(get_db)):
    """Next and Back between the connection steps (Kira keeps the checkpoint on its side the same way)."""
    legal_entity = _onboarding(pdb, request)
    if body.step not in STEPS or (body.step == "chart_upload" and legal_entity.chart_applied_at):
        raise HTTPException(400, "That step isn't available.")
    if body.step != "chart_upload" and not db.scalar(select(Account.id).limit(1)):
        raise HTTPException(409, "Import your chart of accounts first.")
    legal_entity.onboard_step = body.step
    pdb.commit()
    return state_of(pdb, db, legal_entity)


def _activate(pdb: Session, legal_entity: LegalEntity) -> dict:
    legal_entity.onboard_step, legal_entity.setup = "", "done"
    legal_entity.setup_finished_at = utcnow()
    pdb.commit()
    firm = platform.firm_of(pdb, legal_entity)
    if firm is not None:
        return {"next": firm_list_path(firm), "firm": firm.slug}
    org = pdb.get(platform.Organization, legal_entity.organization_id) if legal_entity.organization_id else None
    return {"next": f"/@{legal_entity.slug}/home", "organization": org.slug if org else ""}


@router.post("/activate")
def activate(request: Request, pdb: Session = Depends(get_platform_db)):
    """Activate Kira (Kira: activateLegalEntity → "Good news! Your dashboard is ready!"). A firm's client goes on to
    Invite your client instead."""
    legal_entity = _onboarding(pdb, request)
    if platform.firm_of(pdb, legal_entity) is not None and legal_entity.onboard_step != "invite":
        legal_entity.onboard_step = "invite"
        pdb.commit()
        return {"next": "", "step": "invite"}
    return _activate(pdb, legal_entity)


class ClientContactBody(BaseModel):
    first_name: str = ""
    last_name: str = ""
    email: str = ""


@router.post("/client-contact")
def client_contact(body: ClientContactBody, request: Request, pdb: Session = Depends(get_platform_db)):
    """Kira' Invite your client: who the firm keeps these books for (shown on the client list). Kira doesn't email
    them; they're given access from the client's Settings → Team when the firm is ready."""
    legal_entity = _onboarding(pdb, request)
    email = body.email.strip().lower()
    if email or body.first_name.strip() or body.last_name.strip():
        if not body.first_name.strip():
            raise HTTPException(400, "Please enter your client’s first name")
        if not body.last_name.strip():
            raise HTTPException(400, "Please enter your client’s last name")
        if not EMAIL_ADDRESS.match(email):
            raise HTTPException(400, "Please enter a valid email address.")
        legal_entity.contact_name = f"{body.first_name.strip()} {body.last_name.strip()}"[:160]
        legal_entity.contact_email = email[:160]
    return _activate(pdb, legal_entity)
