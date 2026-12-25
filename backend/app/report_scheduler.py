"""Kira' Scheduled reports, run: for every client a firm keeps (and every interval it schedules — the client's own
schedule, else the firm's), on the 1st after a completed month or quarter make that period's report as a draft
(CreateAutomatedReportDraft), then on the chosen days share the draft with the client for review and publish the
final report — emailing the client's team each time. Catching up is safe: each step happens once per period, and
the most recently completed period is the only one acted on (a period's days count from the 1st of the month after
it ends, as Kira' card badge does).
"""
from __future__ import annotations

import asyncio
import logging
from datetime import date

from sqlalchemy import select

from . import custom_reports
from . import db as books
from . import platform
from .models import ReportPackage
from .report_settings import schedule_for_run

log = logging.getLogger("kira.reports")


def last_completed(interval: str, today: date) -> tuple[date, date, date]:
    """The most recently completed period, and the 1st of the month after it (when its days start counting)."""
    if interval == "month":
        y, m = (today.year, today.month - 1) if today.month > 1 else (today.year - 1, 12)
        start, end = custom_reports.period_bounds("month", y, m)
    else:
        q = (today.month - 1) // 3 + 1
        y, q = (today.year, q - 1) if q > 1 else (today.year - 1, 4)
        start, end = custom_reports.period_bounds("quarter", y, q)
    after = date(end.year + (end.month == 12), end.month % 12 + 1, 1)
    return start, end, after


def run_for(slug: str, firm: platform.Organization, le_name: str, interval: str, schedule: dict, today: date,
            since: date | None = None) -> list[str]:
    """One client, one interval: what was done (for logs and tests). `since`: when Auto-create draft was turned on."""
    if not schedule["auto_create_draft"]:
        return []
    start, end, after = last_completed(interval, today)
    if today < after:
        return []
    done = []
    with books.use_legal_entity(slug):
        db = books.session_for(slug)
        try:
            p = db.scalar(select(ReportPackage).where(ReportPackage.creation_method == "auto", ReportPackage.interval == interval,
                                                      ReportPackage.period_start == start, ReportPackage.period_end == end))
            if p is None and since is not None and since > after:
                return []  # switched on after this period's 1st: its report isn't made (or sent) after the fact
            if p is None:
                p = custom_reports.create_package(db, interval, start, end, list(custom_reports.KINDS), author_name="",
                                                  method="auto", prepared_by=firm.name)
                done.append("created")
            origin = custom_reports._origin(None)
            common = dict(notify=True, who="Kira", slug=slug, sender=firm.name, le_name=le_name, origin=origin)
            draft_day = after.replace(day=schedule["auto_publish_draft_day"])
            final_day = after.replace(day=schedule["auto_publish_final_day"])
            if schedule["auto_publish_draft"] and p.status == "draft" and today >= draft_day:
                custom_reports.publish(db, p, as_draft=True, **common)
                done.append("published_draft")
            if schedule["auto_publish_final"] and today >= final_day and (p.status == "draft" or p.published_as_draft):
                custom_reports.publish(db, p, as_draft=False, **common)
                done.append("published_final")
        finally:
            db.close()
    return done


def run_schedules(today: date | None = None) -> dict[str, list[str]]:
    """Every scheduled client, now. Returns {"<entity>:<interval>": [steps]} for whatever was done."""
    today = today or date.today()
    out: dict[str, list[str]] = {}
    with platform.PlatformSessionLocal() as pdb:
        work = []
        for aff in pdb.scalars(select(platform.Affiliation).where(platform.Affiliation.status == "active")).all():
            le = pdb.get(platform.LegalEntity, aff.legal_entity_id)
            firm = pdb.get(platform.Organization, aff.firm_id)
            if le is None or firm is None or le.archived_at is not None:
                continue
            for interval in ("month", "quarter"):
                schedule, since = schedule_for_run(pdb, firm.id, le.id, interval)
                if schedule["auto_create_draft"]:
                    work.append((le.slug, firm, le.name, interval, schedule, since.date() if since else None))
        for slug, firm, name, interval, schedule, since in work:
            try:
                done = run_for(slug, firm, name, interval, schedule, today, since)
            except Exception:  # one client's books mustn't stop the others
                log.exception("scheduled report for %s (%s) failed", slug, interval)
                continue
            if done:
                out[f"{slug}:{interval}"] = done
    return out


async def loop(every_seconds: int = 900) -> None:
    """Check the schedules every 15 minutes while the server runs."""
    while True:
        try:
            await asyncio.to_thread(run_schedules)
        except Exception:
            log.exception("scheduled reports run failed")
        await asyncio.sleep(every_seconds)
