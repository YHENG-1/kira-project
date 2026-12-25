"""Kira' Custom Reports (Financials → Custom Reports, /@entity/reports) and the report packages Scheduled reports
make and publish — read from Kira' code 2026-11-20 (ReportsApplication, ReportsDetails, CreateReportPackage,
PublishReportPackage, CreateAutomatedReportDraft).

A report package is one period's report: its statements (Profit and Loss, Balance Sheet, Cash Flow) frozen when it's
run or refreshed. It stays a draft until it's published — as a draft for the client's review (Kira' publishAsDraft,
"Publish Draft"; only a firm working in a client's books does that) or as the final report ("Publish Final" /
"Publish Final Version"). Publishing emails the client's team. The client's own team sees reports once they're
published (a shared draft or the final); the firm sees every report.

Not built (Kira has them): the Executive Summary and its layout/chart builder, report covers and cover uploads,
AR/AP aging and budget pages, uploads/attachments, versions, sharing to chosen people, comments and PDF/zip export.
"""
from __future__ import annotations

import html
import json
import os
import uuid
from calendar import monthrange
from datetime import date, datetime, timezone

from fastapi import Response, APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import db as books
from . import platform, report_builder, reports
from .db import get_db
from .models import ReportPackage

router = APIRouter(prefix="/api/reports", tags=["custom-reports"])

KINDS = ("profit_and_loss", "balance_sheet", "cash_flow")
KIND_TITLES = {"profit_and_loss": "Profit and Loss", "balance_sheet": "Balance Sheet", "cash_flow": "Cash Flow"}
INTERVALS = ("month", "quarter", "year")
TITLES = {"month": "Month End Report", "quarter": "Quarterly Report", "year": "Yearly Report"}  # Kira' Fn()
DISCLAIMER = "Internal purposes only. No assurance provided on these financial reports"


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


# ---------------------------------------------------------------- periods
def period_bounds(interval: str, year: int, index: int) -> tuple[date, date]:
    if interval == "month":
        if not 1 <= index <= 12:
            raise HTTPException(422, "Choose a month.")
        return date(year, index, 1), date(year, index, monthrange(year, index)[1])
    if interval == "quarter":
        if not 1 <= index <= 4:
            raise HTTPException(422, "Choose a quarter.")
        first = 3 * (index - 1) + 1
        return date(year, first, 1), date(year, first + 2, monthrange(year, first + 2)[1])
    if interval == "year":
        return date(year, 1, 1), date(year, 12, 31)
    raise HTTPException(422, "Reports cover a month, a quarter or a year.")


def period_name(interval: str, start: date) -> str:
    """Kira' displayNameFromRange: October 2026, Q4 2026, 2026."""
    if interval == "month":
        return start.strftime("%B %Y")
    if interval == "quarter":
        return f"Q{(start.month - 1) // 3 + 1} {start.year}"
    return str(start.year)


def snapshot(db: Session, kinds: list[str], start: date, end: date) -> dict:
    out = {}
    for k in kinds:
        if k == "profit_and_loss":
            out[k] = reports.pnl(db, start, end)
        elif k == "balance_sheet":
            out[k] = reports.balance_sheet(db, end, months=1)
        elif k == "cash_flow":
            out[k] = reports.cash_flow(db, start, end)
    return out


def _log(p: ReportPackage, kind: str, who: str) -> None:
    entries = json.loads(p.activity or "[]")
    entries.append({"kind": kind, "who": who, "at": _now().isoformat()})
    p.activity = json.dumps(entries)


def create_package(db: Session, interval: str, start: date, end: date, kinds: list[str], *, author_name: str,
                   author_email: str = "", method: str = "manual", prepared_by: str = "", title: str = "") -> ReportPackage:
    kinds = [k for k in KINDS if k in kinds] or list(KINDS)
    p = ReportPackage(id=str(uuid.uuid4()), title=(title.strip() or TITLES[interval])[:160], interval=interval,
                      period_start=start, period_end=end, kinds=json.dumps(kinds),
                      snapshot=json.dumps(snapshot(db, kinds, start, end), default=str),
                      author_name=author_name, author_email=author_email, creation_method=method, prepared_by=prepared_by)
    p.created_at = p.updated_at = _now()  # one moment, so a new report reads "Created by …"
    p.layout = json.dumps(report_builder.default_layout(kinds, bool(prepared_by), DISCLAIMER))
    _log(p, "created", author_name)
    db.add(p)
    db.commit()
    return p


# ---------------------------------------------------------------- who's looking
class Viewer:
    """The person on these books: a firm colleague working in a client's books (Kira' affiliated session), or
    one of the business's own team."""

    def __init__(self, request: Request):
        self.user = getattr(request.state, "user", None)
        self.slug = getattr(request.state, "legal_entity", "") or ""
        identity = getattr(request.state, "identity", None)
        self.name = getattr(self.user, "name", "") or ""
        self.email = getattr(self.user, "email", "") or ""
        self.affiliated, self.firm_name, self.firm_slug, self.le_name = False, "", "", ""
        with platform.PlatformSessionLocal() as pdb:
            le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == self.slug)) if self.slug else None
            if le is None:
                return
            self.le_name = le.name
            firm = platform.firm_of(pdb, le)
            if firm is not None:
                self.firm_name, self.firm_slug = firm.name, firm.slug
            m = pdb.scalar(select(platform.Membership).where(platform.Membership.identity_id == identity.id,
                                                             platform.Membership.legal_entity_id == le.id)) if identity else None
            self.affiliated = bool(m is not None and m.affiliation_id)

    @property
    def can_edit(self) -> bool:
        return getattr(self.user, "role", "") not in ("readonly", "")

    def sees(self, p: ReportPackage) -> bool:
        # The client's own team: reports once published (a draft shared for review, or the final), and their own.
        return self.affiliated or p.status == "published" or (self.email and p.author_email == self.email)


def _origin(request: Request | None) -> str:
    if request is not None:
        from .auth import _origin as origin

        o = origin(request)
        with platform.PlatformSessionLocal() as pdb:
            platform.set_setting(pdb, "public_origin", o)
            pdb.commit()
        return o
    with platform.PlatformSessionLocal() as pdb:
        return platform.setting(pdb, "public_origin") or os.getenv("KIRA_PUBLIC_URL", "http://127.0.0.1:8000")


def recipients(slug: str) -> list[dict]:
    """Kira' ListReportRecipients: the client's own team on this entity (activated or invited), not the firm."""
    with platform.PlatformSessionLocal() as pdb:
        le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == slug))
        if le is None or not le.organization_id:
            return []
        out = []
        for e in pdb.scalars(select(platform.Employee).where(platform.Employee.organization_id == le.organization_id,
                                                              platform.Employee.status.in_(("active", "pending")))).all():
            if not e.email:
                continue
            if e.status == "active":
                m = pdb.scalar(select(platform.Membership).where(platform.Membership.identity_id == e.identity_id,
                                                                 platform.Membership.legal_entity_id == le.id))
                if m is None or m.affiliation_id:
                    continue
            elif not pdb.scalar(select(platform.PendingAccess).where(platform.PendingAccess.employee_id == e.id,
                                                                     platform.PendingAccess.legal_entity_id == le.id)):
                continue
            ident = pdb.get(platform.Identity, e.identity_id) if e.identity_id else None
            name = " ".join(x for x in (e.given_name or (ident.first_name if ident else ""), e.family_name or (ident.last_name if ident else "")) if x)
            out.append({"name": name or e.email, "email": e.email})
        return sorted(out, key=lambda r: r["name"].lower())


def report_email(*, draft: bool, sender: str, le_name: str, title: str, period: str, url: str) -> tuple[str, str, str]:
    from .mailer import HEAD, LOGO

    if draft:
        subject = f"{sender} shared a draft report for {le_name}"
        lines = [f"{sender} shared a draft of {title} for {period} for your review.", "Take a look and leave any questions as comments."]
    else:
        subject = f"{sender} published {title} for {le_name}"
        lines = [f"{sender} published the final {title} for {period}.", "It’s ready for you in Kira."]
    body = "".join(f'<p style="margin:0 0 26px;color:#32497f;font:400 20px/27px Arial,sans-serif">{html.escape(p)}</p>' for p in lines)
    page = f"""<!doctype html><html lang="en"><head>{HEAD}</head><body style="margin:0;padding:0;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e9f0fd;padding:36px 16px 0"><tr><td align="center">
{LOGO}
<table role="presentation" width="510" cellpadding="0" cellspacing="0" style="max-width:510px;width:100%;background:#fdfdfd;border:1px solid #dfe6f5;border-radius:16px">
<tr><td style="padding:62px 66px 64px">
<h1 style="margin:0 0 34px;color:#2c3e76;font:700 28px/34px Arial,sans-serif">{html.escape(title)}</h1>
{body}
<a href="{html.escape(url, quote=True)}" style="display:inline-block;padding:12px 27px;border-radius:24px;background:#00ffbe;color:#223358;font:700 16px/21px Arial,sans-serif;text-decoration:none">View Report</a>
</td></tr></table><div style="height:36px"></div></td></tr></table></body></html>"""
    text = f"{title}\n\n" + "\n".join(lines) + f"\n\nView Report: {url}\n"
    return subject, page, text


def publish(db: Session, p: ReportPackage, *, as_draft: bool, notify: bool, who: str, slug: str, sender: str,
            le_name: str, origin: str) -> int:
    """Publish a package (Kira' PublishReportPackage); returns how many people were emailed."""
    if p.status == "published" and not p.published_as_draft:
        raise HTTPException(409, "This report has already been published.")
    if as_draft and p.status == "published":
        raise HTTPException(409, "This draft has already been shared.")
    now = _now()
    if not as_draft:  # a shared draft stays live while it's still being edited; the final keeps its figures
        _freeze(db, p)
    p.status = "published"
    p.published_as_draft = as_draft
    if as_draft:
        p.draft_published_at = now
        _log(p, "published_draft", who)
    else:
        p.published_at = now
        _log(p, "published_final", who)
    p.updated_at = now
    db.commit()
    sent = 0
    if notify:
        people = recipients(slug)
        if people:
            subject, page, text = report_email(draft=as_draft, sender=sender, le_name=le_name, title=p.title,
                                               period=period_name(p.interval, p.period_start), url=f"{origin}/@{slug}/report/{p.id}")
            from . import mailer

            with platform.PlatformSessionLocal() as pdb:
                for r in people:
                    try:
                        mailer.send(pdb, r["email"], subject, page, text, mailbox="notifications")
                        sent += 1
                    except Exception:
                        pass
                pdb.commit()
    return sent


# ---------------------------------------------------------------- API
def _pkg(p: ReportPackage, viewer: Viewer | None = None, detail: bool = False) -> dict:
    out = {"id": p.id, "title": p.title, "interval": p.interval, "period_start": p.period_start.isoformat(),
           "period_end": p.period_end.isoformat(), "period_name": period_name(p.interval, p.period_start),
           "status": p.status, "published_as_draft": p.published_as_draft, "creation_method": p.creation_method,
           "kinds": json.loads(p.kinds or "[]"), "author": p.author_name or "Kira", "prepared_by": p.prepared_by,
           "created_at": p.created_at.isoformat(), "updated_at": p.updated_at.isoformat(),
           "draft_published_at": p.draft_published_at.isoformat() if p.draft_published_at else None,
           "published_at": p.published_at.isoformat() if p.published_at else None}
    if detail:
        out["layout"] = layout_of(p)
        out["snapshot"] = json.loads(p.snapshot or "{}")
        out["activity"] = json.loads(p.activity or "[]")
        out["disclaimer"] = DISCLAIMER
    return out


def layout_of(p: ReportPackage) -> dict:
    """The report's cover options and pages (reports made before the builder get Kira' default ones)."""
    raw = json.loads(p.layout or "{}")
    if not raw.get("sections"):
        raw = report_builder.default_layout(json.loads(p.kinds or "[]"), bool(p.prepared_by), DISCLAIMER)
    return raw


def _freeze(db: Session, p: ReportPackage) -> None:
    """Publishing keeps each statement page's figures as they are (Kira archives the report's components)."""
    layout = layout_of(p)
    for s in layout["sections"]:
        for r in s["rows"]:
            for w in r["widgets"]:
                if w["type"] in report_builder.STATEMENTS:
                    start, end = report_builder.widget_range(w, p.period_start, p.period_end)
                    w["frozen"] = report_builder.statement_view(db, report_builder.STATEMENTS[w["type"]], start, end, w.get("options"))
    p.layout = json.dumps(layout, default=str)


def _get(db: Session, viewer: Viewer, package_id: str) -> ReportPackage:
    p = db.get(ReportPackage, package_id)
    if p is None or not viewer.sees(p):
        raise HTTPException(404, "Report is no longer available")
    return p


def _editor(viewer: Viewer) -> None:
    if not viewer.can_edit:
        raise HTTPException(403, "Your role can’t change reports.")


@router.get("")
def list_reports(interval: str = "month", year: int = 0, index: int = 0, request: Request = None, db: Session = Depends(get_db)):
    viewer = Viewer(request)
    today = date.today()
    year = year or today.year
    index = index or (today.month if interval == "month" else (today.month - 1) // 3 + 1 if interval == "quarter" else 1)
    start, end = period_bounds(interval, year, index)
    rows = db.scalars(select(ReportPackage).where(ReportPackage.period_end >= start, ReportPackage.period_end <= end)
                      .order_by(ReportPackage.created_at.desc())).all()
    out = {"period": {"interval": interval, "year": year, "index": index, "name": period_name(interval, start),
                      "start": start.isoformat(), "end": end.isoformat()},
           "packages": [_pkg(p, viewer) for p in rows if viewer.sees(p)],
           "affiliated": viewer.affiliated, "can_create": viewer.can_edit,
           "schedules": None}
    if viewer.affiliated:
        # Kira' card badge ("Scheduled for 12/08"): the client's schedules, as the firm sees them.
        from .report_settings import client_schedule

        with platform.PlatformSessionLocal() as pdb:
            le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == viewer.slug))
            firm = platform.firm_of(pdb, le) if le else None
            if firm is not None:
                out["schedules"] = {i: client_schedule(pdb, firm.id, le.id, i)[0] for i in ("month", "quarter")}
    return out


class NewReport(BaseModel):
    interval: str = "month"
    year: int
    index: int
    kinds: list[str] = list(KINDS)
    title: str = ""


@router.post("")
def run_report(body: NewReport, request: Request, db: Session = Depends(get_db)):
    viewer = Viewer(request)
    _editor(viewer)
    if body.interval not in INTERVALS:
        raise HTTPException(422, "Reports cover a month, a quarter or a year.")
    start, end = period_bounds(body.interval, body.year, body.index)
    p = create_package(db, body.interval, start, end, body.kinds, author_name=viewer.name, author_email=viewer.email,
                       prepared_by=viewer.firm_name if viewer.affiliated else "", title=body.title)
    return _pkg(p, viewer, detail=True)


@router.get("/{package_id}")
def read_report(package_id: str, request: Request, db: Session = Depends(get_db)):
    viewer = Viewer(request)
    p = _get(db, viewer, package_id)
    out = _pkg(p, viewer, detail=True)
    out.update(le_name=viewer.le_name, affiliated=viewer.affiliated, can_edit=viewer.can_edit,
               firm_name=viewer.firm_name)
    return out


@router.post("/{package_id}/refresh")
def refresh_report(package_id: str, request: Request, db: Session = Depends(get_db)):
    """Kira' Refresh: "Update this report with the latest data." (only while it isn't the final report)."""
    viewer = Viewer(request)
    _editor(viewer)
    p = _get(db, viewer, package_id)
    if p.status == "published" and not p.published_as_draft:
        raise HTTPException(409, "The final report can’t be refreshed.")
    p.snapshot = json.dumps(snapshot(db, json.loads(p.kinds or "[]"), p.period_start, p.period_end), default=str)
    p.updated_at = _now()
    _log(p, "updated", viewer.name)
    db.commit()
    return read_report(package_id, request, db)


@router.post("/{package_id}/duplicate")
def duplicate_report(package_id: str, request: Request, db: Session = Depends(get_db)):
    """Kira' Duplicate Report…: a new draft for the same period, run afresh."""
    viewer = Viewer(request)
    _editor(viewer)
    p = _get(db, viewer, package_id)
    q = create_package(db, p.interval, p.period_start, p.period_end, json.loads(p.kinds or "[]"), author_name=viewer.name,
                       author_email=viewer.email, prepared_by=p.prepared_by, title=p.title)
    layout = layout_of(p)
    for sec in layout["sections"]:
        for r in sec["rows"]:
            for w in r["widgets"]:
                w.pop("frozen", None)
    q.layout = json.dumps(report_builder.clean_layout(layout))
    db.commit()
    return _pkg(q, viewer, detail=True)


@router.delete("/{package_id}")
def delete_report(package_id: str, request: Request, db: Session = Depends(get_db)):
    viewer = Viewer(request)
    _editor(viewer)
    p = _get(db, viewer, package_id)
    db.delete(p)
    db.commit()
    return {"deleted": package_id}


@router.get("/{package_id}/recipients")
def report_recipients(package_id: str, request: Request, db: Session = Depends(get_db)):
    viewer = Viewer(request)
    _get(db, viewer, package_id)
    people = recipients(viewer.slug)
    return {"recipients": people, "total": len(people), "client_org": viewer.le_name}


class Publish(BaseModel):
    as_draft: bool = False
    notify: bool = True


@router.post("/{package_id}/publish")
def publish_report(package_id: str, body: Publish, request: Request, db: Session = Depends(get_db)):
    viewer = Viewer(request)
    _editor(viewer)
    p = _get(db, viewer, package_id)
    if body.as_draft and not viewer.affiliated:
        raise HTTPException(403, "Only the accounting firm shares drafts for review.")
    sent = publish(db, p, as_draft=body.as_draft, notify=body.notify, who=viewer.name, slug=viewer.slug,
                   sender=viewer.firm_name if viewer.affiliated and viewer.firm_name else viewer.name,
                   le_name=viewer.le_name, origin=_origin(request))
    out = read_report(package_id, request, db)
    out["emailed"] = sent
    return out


# ---------------------------------------------------------------- the builder
class LayoutBody(BaseModel):
    layout: dict


@router.put("/{package_id}/layout")
def save_layout(package_id: str, body: LayoutBody, request: Request, db: Session = Depends(get_db)):
    """Kira' builder autosave: the cover options and pages, as they are now (not once it's the final report)."""
    viewer = Viewer(request)
    _editor(viewer)
    p = _get(db, viewer, package_id)
    if p.status == "published" and not p.published_as_draft:
        raise HTTPException(409, "The final report can’t be edited.")
    p.layout = json.dumps(report_builder.clean_layout(body.layout, layout_of(p)), default=str)
    p.updated_at = _now()
    entries = json.loads(p.activity or "[]")
    last = entries[-1] if entries else None
    # One "Last updated the report" per person per editing session.
    if last and last["kind"] == "updated" and last["who"] == viewer.name and (_now() - datetime.fromisoformat(last["at"])).total_seconds() < 1800:
        last["at"] = _now().isoformat()
        p.activity = json.dumps(entries)
    else:
        _log(p, "updated", viewer.name)
    db.commit()
    return {"layout": layout_of(p), "updated_at": p.updated_at.isoformat(), "activity": json.loads(p.activity or "[]")}


class StatementBody(BaseModel):
    widget_id: str = ""
    kind: str = ""
    options: dict = {}
    period: dict | None = None  # the component's own Time Period (as the builder holds it)


@router.post("/{package_id}/statement")
def statement(package_id: str, body: StatementBody, request: Request, db: Session = Depends(get_db)):
    """One statement page's table, with its options — live while the report is a draft, as published after."""
    viewer = Viewer(request)
    p = _get(db, viewer, package_id)
    if body.widget_id:
        for s in layout_of(p)["sections"]:
            for r in s["rows"]:
                for w in r["widgets"]:
                    if w["id"] == body.widget_id and w.get("frozen") and not (body.options and viewer.can_edit and p.status == "draft"):
                        return w["frozen"]
    kind = body.kind or ""
    if kind not in report_builder.PAGE_TITLES:
        raise HTTPException(422, "Unknown statement.")
    start, end = report_builder.widget_range({"period": body.period}, p.period_start, p.period_end)
    return report_builder.statement_view(db, kind, start, end, body.options)


def _render_fallback_pdf(db: Session, company: str, p: ReportPackage) -> bytes:
    """Pure-Python ReportLab fallback when headless Chromium (playwright) is unavailable (e.g. Render free tier)."""
    import io
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import inch
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    from . import reports as fin_reports

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.7 * inch, rightMargin=0.7 * inch, topMargin=0.7 * inch, bottomMargin=0.7 * inch)
    styles = getSampleStyleSheet()
    navy = colors.HexColor("#223358")
    muted = colors.HexColor("#5b6d99")
    border = colors.HexColor("#dce3ef")

    h1 = ParagraphStyle("KiraH1", parent=styles["Heading1"], fontSize=18, textColor=navy, spaceAfter=4)
    h2 = ParagraphStyle("KiraH2", parent=styles["Heading2"], fontSize=12, textColor=navy, spaceBefore=14, spaceAfter=6)
    sub = ParagraphStyle("KiraSub", parent=styles["Normal"], fontSize=9.5, textColor=muted, spaceAfter=14)

    def rm(val: float | int | None) -> str:
        n = float(val or 0)
        return f"-RM {abs(n):,.2f}" if n < 0 else f"RM {n:,.2f}"

    story = [
        Paragraph(f"{company} — {p.title or 'Financial Report'}", h1),
        Paragraph(f"Period: {period_name(p.interval, p.period_start)} ({p.period_start} to {p.period_end}) · Status: {(p.status or 'draft').title()}", sub),
    ]

    pnl_data = fin_reports.pnl(db, p.period_start, p.period_end)
    bs_data = fin_reports.balance_sheet(db, p.period_end)
    cf_data = fin_reports.cash_flow(db, p.period_start, p.period_end)

    def _block_total(data: dict, title: str, point_in_time: bool = False) -> float:
        for blk in data.get("blocks") or []:
            if (blk.get("title") or "").lower() == title.lower():
                if point_in_time and blk.get("totals"):
                    return float(blk["totals"][-1] or 0)
                return float(blk.get("total") or 0)
        return 0.0

    summary_rows = [
        ["Metric", "Amount (MYR)"],
        ["Total Revenue", rm(_block_total(pnl_data, "Revenue"))],
        ["Cost of Revenue", rm(_block_total(pnl_data, "Cost of Revenue"))],
        ["Gross Profit", rm(_block_total(pnl_data, "Gross Profit"))],
        ["Total Operating Expenses", rm(_block_total(pnl_data, "Operating Expenses"))],
        ["Operating Income", rm(_block_total(pnl_data, "Operating Income"))],
        ["Net Income", rm(_block_total(pnl_data, "Net Income"))],
        ["Total Assets (as of period end)", rm(_block_total(bs_data, "Assets", point_in_time=True))],
        ["Total Liabilities (as of period end)", rm(_block_total(bs_data, "Liabilities", point_in_time=True))],
        ["Total Equity (as of period end)", rm(_block_total(bs_data, "Equity", point_in_time=True))],
        ["Net Change in Cash", rm(_block_total(cf_data, "Net Change in Cash"))],
        ["Ending Cash", rm(_block_total(cf_data, "Ending Cash"))],
    ]
    story.append(Paragraph("Executive Financial Summary", h2))
    tbl = Table(summary_rows, colWidths=[4.2 * inch, 2.7 * inch])
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), navy),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9.5),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f5f7fb")]),
        ("GRID", (0, 0), (-1, -1), 0.4, border),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
    ]))
    story.append(tbl)
    story.append(Spacer(1, 14))
    story.append(Paragraph("Generated by Kira Accounting (Malaysia MYR Edition).", sub))
    doc.build(story)
    return buf.getvalue()


@router.get("/{package_id}/pdf")
def download_pdf(package_id: str, request: Request, db: Session = Depends(get_db)):
    """Kira' Download Report PDF: the whole report, printed from its page (with ReportLab fallback when Chromium is absent)."""
    from . import report_pdf

    viewer = Viewer(request)
    p = _get(db, viewer, package_id)
    identity = getattr(request.state, "identity", None)
    if identity is None:
        raise HTTPException(401, "Sign in to download this report.")
    origin = str(request.base_url).rstrip("/")
    try:
        data = report_pdf.render(origin, viewer.slug, p.id, identity.id)
    except Exception:  # Chrome/playwright missing on Render free tier -> fall back to ReportLab PDF
        data = _render_fallback_pdf(db, viewer.le_name, p)
    name = "".join(ch for ch in f"{viewer.le_name} {p.title} {period_name(p.interval, p.period_start)}" if ch.isalnum() or ch in " -_&'.,").strip()
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{name or "Report"}.pdf"'})
