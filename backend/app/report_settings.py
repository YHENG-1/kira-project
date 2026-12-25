"""Kira' Firm Settings → Accounting (/firm/@firm/settings/accounting), read from Kira' code and its live page
2026-11-20: a firm-wide Number format default, and Scheduled reports — per interval (Monthly / Quarterly) Auto-create
draft, Auto-publish draft (day) and Auto-publish final (day). A firm colleague working in a client's books can give
that client its own schedule (Kira marks the differences "Override"); the client's own number format can follow
the firm's ("Use firm default").

Kira' rules, kept here:
- turning Auto-create draft off turns both publishes off; the publishes need Auto-create draft;
- days run 2nd–28th; the final is after the draft day when the draft is published (moving the draft day onto or past
  the final day moves the final to the next day, at most the 28th);
- defaults: everything off, draft on the 8th, final on the 15th.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import platform
from .platform import Employee, LegalEntity, Membership, Organization, ReportAutomation, get_platform_db

router = APIRouter(prefix="/api", tags=["report-settings"])

INTERVALS = ("month", "quarter")
FORMATS = ("minus", "parentheses")
DEFAULTS = {"auto_create_draft": False, "auto_publish_draft": False, "auto_publish_draft_day": 8,
            "auto_publish_final": False, "auto_publish_final_day": 15}
FIRM_REPORT_ROLES = ("admin", "accountmanager")  # Kira' Reports: Update for a firm's colleagues
CLIENT_REPORT_ROLES = ("admin", "accountant")  # … and on one client


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _row_dict(row: ReportAutomation | None) -> dict:
    if row is None:
        return dict(DEFAULTS)
    return {"auto_create_draft": row.auto_create_draft, "auto_publish_draft": row.auto_publish_draft,
            "auto_publish_draft_day": row.auto_publish_draft_day, "auto_publish_final": row.auto_publish_final,
            "auto_publish_final_day": row.auto_publish_final_day}


def clean_schedule(s: dict, before: dict | None = None) -> dict:
    """Kira' rules applied to a schedule (`before` is the saved one, so a moved draft day can carry the final)."""
    out = {**DEFAULTS, **(before or {}), **{k: v for k, v in s.items() if k in DEFAULTS and v is not None}}
    for k in ("auto_create_draft", "auto_publish_draft", "auto_publish_final"):
        out[k] = bool(out[k])
    try:
        draft, final = int(out["auto_publish_draft_day"]), int(out["auto_publish_final_day"])
    except (TypeError, ValueError):
        raise HTTPException(422, "Choose a day between the 2nd and the 28th.")
    if not 2 <= draft <= 28 or not 2 <= final <= 28:
        raise HTTPException(422, "Choose a day between the 2nd and the 28th.")
    if final <= draft and (before is None or draft != before.get("auto_publish_draft_day")):
        final = draft + 1 if draft < 28 else 28  # Kira: moving the draft day pushes the final along
    if out["auto_publish_draft"] and final <= draft and draft < 28:
        raise HTTPException(422, "The final report has to be published after the draft.")
    if not out["auto_create_draft"]:
        out["auto_publish_draft"] = out["auto_publish_final"] = False
    out["auto_publish_draft_day"], out["auto_publish_final_day"] = draft, final
    return out


def _schedule_row(pdb: Session, org_id: int, le_id: int | None, interval: str) -> ReportAutomation | None:
    q = select(ReportAutomation).where(ReportAutomation.organization_id == org_id, ReportAutomation.interval == interval)
    q = q.where(ReportAutomation.legal_entity_id.is_(None) if le_id is None else ReportAutomation.legal_entity_id == le_id)
    return pdb.scalar(q)


def _save(pdb: Session, org_id: int, le_id: int | None, interval: str, values: dict, who: int | None) -> dict:
    row = _schedule_row(pdb, org_id, le_id, interval)
    clean = clean_schedule(values, _row_dict(row) if row else None)
    was_on = bool(row and row.auto_create_draft)
    if row is None:
        row = ReportAutomation(organization_id=org_id, legal_entity_id=le_id, interval=interval)
        pdb.add(row)
    for k, v in clean.items():
        setattr(row, k, v)
    if clean["auto_create_draft"] and not was_on:
        row.create_enabled_at = _now()
    elif not clean["auto_create_draft"]:
        row.create_enabled_at = None
    row.updated_at, row.updated_by = _now(), who
    pdb.commit()
    return clean


def firm_schedules(pdb: Session, firm_id: int) -> dict:
    return {i: _row_dict(_schedule_row(pdb, firm_id, None, i)) for i in INTERVALS}


def client_schedule(pdb: Session, firm_id: int, le_id: int, interval: str) -> tuple[dict, bool]:
    """A client's schedule (its own, else the firm's), and whether it has its own."""
    own = _schedule_row(pdb, firm_id, le_id, interval)
    return (_row_dict(own), True) if own else (_row_dict(_schedule_row(pdb, firm_id, None, interval)), False)


def schedule_for_run(pdb: Session, firm_id: int, le_id: int, interval: str) -> tuple[dict, datetime | None]:
    """What the scheduler follows for a client: its own schedule, else the firm's, and since when it makes drafts."""
    row = _schedule_row(pdb, firm_id, le_id, interval) or _schedule_row(pdb, firm_id, None, interval)
    return _row_dict(row), (row.create_enabled_at if row is not None else None)


def inherited_negative_numbers(pdb: Session, legal_entity: LegalEntity | None) -> str:
    """What "Use firm default" means for an entity: its firm's format, else its own organization's (minus by default)."""
    if legal_entity is None:
        return "minus"
    org = platform.firm_of(pdb, legal_entity) or (pdb.get(Organization, legal_entity.organization_id) if legal_entity.organization_id else None)
    fmt = getattr(org, "negative_number_format", None) or "minus"
    return fmt if fmt in FORMATS else "minus"


def inherited_negative_numbers_for_slug(slug: str) -> str:
    with platform.PlatformSessionLocal() as pdb:
        return inherited_negative_numbers(pdb, pdb.scalar(select(LegalEntity).where(LegalEntity.slug == slug)) if slug else None)


# ---------------------------------------------------------------- Firm Settings → Accounting
def _firm_ctx(pdb: Session, slug: str, request: Request) -> tuple[Organization, Employee]:
    from .organization import _firm

    firm, me, _ = _firm(pdb, slug, request)
    return firm, me


def _firm_payload(pdb: Session, firm: Organization, me: Employee) -> dict:
    reports = me.role in FIRM_REPORT_ROLES
    return {"negative_number_format": firm.negative_number_format if firm.negative_number_format in FORMATS else "minus",
            "can_edit_number_format": me.role == "admin",
            # Kira shows Scheduled reports only to whoever may change reports (Reports: Update).
            "can_edit_schedules": reports,
            "schedules": firm_schedules(pdb, firm.id) if reports else None}


@router.get("/org/{slug}/accounting")
def read_firm_accounting(slug: str, request: Request, pdb: Session = Depends(get_platform_db)):
    firm, me = _firm_ctx(pdb, slug, request)
    return _firm_payload(pdb, firm, me)


class NumberFormat(BaseModel):
    negative_number_format: str


@router.put("/org/{slug}/accounting/number-format")
def set_firm_number_format(slug: str, body: NumberFormat, request: Request, pdb: Session = Depends(get_platform_db)):
    firm, me = _firm_ctx(pdb, slug, request)
    if me.role != "admin":
        raise HTTPException(403, "Only a firm admin can change the firm's number format.")
    if body.negative_number_format not in FORMATS:
        raise HTTPException(422, "Choose minus sign or parentheses.")
    firm.negative_number_format = body.negative_number_format
    pdb.commit()
    return _firm_payload(pdb, firm, me)


class Schedule(BaseModel):
    auto_create_draft: bool | None = None
    auto_publish_draft: bool | None = None
    auto_publish_draft_day: int | None = None
    auto_publish_final: bool | None = None
    auto_publish_final_day: int | None = None


def _interval(interval: str) -> str:
    if interval not in INTERVALS:
        raise HTTPException(404, "Reports are scheduled monthly or quarterly.")
    return interval


@router.put("/org/{slug}/accounting/schedules/{interval}")
def set_firm_schedule(slug: str, interval: str, body: Schedule, request: Request, pdb: Session = Depends(get_platform_db)):
    firm, me = _firm_ctx(pdb, slug, request)
    if me.role not in FIRM_REPORT_ROLES:
        raise HTTPException(403, "Only firm admins and account managers can schedule reports.")
    _save(pdb, firm.id, None, _interval(interval), body.model_dump(), me.identity_id)
    return _firm_payload(pdb, firm, me)


# ---------------------------------------------------------------- a client's books (Settings → Accounting)
def _client_ctx(pdb: Session, request: Request) -> tuple[Organization, LegalEntity, Employee]:
    """The firm, the client and the colleague, for a firm colleague working in a client's books (Kira'
    affiliated session) who may change the client's reports."""
    identity = getattr(request.state, "identity", None)
    slug = getattr(request.state, "legal_entity", "") or ""
    le = pdb.scalar(select(LegalEntity).where(LegalEntity.slug == slug)) if identity is not None and slug else None
    m = pdb.scalar(select(Membership).where(Membership.identity_id == identity.id, Membership.legal_entity_id == le.id)) if le else None
    aff = pdb.get(platform.Affiliation, m.affiliation_id) if m is not None and m.affiliation_id else None
    if aff is None or aff.status != "active":
        raise HTTPException(404, "Scheduled reports are set by the accounting firm keeping these books.")
    emp = platform.employee_for(pdb, aff.firm_id, identity.id)
    if emp is None or platform.colleague_role(pdb, aff, emp) not in CLIENT_REPORT_ROLES:
        raise HTTPException(403, "Your role on this client can’t change its reports.")
    return pdb.get(Organization, aff.firm_id), le, emp


def _client_payload(pdb: Session, firm: Organization, le: LegalEntity, emp: Employee) -> dict:
    out = {"firm": {"slug": firm.slug, "name": firm.name}, "schedules": {}, "firm_schedules": firm_schedules(pdb, firm.id),
           # Kira' "Firm schedule settings" button: Reports and Employees: Update on the firm.
           "can_open_firm_settings": emp.role in FIRM_REPORT_ROLES}
    for i in INTERVALS:
        values, own = client_schedule(pdb, firm.id, le.id, i)
        out["schedules"][i] = {**values, "own": own}
    return out


@router.get("/report-schedules")
def read_client_schedules(request: Request, pdb: Session = Depends(get_platform_db)):
    firm, le, emp = _client_ctx(pdb, request)
    return _client_payload(pdb, firm, le, emp)


@router.put("/report-schedules/{interval}")
def set_client_schedule(interval: str, body: Schedule, request: Request, pdb: Session = Depends(get_platform_db)):
    firm, le, emp = _client_ctx(pdb, request)
    interval = _interval(interval)
    if _schedule_row(pdb, firm.id, le.id, interval) is None:
        # A client's first change starts from what it was following: the firm's schedule.
        _save(pdb, firm.id, le.id, interval, {**firm_schedules(pdb, firm.id)[interval], **body.model_dump(exclude_none=True)}, emp.identity_id)
    else:
        _save(pdb, firm.id, le.id, interval, body.model_dump(), emp.identity_id)
    return _client_payload(pdb, firm, le, emp)
