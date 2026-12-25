"""Malaysian Payroll, Employees & Leave (Employment Act 1955) module for Kira.

Self-contained SQLite tables (prefixed `payroll_` / `leave_`) so existing ledger,
bills, invoices, and custom reports tables are untouched and zero-regression.
"""
from __future__ import annotations

import base64
import csv
import html
import io
import json
import os
import re
import uuid
from calendar import monthrange
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, select, text
from sqlalchemy.orm import Mapped, Session, mapped_column

from .db import Base, engine, get_db, utcnow
from .models import Account

router = APIRouter(tags=["payroll-leave"])


# ---------------------------------------------------------------- ORM models
class PayrollSettings(Base):
    __tablename__ = "payroll_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    mode: Mapped[str] = mapped_column(String(32), default="automated")  # automated|import|manual|off
    epf_employer_no: Mapped[str] = mapped_column(String(64), default="123456789")
    socso_employer_code: Mapped[str] = mapped_column(String(64), default="F8702100005P")
    lhdn_employer_no: Mapped[str] = mapped_column(String(64), default="E 9089151-10")
    lhdn_employer_no_hq: Mapped[str] = mapped_column(String(64), default="")
    ssm_number: Mapped[str] = mapped_column(String(64), default="202401012345")
    require_approval: Mapped[bool] = mapped_column(Boolean, default=True)
    allow_self_approval: Mapped[bool] = mapped_column(Boolean, default=True)
    members_can_prepare: Mapped[bool] = mapped_column(Boolean, default=True)
    auto_socso_relief: Mapped[bool] = mapped_column(Boolean, default=True)
    pay_day: Mapped[int] = mapped_column(Integer, default=28)
    payment_account_id: Mapped[int | None] = mapped_column(Integer, nullable=True)


class PayrollEmployee(Base):
    __tablename__ = "payroll_employees"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(160))
    number: Mapped[str] = mapped_column(String(40), default="")
    position: Mapped[str] = mapped_column(String(120), default="")
    email: Mapped[str] = mapped_column(String(160), default="")
    gender: Mapped[str] = mapped_column(String(16), default="male")  # male|female
    nationality: Mapped[str] = mapped_column(String(24), default="citizen")  # citizen|pr|foreign
    ic_number: Mapped[str] = mapped_column(String(40), default="")
    passport_number: Mapped[str] = mapped_column(String(40), default="")
    country_code: Mapped[str] = mapped_column(String(8), default="MY")
    birth_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    join_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    leave_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    location_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    domestic_worker: Mapped[bool] = mapped_column(Boolean, default=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True)

    basic_salary: Mapped[float] = mapped_column(Float, default=0.0)
    fixed_allowance: Mapped[float] = mapped_column(Float, default=0.0)
    payment_method: Mapped[str] = mapped_column(String(24), default="bank")  # bank|cash|billplz
    bank_code: Mapped[str] = mapped_column(String(32), default="MBB")
    account_last4: Mapped[str] = mapped_column(String(8), default="")

    tax_number: Mapped[str] = mapped_column(String(64), default="")
    tax_category: Mapped[int] = mapped_column(Integer, default=1)
    children: Mapped[int] = mapped_column(Integer, default=0)
    zakat: Mapped[float] = mapped_column(Float, default=0.0)
    monthly_relief: Mapped[float] = mapped_column(Float, default=0.0)
    tax_resident: Mapped[bool] = mapped_column(Boolean, default=True)
    disabled: Mapped[bool] = mapped_column(Boolean, default=False)
    disabled_spouse: Mapped[bool] = mapped_column(Boolean, default=False)

    epf_number: Mapped[str] = mapped_column(String(40), default="")
    epf_scheme: Mapped[str] = mapped_column(String(24), default="auto")
    epf_employee_rate: Mapped[str] = mapped_column(String(16), default="")
    socso_number: Mapped[str] = mapped_column(String(40), default="")
    socso_category: Mapped[str] = mapped_column(String(16), default="auto")
    eis_covered: Mapped[str] = mapped_column(String(16), default="auto")

    prior_year: Mapped[int] = mapped_column(Integer, default=0)
    prior_gross: Mapped[float] = mapped_column(Float, default=0.0)
    prior_epf: Mapped[float] = mapped_column(Float, default=0.0)
    prior_pcb: Mapped[float] = mapped_column(Float, default=0.0)
    prior_zakat: Mapped[float] = mapped_column(Float, default=0.0)


class PayrollRun(Base):
    __tablename__ = "payroll_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    year: Mapped[int] = mapped_column(Integer)
    month: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(24), default="automated")  # automated|manual|imported
    status: Mapped[str] = mapped_column(String(24), default="draft")  # draft|pending_approval|approved|paid
    pay_date: Mapped[str] = mapped_column(String(16))
    due_date: Mapped[str] = mapped_column(String(16))
    note: Mapped[str] = mapped_column(Text, default="")
    activity: Mapped[str] = mapped_column(Text, default="[]")
    statutory_paid_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PayrollPayslip(Base):
    __tablename__ = "payroll_payslips"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(Integer, ForeignKey("payroll_runs.id", ondelete="CASCADE"))
    employee_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    name: Mapped[str] = mapped_column(String(160))
    payment_method: Mapped[str] = mapped_column(String(24), default="bank")
    payment_status: Mapped[str] = mapped_column(String(24), default="unpaid")  # unpaid|processing|paid|refunded
    payment_note: Mapped[str] = mapped_column(String(255), default="")
    items_json: Mapped[str] = mapped_column(Text, default="[]")
    overrides_json: Mapped[str] = mapped_column(Text, default="{}")
    gross: Mapped[float] = mapped_column(Float, default=0.0)
    epf_employee: Mapped[float] = mapped_column(Float, default=0.0)
    epf_employer: Mapped[float] = mapped_column(Float, default=0.0)
    socso_employee: Mapped[float] = mapped_column(Float, default=0.0)
    skbbk_employee: Mapped[float] = mapped_column(Float, default=0.0)
    socso_employer: Mapped[float] = mapped_column(Float, default=0.0)
    eis_employee: Mapped[float] = mapped_column(Float, default=0.0)
    eis_employer: Mapped[float] = mapped_column(Float, default=0.0)
    pcb: Mapped[float] = mapped_column(Float, default=0.0)
    zakat: Mapped[float] = mapped_column(Float, default=0.0)
    other_deductions: Mapped[float] = mapped_column(Float, default=0.0)
    net: Mapped[float] = mapped_column(Float, default=0.0)
    table_json: Mapped[str] = mapped_column(Text, default="{}")
    workings_json: Mapped[str] = mapped_column(Text, default="[]")


class LeaveSettings(Base):
    __tablename__ = "leave_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    rest_days_json: Mapped[str] = mapped_column(String(64), default="[5, 6]")  # 0=Mon..6=Sun
    unpaid_leave_divisor: Mapped[str] = mapped_column(String(24), default="26")
    prorate_part_months: Mapped[bool] = mapped_column(Boolean, default=True)
    holiday_state: Mapped[str] = mapped_column(String(16), default="JHR")


class LeaveType(Base):
    __tablename__ = "leave_types"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), default="custom")
    name: Mapped[str] = mapped_column(String(80))
    paid: Mapped[bool] = mapped_column(Boolean, default=True)
    builtin: Mapped[bool] = mapped_column(Boolean, default=False)
    unit: Mapped[str] = mapped_column(String(16), default="working")  # working|calendar
    entitlement_json: Mapped[str] = mapped_column(String(64), default="[8, 12, 16]")
    unlimited: Mapped[bool] = mapped_column(Boolean, default=False)
    prorate: Mapped[bool] = mapped_column(Boolean, default=True)
    carry_forward_max: Mapped[float] = mapped_column(Float, default=0.0)
    half_days: Mapped[bool] = mapped_column(Boolean, default=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class LeaveRequest(Base):
    __tablename__ = "leave_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[int] = mapped_column(Integer, ForeignKey("payroll_employees.id", ondelete="CASCADE"))
    type_id: Mapped[int] = mapped_column(Integer, ForeignKey("leave_types.id", ondelete="CASCADE"))
    start_date: Mapped[str] = mapped_column(String(16))
    end_date: Mapped[str] = mapped_column(String(16))
    half: Mapped[str] = mapped_column(String(8), default="")  # ""|am|pm
    days: Mapped[float] = mapped_column(Float, default=1.0)
    reason: Mapped[str] = mapped_column(String(500), default="")
    status: Mapped[str] = mapped_column(String(24), default="pending")  # pending|approved|rejected|cancelled
    decided_by: Mapped[str] = mapped_column(String(120), default="")
    decision_note: Mapped[str] = mapped_column(String(500), default="")
    mc_filename: Mapped[str] = mapped_column(String(255), default="")
    mc_path: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class LeaveAdjustment(Base):
    __tablename__ = "leave_adjustments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[int] = mapped_column(Integer, ForeignKey("payroll_employees.id", ondelete="CASCADE"))
    type_id: Mapped[int] = mapped_column(Integer, ForeignKey("leave_types.id", ondelete="CASCADE"))
    year: Mapped[int] = mapped_column(Integer)
    days: Mapped[float] = mapped_column(Float)
    note: Mapped[str] = mapped_column(String(300), default="")
    by: Mapped[str] = mapped_column(String(120), default="Admin")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class LeaveHoliday(Base):
    __tablename__ = "leave_holidays"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    day: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(120))
    state: Mapped[str] = mapped_column(String(16), default="")  # "" = all states
    compulsory: Mapped[bool] = mapped_column(Boolean, default=False)
    observed: Mapped[bool] = mapped_column(Boolean, default=True)
    expected: Mapped[bool] = mapped_column(Boolean, default=False)
    source: Mapped[str] = mapped_column(String(24), default="calendar")  # calendar|manual|replacement


# ---------------------------------------------------------------- Constants
MALAYSIAN_BANKS = [
    {"code": "MBB", "name": "Maybank"},
    {"code": "CIMB", "name": "CIMB Bank"},
    {"code": "PBB", "name": "Public Bank"},
    {"code": "RHB", "name": "RHB Bank"},
    {"code": "HLB", "name": "Hong Leong Bank"},
    {"code": "AMB", "name": "AmBank"},
    {"code": "BIMB", "name": "Bank Islam"},
    {"code": "UOB", "name": "UOB Malaysia"},
    {"code": "OCBC", "name": "OCBC Bank"},
    {"code": "HSBC", "name": "HSBC Bank"},
]
BANK_MAP = {b["code"]: b["name"] for b in MALAYSIAN_BANKS}

MALAYSIAN_STATES = [
    {"code": "JHR", "name": "Johor"},
    {"code": "KDH", "name": "Kedah"},
    {"code": "KTN", "name": "Kelantan"},
    {"code": "KUL", "name": "Kuala Lumpur"},
    {"code": "LBN", "name": "Labuan"},
    {"code": "MLK", "name": "Melaka"},
    {"code": "NSN", "name": "Negeri Sembilan"},
    {"code": "PHG", "name": "Pahang"},
    {"code": "PNG", "name": "Penang"},
    {"code": "PRK", "name": "Perak"},
    {"code": "PLS", "name": "Perlis"},
    {"code": "PJY", "name": "Putrajaya"},
    {"code": "SBH", "name": "Sabah"},
    {"code": "SWK", "name": "Sarawak"},
    {"code": "SGR", "name": "Selangor"},
    {"code": "TRG", "name": "Terengganu"},
]
STATE_MAP = {s["code"]: s["name"] for s in MALAYSIAN_STATES}

ITEM_KINDS = [
    {"kind": "basic", "label": "Basic salary"},
    {"kind": "allowance", "label": "Fixed allowance"},
    {"kind": "overtime", "label": "Overtime"},
    {"kind": "bonus", "label": "Bonus"},
    {"kind": "commission", "label": "Commission"},
    {"kind": "claim", "label": "Reimbursement / Claim"},
    {"kind": "unpaid_leave", "label": "Unpaid leave"},
    {"kind": "zakat", "label": "Zakat"},
    {"kind": "deduction", "label": "Other deduction"},
]

MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]


def _today_str() -> str:
    return date.today().isoformat()


def _viewer(request: Request) -> tuple[str, str, bool]:
    user = getattr(request.state, "user", None)
    name = getattr(user, "name", "") or "Admin"
    email = getattr(user, "email", "") or ""
    role = getattr(user, "role", "admin") or "admin"
    is_admin = role not in ("readonly", "member")
    return name, email, is_admin


def _age_on(birth_date_str: str | None, ref: date) -> int | None:
    if not birth_date_str:
        return None
    try:
        bd = date.fromisoformat(birth_date_str[:10])
    except ValueError:
        return None
    return ref.year - bd.year - ((ref.month, ref.day) < (bd.month, bd.day))


def _resolve_schemes(emp: PayrollEmployee, ref: date | None = None) -> dict[str, Any]:
    ref = ref or date.today()
    age = _age_on(emp.birth_date, ref)
    if emp.domestic_worker:
        epf = "none"
    elif emp.epf_scheme != "auto":
        epf = emp.epf_scheme
    elif emp.nationality == "foreign":
        epf = "foreign"
    elif age is not None and age >= 60:
        epf = "senior_pr" if emp.nationality == "pr" else "senior"
    else:
        epf = "standard"

    if emp.socso_category != "auto":
        socso = None if emp.socso_category == "none" else int(emp.socso_category)
    elif age is not None and age >= 60:
        socso = 2
    else:
        socso = 1

    if emp.eis_covered != "auto":
        eis = emp.eis_covered == "yes"
    else:
        eis = emp.nationality in ("citizen", "pr") and (age is None or 18 <= age < 60)

    return {"age": age, "epf": epf, "socso": socso, "eis": eis}


def _calc_statutory(
    emp: PayrollEmployee | None,
    gross: float,
    zakat: float = 0.0,
    auto_socso_relief: bool = True,
    overrides: dict[str, Any] | None = None,
    ref: date | None = None,
) -> tuple[dict[str, float], dict[str, float], list[str]]:
    overrides = overrides or {}
    schemes = _resolve_schemes(emp, ref) if emp else {"age": 30, "epf": "standard", "socso": 1, "eis": True}
    epf_s = schemes["epf"]

    # EPF (KWSP)
    if epf_s == "none" or gross <= 0:
        epf_ee, epf_er = 0.0, 0.0
    elif epf_s == "foreign":
        epf_ee, epf_er = round(gross * 0.02, 2), round(gross * 0.02, 2)
    elif epf_s == "senior":
        epf_ee, epf_er = 0.0, round(gross * 0.04, 2)
    elif epf_s == "senior_pr":
        epf_ee = round(gross * 0.055, 2)
        epf_er = round(gross * (0.065 if gross <= 5000 else 0.06), 2)
    else:
        ee_rate = 0.11
        if emp and str(emp.epf_employee_rate or "").strip() != "":
            try:
                ee_rate = max(0.0, float(emp.epf_employee_rate)) / 100.0
            except ValueError:
                ee_rate = 0.11
        er_rate = 0.13 if gross <= 5000 else 0.12
        epf_ee = float(round(gross * ee_rate))
        epf_er = float(round(gross * er_rate))

    # SOCSO (PERKESO) capped at RM 6,000 insured wage
    insurable = min(max(gross, 0.0), 6000.0)
    if schemes["socso"] == 1 and insurable > 0:
        socso_ee = round(insurable * 0.00495, 2)
        socso_er = round(insurable * 0.01745, 2)
    elif schemes["socso"] == 2 and insurable > 0:
        socso_ee = 0.0
        socso_er = round(insurable * 0.0125, 2)
    else:
        socso_ee, socso_er = 0.0, 0.0

    # EIS (SIP)
    if schemes["eis"] and insurable > 0:
        eis_ee = round(insurable * 0.00195, 2)
        eis_er = round(insurable * 0.00195, 2)
    else:
        eis_ee, eis_er = 0.0, 0.0

    # PCB (LHDN MTD simplified progressive estimate)
    workings: list[str] = []
    if emp and not emp.tax_resident:
        pcb = round(max(0.0, gross * 0.30 - zakat), 2)
        workings.append(f"Non-resident flat 30% on RM {gross:,.2f} = RM {gross * 0.30:,.2f}")
    else:
        annual_gross = gross * 12.0
        annual_epf = min(epf_ee * 12.0, 4000.0)
        annual_socso_eis = min((socso_ee + eis_ee) * 12.0, 350.0) if auto_socso_relief else 0.0
        self_relief = 9000.0
        spouse_relief = 4000.0 if (emp and emp.tax_category == 2) else 0.0
        child_relief = (emp.children * 2000.0) if emp else 0.0
        oku_relief = (6000.0 if (emp and emp.disabled) else 0.0) + (5000.0 if (emp and emp.disabled_spouse) else 0.0)
        tp1_relief = (emp.monthly_relief * 12.0) if emp else 0.0
        chargeable = max(0.0, annual_gross - annual_epf - annual_socso_eis - self_relief - spouse_relief - child_relief - oku_relief - tp1_relief)

        # Malaysian YA2025/2026 resident progressive brackets
        brackets = [
            (5000, 0.00), (20000, 0.01), (35000, 0.03), (50000, 0.06),
            (70000, 0.11), (100000, 0.19), (400000, 0.25), (600000, 0.26),
            (2000000, 0.28), (10**12, 0.30),
        ]
        prev = 0.0
        annual_tax = 0.0
        for limit, rate in brackets:
            if chargeable <= prev:
                break
            taxable_slice = min(chargeable, limit) - prev
            annual_tax += taxable_slice * rate
            prev = limit
        if chargeable <= 35000 and annual_tax > 0:
            rebate = 400.0 + (400.0 if spouse_relief > 0 else 0.0)
            annual_tax = max(0.0, annual_tax - rebate)
        pcb = round(max(0.0, annual_tax / 12.0 - zakat), 2)
        workings.extend([
            f"Estimated annual gross: RM {annual_gross:,.2f}",
            f"Reliefs (self + EPF + SOCSO/EIS + family/TP1): RM {annual_epf + annual_socso_eis + self_relief + spouse_relief + child_relief + oku_relief + tp1_relief:,.2f}",
            f"Chargeable income: RM {chargeable:,.2f}",
            f"Estimated annual tax: RM {annual_tax:,.2f} -> Monthly PCB: RM {pcb:,.2f}",
        ])

    table_vals = {
        "epf_employee": epf_ee,
        "epf_employer": epf_er,
        "socso_employee": socso_ee,
        "skbbk_employee": 0.0,
        "socso_employer": socso_er,
        "eis_employee": eis_ee,
        "eis_employer": eis_er,
        "pcb": pcb,
    }
    final_vals = dict(table_vals)
    for k, ov in overrides.items():
        if k not in final_vals:
            continue
        if isinstance(ov, dict) and "amount" in ov:
            final_vals[k] = round(float(ov["amount"] or 0.0), 2)
        elif isinstance(ov, (int, float)) or (isinstance(ov, str) and ov.strip()):
            try:
                final_vals[k] = round(float(ov), 2)
            except ValueError:
                pass
    return final_vals, table_vals, workings


# ---------------------------------------------------------------- Seed / Init
_seeded = False


MC_UPLOAD_DIR = Path(__file__).resolve().parent.parent / "uploads" / "mc"
MC_MAX_BYTES = 5 * 1024 * 1024


_ensured_binds: set[str] = set()


def ensure_tables(bind=None) -> None:
    target = bind or engine
    key = str(getattr(target, "url", id(target)))
    if key in _ensured_binds:
        return
    Base.metadata.create_all(bind=target)
    # Idempotent migration for existing SQLite databases created before MC fields existed.
    if hasattr(target, "begin") and not hasattr(target, "in_transaction"):
        with target.begin() as conn:
            cols = {row[1] for row in conn.execute(text("PRAGMA table_info(leave_requests)")).fetchall()}
            if "mc_filename" not in cols:
                conn.execute(text("ALTER TABLE leave_requests ADD COLUMN mc_filename VARCHAR(255) DEFAULT ''"))
            if "mc_path" not in cols:
                conn.execute(text("ALTER TABLE leave_requests ADD COLUMN mc_path VARCHAR(500) DEFAULT ''"))
    else:
        cols = {row[1] for row in target.execute(text("PRAGMA table_info(leave_requests)")).fetchall()}
        if "mc_filename" not in cols:
            target.execute(text("ALTER TABLE leave_requests ADD COLUMN mc_filename VARCHAR(255) DEFAULT ''"))
        if "mc_path" not in cols:
            target.execute(text("ALTER TABLE leave_requests ADD COLUMN mc_path VARCHAR(500) DEFAULT ''"))
    _ensured_binds.add(key)


import threading

_seed_lock = threading.Lock()


def _seed_if_empty(db: Session) -> None:
    global _seeded
    if _seeded and db.scalar(select(PayrollSettings.id).limit(1)) is not None:
        return
    with _seed_lock:
        _seed_if_empty_locked(db)


def _seed_if_empty_locked(db: Session) -> None:
    global _seeded
    ensure_tables(db.connection())
    if _seeded and db.scalar(select(PayrollSettings.id).limit(1)) is not None:
        return

    if db.scalar(select(PayrollSettings.id).limit(1)) is None:
        bank_acc = db.scalar(select(Account).where(Account.type == "asset").limit(1))
        db.add(PayrollSettings(mode="automated", payment_account_id=bank_acc.id if bank_acc else None))

    if db.scalar(select(LeaveSettings.id).limit(1)) is None:
        db.add(LeaveSettings(rest_days_json="[5, 6]", unpaid_leave_divisor="26", prorate_part_months=True, holiday_state="JHR"))

    if db.scalar(select(LeaveType.id).limit(1)) is None:
        db.add_all([
            LeaveType(code="annual", name="Annual Leave", paid=True, builtin=True, unit="working", entitlement_json="[8, 12, 16]", prorate=True, carry_forward_max=5, half_days=True),
            LeaveType(code="sick", name="Sick Leave", paid=True, builtin=True, unit="working", entitlement_json="[14, 18, 22]", prorate=False, carry_forward_max=0, half_days=True),
            LeaveType(code="hospitalisation", name="Hospitalisation Leave", paid=True, builtin=True, unit="calendar", entitlement_json="[60, 60, 60]", prorate=False, carry_forward_max=0, half_days=False),
            LeaveType(code="maternity", name="Maternity Leave", paid=True, builtin=True, unit="calendar", entitlement_json="[98, 98, 98]", prorate=False, carry_forward_max=0, half_days=False),
            LeaveType(code="paternity", name="Paternity Leave", paid=True, builtin=True, unit="calendar", entitlement_json="[7, 7, 7]", prorate=False, carry_forward_max=0, half_days=False),
            LeaveType(code="unpaid", name="Unpaid Leave", paid=False, builtin=True, unit="working", entitlement_json="[0, 0, 0]", unlimited=True, prorate=False, carry_forward_max=0, half_days=True),
        ])

    if db.scalar(select(LeaveHoliday.id).limit(1)) is None:
        holidays_2026 = [
            ("2026-01-01", "New Year's Day", "", False),
            ("2026-02-17", "Chinese New Year", "", False),
            ("2026-02-18", "Chinese New Year (Day 2)", "", False),
            ("2026-03-20", "Hari Raya Aidilfitri", "", False),
            ("2026-03-21", "Hari Raya Aidilfitri (Day 2)", "", False),
            ("2026-03-23", "Sultan of Johor's Birthday", "JHR", True),
            ("2026-05-01", "Labour Day", "", True),
            ("2026-05-27", "Hari Raya Haji", "", False),
            ("2026-06-01", "Yang di-Pertuan Agong's Birthday", "", True),
            ("2026-08-31", "National Day (Merdeka)", "", True),
            ("2026-09-16", "Malaysia Day", "", True),
            ("2026-11-08", "Deepavali", "", False),
            ("2026-12-25", "Christmas Day", "", False),
        ]
        for day_s, hname, st, comp in holidays_2026:
            db.add(LeaveHoliday(day=day_s, name=hname, state=st, compulsory=comp, observed=True, source="calendar"))

    db.flush()

    if db.scalar(select(PayrollEmployee.id).limit(1)) is None:
        emps = [
            PayrollEmployee(
                name="Kor Yee Heng", number="EMP-001", position="Engineering Lead",
                email="koryee.heng@graduate.utm.my", gender="male", nationality="citizen",
                ic_number="030512-01-5431", birth_date="2003-05-12", join_date="2025-01-15",
                basic_salary=5800.0, fixed_allowance=400.0, payment_method="bank", bank_code="MBB",
                account_last4="8821", tax_number="IG25891044010", tax_category=1, epf_number="19823411",
            ),
            PayrollEmployee(
                name="Nurul Aina binti Razak", number="EMP-002", position="Finance Executive",
                email="aina.razak@kira.local", gender="female", nationality="citizen",
                ic_number="980821-14-6214", birth_date="1998-08-21", join_date="2024-06-01",
                basic_salary=4200.0, fixed_allowance=300.0, payment_method="bank", bank_code="CIMB",
                account_last4="3109", tax_number="IG24118820050", tax_category=1, epf_number="18452219",
            ),
            PayrollEmployee(
                name="Tan Wei Ming", number="EMP-003", position="Product Designer",
                email="weiming.tan@kira.local", gender="male", nationality="citizen",
                ic_number="961103-08-5107", birth_date="1996-11-03", join_date="2023-03-01",
                basic_salary=4800.0, fixed_allowance=200.0, payment_method="bank", bank_code="PBB",
                account_last4="7740", tax_number="IG22904113080", tax_category=2, children=1, epf_number="16390284",
            ),
            PayrollEmployee(
                name="Kavitha Subramaniam", number="EMP-004", position="Operations Coordinator",
                email="kavitha@kira.local", gender="female", nationality="citizen",
                ic_number="990418-10-5822", birth_date="1999-04-18", join_date="2025-07-01",
                basic_salary=3400.0, fixed_allowance=150.0, payment_method="bank", bank_code="RHB",
                account_last4="4512", tax_number="IG26011489020", tax_category=1, epf_number="20194481",
            ),
        ]
        db.add_all(emps)
        db.flush()

        # Seed Oct 2026 (Paid) and Nov 2026 (Draft) pay runs
        _create_automated_run(db, 2026, 10, "2026-10-28", status="paid", mark_all_paid=True, actor="Kor Yee Heng")
        _create_automated_run(db, 2026, 11, "2026-11-28", status="draft", mark_all_paid=False, actor="Kor Yee Heng")

        # Seed sample leave requests
        annual = db.scalar(select(LeaveType).where(LeaveType.code == "annual"))
        sick = db.scalar(select(LeaveType).where(LeaveType.code == "sick"))
        if annual and sick:
            db.add_all([
                LeaveRequest(employee_id=emps[1].id, type_id=annual.id, start_date="2026-10-12", end_date="2026-10-13", days=2.0, reason="Family trip to Melaka", status="approved", decided_by="Kor Yee Heng"),
                LeaveRequest(employee_id=emps[2].id, type_id=sick.id, start_date="2026-11-04", end_date="2026-11-04", days=1.0, reason="Fever (MC attached)", status="approved", decided_by="Kor Yee Heng"),
                LeaveRequest(employee_id=emps[3].id, type_id=annual.id, start_date="2026-12-28", end_date="2026-12-30", days=3.0, reason="Year-end family break", status="pending"),
            ])

    db.commit()
    _seeded = True


def _due_date_for(year: int, month: int) -> str:
    ny, nm = (year + 1, 1) if month == 12 else (year, month + 1)
    return date(ny, nm, 15).isoformat()


def _create_automated_run(
    db: Session,
    year: int,
    month: int,
    pay_date_str: str,
    status: str = "draft",
    mark_all_paid: bool = False,
    actor: str = "Admin",
) -> PayrollRun:
    settings = db.scalar(select(PayrollSettings).limit(1))
    auto_relief = settings.auto_socso_relief if settings else True
    due_s = _due_date_for(year, month)
    stat_paid = {}
    if mark_all_paid:
        for body in ("epf", "perkeso", "pcb"):
            stat_paid[body] = {"date": due_s, "reference": f"{body.upper()}-{year}{month:02d}", "memo": "Remitted on time", "runs": []}

    run = PayrollRun(
        year=year,
        month=month,
        kind="automated",
        status=status,
        pay_date=pay_date_str,
        due_date=due_s,
        activity=json.dumps([{"action": "created", "by": actor, "at": utcnow().isoformat(), "note": ""}]),
        statutory_paid_json=json.dumps(stat_paid),
    )
    db.add(run)
    db.flush()

    if mark_all_paid:
        for body in stat_paid:
            stat_paid[body]["runs"] = [run.id]
        run.statutory_paid_json = json.dumps(stat_paid)

    days_in_month = monthrange(year, month)[1]
    month_start = date(year, month, 1)
    ref_date = date(year, month, days_in_month)
    ls = db.scalar(select(LeaveSettings).limit(1))
    divisor_mode = ls.unpaid_leave_divisor if ls else "26"
    st_code = ls.holiday_state if ls else "JHR"
    rest_days_set = set(json.loads(ls.rest_days_json if ls else "[5, 6]"))
    if divisor_mode == "calendar":
        unpaid_divisor = float(days_in_month)
    elif divisor_mode == "working":
        working_cnt = sum(1 for d in range(1, days_in_month + 1) if date(year, month, d).weekday() not in rest_days_set)
        unpaid_divisor = float(max(working_cnt, 1))
    else:
        unpaid_divisor = 26.0
    unpaid_type_ids = {t.id for t in db.scalars(select(LeaveType).where(LeaveType.paid.is_(False))).all()}
    approved_unpaid = (
        db.scalars(select(LeaveRequest).where(LeaveRequest.status == "approved", LeaveRequest.type_id.in_(unpaid_type_ids))).all()
        if unpaid_type_ids else []
    )
    emps = db.scalars(select(PayrollEmployee).where(PayrollEmployee.active.is_(True)).order_by(PayrollEmployee.id)).all()
    for emp in emps:
        items = [{"kind": "basic", "label": "Basic salary", "amount": emp.basic_salary, "auto": ""}]
        if emp.fixed_allowance > 0:
            items.append({"kind": "allowance", "label": "Fixed allowance", "amount": emp.fixed_allowance, "auto": ""})
        gross = round(emp.basic_salary + emp.fixed_allowance, 2)
        unpaid_days = 0.0
        for lr in approved_unpaid:
            if lr.employee_id != emp.id:
                continue
            try:
                l_sd = date.fromisoformat(lr.start_date[:10])
                l_ed = date.fromisoformat(lr.end_date[:10])
            except ValueError:
                continue
            ov_start = max(l_sd, month_start)
            ov_end = min(l_ed, ref_date)
            if ov_start <= ov_end:
                if ov_start == l_sd and ov_end == l_ed:
                    unpaid_days += float(lr.days or 0.0)
                else:
                    unpaid_days += _count_leave_days(db, ov_start.isoformat(), ov_end.isoformat(), "", "working", st_code)
        unpaid_ded = round((gross / unpaid_divisor) * unpaid_days, 2) if unpaid_days > 0 and gross > 0 else 0.0
        if unpaid_ded > 0:
            items.append({"kind": "unpaid_leave", "label": f"Unpaid leave ({unpaid_days:g}d)", "amount": unpaid_ded, "auto": "leave"})
        if emp.zakat > 0:
            items.append({"kind": "zakat", "label": "Zakat", "amount": emp.zakat, "auto": ""})
        taxable_gross = max(0.0, round(gross - unpaid_ded, 2))
        vals, table_vals, workings = _calc_statutory(emp, taxable_gross, emp.zakat, auto_relief, {}, ref_date)
        net = round(taxable_gross - vals["epf_employee"] - vals["socso_employee"] - vals["skbbk_employee"] - vals["eis_employee"] - vals["pcb"] - emp.zakat, 2)
        db.add(PayrollPayslip(
            run_id=run.id,
            employee_id=emp.id,
            name=emp.name,
            payment_method=emp.payment_method,
            payment_status="paid" if mark_all_paid else "unpaid",
            items_json=json.dumps(items),
            overrides_json="{}",
            gross=taxable_gross,
            epf_employee=vals["epf_employee"],
            epf_employer=vals["epf_employer"],
            socso_employee=vals["socso_employee"],
            skbbk_employee=vals["skbbk_employee"],
            socso_employer=vals["socso_employer"],
            eis_employee=vals["eis_employee"],
            eis_employer=vals["eis_employer"],
            pcb=vals["pcb"],
            zakat=emp.zakat,
            other_deductions=0.0,
            net=net,
            table_json=json.dumps(table_vals),
            workings_json=json.dumps(workings),
        ))
    db.flush()
    return run


# ---------------------------------------------------------------- Serializers
def _serialize_employee(emp: PayrollEmployee) -> dict[str, Any]:
    return {
        "id": emp.id,
        "name": emp.name,
        "number": emp.number,
        "position": emp.position,
        "email": emp.email,
        "gender": emp.gender,
        "nationality": emp.nationality,
        "ic_number": emp.ic_number,
        "passport_number": emp.passport_number,
        "country_code": emp.country_code,
        "birth_date": emp.birth_date,
        "join_date": emp.join_date,
        "leave_date": emp.leave_date,
        "location_id": emp.location_id,
        "domestic_worker": emp.domestic_worker,
        "active": emp.active,
        "basic_salary": emp.basic_salary,
        "fixed_allowance": emp.fixed_allowance,
        "payment_method": emp.payment_method,
        "bank_code": emp.bank_code,
        "bank_name": BANK_MAP.get(emp.bank_code, emp.bank_code),
        "account_last4": emp.account_last4,
        "tax_number": emp.tax_number,
        "tax_category": emp.tax_category,
        "children": emp.children,
        "zakat": emp.zakat,
        "monthly_relief": emp.monthly_relief,
        "tax_resident": emp.tax_resident,
        "disabled": emp.disabled,
        "disabled_spouse": emp.disabled_spouse,
        "epf_number": emp.epf_number,
        "epf_scheme": emp.epf_scheme,
        "epf_employee_rate": emp.epf_employee_rate,
        "socso_number": emp.socso_number,
        "socso_category": emp.socso_category,
        "eis_covered": emp.eis_covered,
        "prior_year": emp.prior_year,
        "prior_gross": emp.prior_gross,
        "prior_epf": emp.prior_epf,
        "prior_pcb": emp.prior_pcb,
        "prior_zakat": emp.prior_zakat,
        "schemes": _resolve_schemes(emp),
    }


def _serialize_payslip(slip: PayrollPayslip, emp: PayrollEmployee | None = None) -> dict[str, Any]:
    return {
        "id": slip.id,
        "run_id": slip.run_id,
        "employee_id": slip.employee_id,
        "name": slip.name,
        "position": emp.position if emp else "",
        "payment_method": slip.payment_method,
        "payment_status": slip.payment_status,
        "payment_note": slip.payment_note,
        "items": json.loads(slip.items_json or "[]"),
        "overrides": json.loads(slip.overrides_json or "{}"),
        "gross": slip.gross,
        "epf_employee": slip.epf_employee,
        "epf_employer": slip.epf_employer,
        "socso_employee": slip.socso_employee,
        "skbbk_employee": slip.skbbk_employee,
        "socso_employer": slip.socso_employer,
        "eis_employee": slip.eis_employee,
        "eis_employer": slip.eis_employer,
        "pcb": slip.pcb,
        "zakat": slip.zakat,
        "other_deductions": slip.other_deductions,
        "net": slip.net,
        "table": json.loads(slip.table_json or "{}"),
        "workings": json.loads(slip.workings_json or "[]"),
        "schemes": _resolve_schemes(emp) if emp else None,
    }


def _serialize_run(db: Session, run: PayrollRun, include_details: bool = False) -> dict[str, Any]:
    slips = db.scalars(select(PayrollPayslip).where(PayrollPayslip.run_id == run.id).order_by(PayrollPayslip.id)).all()
    emps_map = {e.id: e for e in db.scalars(select(PayrollEmployee)).all()}
    gross = round(sum(s.gross for s in slips), 2)
    net = round(sum(s.net for s in slips), 2)
    epf_ee = round(sum(s.epf_employee for s in slips), 2)
    epf_er = round(sum(s.epf_employer for s in slips), 2)
    socso_ee = round(sum(s.socso_employee + s.skbbk_employee for s in slips), 2)
    socso_er = round(sum(s.socso_employer for s in slips), 2)
    eis_ee = round(sum(s.eis_employee for s in slips), 2)
    eis_er = round(sum(s.eis_employer for s in slips), 2)
    pcb = round(sum(s.pcb for s in slips), 2)
    employer_cost = round(gross + epf_er + socso_er + eis_er, 2)
    paid_count = sum(1 for s in slips if s.payment_status == "paid")

    stat_paid = json.loads(run.statutory_paid_json or "{}")
    today_s = _today_str()
    stat_amounts = {
        "epf": round(epf_ee + epf_er, 2),
        "perkeso": round(socso_ee + socso_er + eis_ee + eis_er, 2),
        "pcb": pcb,
    }
    statutory = {}
    states = []
    for body, amt in stat_amounts.items():
        if amt <= 0:
            st = "none"
        elif body in stat_paid:
            st = "paid"
        elif run.status in ("approved", "paid") and today_s > run.due_date:
            st = "overdue"
        else:
            st = "due"
        statutory[body] = {"amount": amt, "state": st, "paid": stat_paid.get(body)}
        if st != "none":
            states.append(st)

    if "overdue" in states:
        stat_summary = "overdue"
    elif states and all(s == "paid" for s in states):
        stat_summary = "paid"
    else:
        stat_summary = "due"

    out: dict[str, Any] = {
        "id": run.id,
        "year": run.year,
        "month": run.month,
        "label": f"{MONTH_NAMES[run.month - 1]} {run.year}",
        "kind": run.kind,
        "status": run.status,
        "pay_date": run.pay_date,
        "due_date": run.due_date,
        "headcount": len(slips),
        "paid_count": paid_count,
        "totals": {
            "gross": gross,
            "net": net,
            "epf_employee": epf_ee,
            "epf_employer": epf_er,
            "socso_employee": socso_ee,
            "socso_employer": socso_er,
            "eis_employee": eis_ee,
            "eis_employer": eis_er,
            "pcb": pcb,
            "employer_cost": employer_cost,
        },
        "statutory": statutory,
        "statutory_paid": stat_paid,
        "statutory_summary": stat_summary,
    }

    if include_details:
        findings = []
        for s in slips:
            emp = emps_map.get(s.employee_id) if s.employee_id else None
            if emp and not (emp.ic_number or emp.passport_number):
                findings.append({"level": "error", "employee": s.name, "payslip_id": s.id, "message": "Missing IC / Passport number required for statutory files.", "source": "rule"})
            if emp and emp.payment_method != "cash" and not emp.account_last4:
                findings.append({"level": "warning", "employee": s.name, "payslip_id": s.id, "message": "No bank account saved for bulk transfer.", "source": "rule"})
            if s.overrides_json and s.overrides_json != "{}":
                findings.append({"level": "info", "employee": s.name, "payslip_id": s.id, "message": "Manual statutory override applied.", "source": "rule"})
        errors_n = sum(1 for f in findings if f["level"] == "error")
        warns_n = sum(1 for f in findings if f["level"] == "warning")
        out["payslips"] = [_serialize_payslip(s, emps_map.get(s.employee_id)) for s in slips]
        out["activity"] = json.loads(run.activity or "[]")
        out["check"] = {
            "checked_at": utcnow().isoformat(),
            "errors": errors_n,
            "warnings": warns_n,
            "findings": findings,
            "ai": {
                "summary": (
                    f"Reviewed {len(slips)} payslips totaling RM {gross:,.2f} gross (RM {employer_cost:,.2f} employer cost). "
                    + ("All mandatory statutory fields look complete." if errors_n == 0 else f"Fix {errors_n} blocking item(s) before submitting.")
                )
            },
        }
    return out


# ---------------------------------------------------------------- Payroll Endpoints
@router.get("/api/payroll")
def payroll_overview(request: Request, db: Session = Depends(get_db)):
    _seed_if_empty(db)
    _, _, is_admin = _viewer(request)
    st = db.scalar(select(PayrollSettings).limit(1))
    runs = db.scalars(select(PayrollRun).order_by(PayrollRun.year.desc(), PayrollRun.month.desc(), PayrollRun.id.desc())).all()
    emp_count = len(db.scalars(select(PayrollEmployee.id).where(PayrollEmployee.active.is_(True))).all())
    pay_accounts = [
        {"id": a.id, "name": a.name}
        for a in db.scalars(select(Account).where(Account.type == "asset").order_by(Account.name)).all()
    ]
    return {
        "today": _today_str(),
        "is_admin": is_admin,
        "employees": emp_count,
        "settings": {
            "mode": st.mode if st else "automated",
            "epf_employer_no": st.epf_employer_no if st else "",
            "socso_employer_code": st.socso_employer_code if st else "",
            "lhdn_employer_no": st.lhdn_employer_no if st else "",
            "lhdn_employer_no_hq": st.lhdn_employer_no_hq if st else "",
            "ssm_number": st.ssm_number if st else "",
            "require_approval": st.require_approval if st else True,
            "allow_self_approval": st.allow_self_approval if st else True,
            "members_can_prepare": st.members_can_prepare if st else True,
            "auto_socso_relief": st.auto_socso_relief if st else True,
            "pay_day": st.pay_day if st else 28,
            "payment_account_id": st.payment_account_id if st else None,
        },
        "runs": [_serialize_run(db, r) for r in runs],
        "pay_accounts": pay_accounts,
        "banks": MALAYSIAN_BANKS,
        "item_kinds": ITEM_KINDS,
    }


@router.put("/api/payroll/settings")
def update_payroll_settings(payload: dict[str, Any], db: Session = Depends(get_db)):
    _seed_if_empty(db)
    st = db.scalar(select(PayrollSettings).limit(1))
    if not st:
        st = PayrollSettings()
        db.add(st)
    changes = payload.get("changes", payload)
    for k in (
        "mode", "epf_employer_no", "socso_employer_code", "lhdn_employer_no",
        "lhdn_employer_no_hq", "ssm_number", "require_approval", "allow_self_approval",
        "members_can_prepare", "auto_socso_relief", "pay_day", "payment_account_id",
    ):
        if k in changes:
            val = changes[k]
            if k == "pay_day":
                try:
                    val = max(1, min(31, int(val)))
                except (TypeError, ValueError):
                    val = 28
            setattr(st, k, val)
    db.commit()
    return {
        "ok": True,
        "mode": st.mode,
        "epf_employer_no": st.epf_employer_no,
        "socso_employer_code": st.socso_employer_code,
        "lhdn_employer_no": st.lhdn_employer_no,
        "lhdn_employer_no_hq": st.lhdn_employer_no_hq,
        "ssm_number": st.ssm_number,
        "require_approval": st.require_approval,
        "allow_self_approval": st.allow_self_approval,
        "members_can_prepare": st.members_can_prepare,
        "auto_socso_relief": st.auto_socso_relief,
        "pay_day": st.pay_day,
        "payment_account_id": st.payment_account_id,
    }


@router.get("/api/payroll/employees")
def list_employees(db: Session = Depends(get_db)):
    _seed_if_empty(db)
    emps = db.scalars(select(PayrollEmployee).order_by(PayrollEmployee.active.desc(), PayrollEmployee.name)).all()
    return [_serialize_employee(e) for e in emps]


@router.post("/api/payroll/employees")
def create_employee(payload: dict[str, Any], db: Session = Depends(get_db)):
    _seed_if_empty(db)
    name = (payload.get("name") or "").strip()
    if not name:
        raise HTTPException(422, "Employee full name is required.")
    emp = PayrollEmployee(name=name)
    _apply_employee_fields(emp, payload)
    db.add(emp)
    db.commit()
    db.refresh(emp)
    return _serialize_employee(emp)


@router.put("/api/payroll/employees/{emp_id}")
def update_employee(emp_id: int, payload: dict[str, Any], db: Session = Depends(get_db)):
    _seed_if_empty(db)
    emp = db.get(PayrollEmployee, emp_id)
    if not emp:
        raise HTTPException(404, "Employee not found.")
    _apply_employee_fields(emp, payload)
    db.commit()
    db.refresh(emp)
    return _serialize_employee(emp)


def _apply_employee_fields(emp: PayrollEmployee, p: dict[str, Any]) -> None:
    fields = (
        "name", "number", "position", "email", "gender", "nationality", "ic_number",
        "passport_number", "country_code", "birth_date", "join_date", "leave_date",
        "location_id", "domestic_worker", "active", "basic_salary", "fixed_allowance",
        "payment_method", "bank_code", "tax_number", "tax_category", "children",
        "zakat", "monthly_relief", "tax_resident", "disabled", "disabled_spouse",
        "epf_number", "epf_scheme", "epf_employee_rate", "socso_number", "socso_category",
        "eis_covered", "prior_year", "prior_gross", "prior_epf", "prior_pcb", "prior_zakat",
    )
    for k in fields:
        if k in p:
            val = p[k]
            if k in ("basic_salary", "fixed_allowance", "zakat", "monthly_relief", "prior_gross", "prior_epf", "prior_pcb", "prior_zakat"):
                val = float(val or 0.0)
            elif k == "tax_category":
                if isinstance(val, str) and not val.isdigit():
                    val = {"single": 1, "married_non_working": 2, "married_working": 3}.get(val, 1)
                else:
                    val = int(val or 1)
            elif k in ("children", "prior_year"):
                val = int(val or 0)
            elif k in ("epf_employee_rate", "socso_category", "eis_covered"):
                if isinstance(val, bool):
                    val = "yes" if val else "no"
                else:
                    val = "" if val is None else str(val)
            setattr(emp, k, val)
    acct = p.get("account_number") or p.get("account_last4")
    if acct is not None and isinstance(acct, str) and acct.strip():
        digits_only = "".join(ch for ch in acct if ch.isdigit())
        emp.account_last4 = digits_only[-4:] if digits_only else acct.strip()[-4:]


@router.get("/api/payroll/employees/{emp_id}/details")
def employee_details(emp_id: int, year: int | None = None, db: Session = Depends(get_db)):
    _seed_if_empty(db)
    emp = db.get(PayrollEmployee, emp_id)
    if not emp:
        raise HTTPException(404, "Employee not found.")
    target_year = year or date.today().year
    slips = db.scalars(select(PayrollPayslip).where(PayrollPayslip.employee_id == emp_id)).all()
    runs_map = {r.id: r for r in db.scalars(select(PayrollRun)).all()}
    slip_rows = []
    years = {target_year}
    for s in slips:
        r = runs_map.get(s.run_id)
        if not r:
            continue
        years.add(r.year)
        slip_rows.append({
            "id": s.id, "run_id": r.id, "year": r.year, "month": r.month,
            "pay_date": r.pay_date, "run_status": r.status, "payment_status": s.payment_status,
            "gross": s.gross, "net": s.net,
            "epf_employee": s.epf_employee, "epf_employer": s.epf_employer,
            "socso_employee": s.socso_employee + s.skbbk_employee, "socso_employer": s.socso_employer,
            "eis_employee": s.eis_employee, "eis_employer": s.eis_employer,
            "pcb": s.pcb, "zakat": s.zakat,
        })
    slip_rows.sort(key=lambda x: (x["year"], x["month"]), reverse=True)
    approved_year = [s for s in slip_rows if s["year"] == target_year and s["run_status"] in ("approved", "paid")]
    totals = {
        k: round(sum(s[k] for s in approved_year), 2)
        for k in ("gross", "net", "epf_employee", "epf_employer", "socso_employee", "socso_employer", "eis_employee", "eis_employer", "pcb", "zakat")
    }
    leave_summary = _employee_leave_balances(db, emp, target_year)
    return {
        "year": target_year,
        "years": sorted(years, reverse=True),
        "employee": _serialize_employee(emp),
        "months_counted": len(approved_year),
        "totals": totals,
        "payslips": slip_rows,
        "leave": leave_summary,
    }


@router.post("/api/payroll/runs")
def create_run(payload: dict[str, Any], request: Request, db: Session = Depends(get_db)):
    _seed_if_empty(db)
    actor, _, _ = _viewer(request)
    try:
        year = int(payload.get("year") or date.today().year)
        month = int(payload.get("month") or date.today().month)
    except (TypeError, ValueError):
        raise HTTPException(422, "Invalid year or month.")
    if not (1900 <= year <= 2100) or not (1 <= month <= 12):
        raise HTTPException(422, "Invalid year or month.")
    st = db.scalar(select(PayrollSettings).limit(1))
    pay_day = max(1, min(st.pay_day if st else 28, monthrange(year, month)[1]))
    pay_date_s = payload.get("pay_date") or date(year, month, pay_day).isoformat()
    run = _create_automated_run(db, year, month, pay_date_s, status="draft", mark_all_paid=False, actor=actor)
    db.commit()
    return _serialize_run(db, run, include_details=True)


@router.post("/api/payroll/runs/manual")
def create_manual_run(payload: dict[str, Any], request: Request, db: Session = Depends(get_db)):
    _seed_if_empty(db)
    actor, _, _ = _viewer(request)
    try:
        year = int(payload.get("year") or date.today().year)
        month = int(payload.get("month") or date.today().month)
    except (TypeError, ValueError):
        raise HTTPException(422, "Invalid year or month.")
    if not (1900 <= year <= 2100) or not (1 <= month <= 12):
        raise HTTPException(422, "Invalid year or month.")
    gross = float(payload.get("gross") or 0.0)
    if gross <= 0:
        raise HTTPException(422, "Gross pay must be greater than 0.")
    pay_date_s = date(year, month, min(28, monthrange(year, month)[1])).isoformat()
    run = PayrollRun(
        year=year, month=month, kind="manual", status="draft",
        pay_date=pay_date_s, due_date=_due_date_for(year, month),
        note=payload.get("note") or "",
        activity=json.dumps([{"action": "created", "by": actor, "at": utcnow().isoformat(), "note": "Manual monthly totals"}]),
    )
    db.add(run)
    db.flush()
    epf_ee = float(payload.get("epf_employee") or 0.0)
    epf_er = float(payload.get("epf_employer") or 0.0)
    socso_ee = float(payload.get("socso_employee") or 0.0)
    socso_er = float(payload.get("socso_employer") or 0.0)
    eis_ee = float(payload.get("eis_employee") or 0.0)
    eis_er = float(payload.get("eis_employer") or 0.0)
    pcb = float(payload.get("pcb") or 0.0)
    zakat = float(payload.get("zakat") or 0.0)
    other = float(payload.get("other_deductions") or 0.0)
    net = round(gross - epf_ee - socso_ee - eis_ee - pcb - zakat - other, 2)
    headcount = int(payload.get("headcount") or 1)
    db.add(PayrollPayslip(
        run_id=run.id, employee_id=None, name=f"Monthly Totals ({headcount} staff)",
        payment_method="bank", payment_status="unpaid",
        items_json=json.dumps([{"kind": "basic", "label": "Monthly gross totals", "amount": gross}]),
        gross=gross, epf_employee=epf_ee, epf_employer=epf_er,
        socso_employee=socso_ee, socso_employer=socso_er,
        eis_employee=eis_ee, eis_employer=eis_er,
        pcb=pcb, zakat=zakat, other_deductions=other, net=net,
    ))
    db.commit()
    return _serialize_run(db, run, include_details=True)


@router.get("/api/payroll/import-template")
def payroll_import_template():
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["name", "gross", "epf_employee", "epf_employer", "socso_employee", "socso_employer", "eis_employee", "eis_employer", "pcb", "zakat"])
    w.writerow(["Sample Employee", "4500.00", "495.00", "585.00", "22.25", "78.55", "8.90", "8.90", "65.00", "0.00"])
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="kira-payroll-template.csv"'})


@router.post("/api/payroll/runs/import")
def import_payroll_run(payload: dict[str, Any], request: Request, db: Session = Depends(get_db)):
    _seed_if_empty(db)
    actor, _, _ = _viewer(request)
    try:
        year = int(payload.get("year") or date.today().year)
        month = int(payload.get("month") or date.today().month)
    except (TypeError, ValueError):
        raise HTTPException(422, "Invalid year or month.")
    if not (1900 <= year <= 2100) or not (1 <= month <= 12):
        raise HTTPException(422, "Invalid year or month.")
    csv_text = (payload.get("csv") or "").strip()
    if not csv_text:
        raise HTTPException(422, "CSV content is empty.")
    reader = csv.DictReader(io.StringIO(csv_text))
    headers = {h.strip() for h in (reader.fieldnames or []) if h}
    if not {"name", "gross"}.issubset(headers):
        raise HTTPException(422, "CSV must include 'name' and 'gross' header columns.")
    rows = list(reader)
    if not rows:
        raise HTTPException(422, "No rows found in CSV.")
    parsed_rows = []
    for idx, r in enumerate(rows, start=2):
        try:
            g = float(r.get("gross") or 0)
            epf_ee = float(r.get("epf_employee") or 0)
            epf_er = float(r.get("epf_employer") or 0)
            socso_ee = float(r.get("socso_employee") or 0)
            socso_er = float(r.get("socso_employer") or 0)
            eis_ee = float(r.get("eis_employee") or 0)
            eis_er = float(r.get("eis_employer") or 0)
            pcb = float(r.get("pcb") or 0)
            zakat = float(r.get("zakat") or 0)
        except (TypeError, ValueError):
            raise HTTPException(422, f"Invalid numeric value on CSV row {idx}.")
        parsed_rows.append(((r.get("name") or "Employee").strip(), g, epf_ee, epf_er, socso_ee, socso_er, eis_ee, eis_er, pcb, zakat))
    pay_date_s = date(year, month, min(28, monthrange(year, month)[1])).isoformat()
    run = PayrollRun(
        year=year, month=month, kind="imported", status="draft",
        pay_date=pay_date_s, due_date=_due_date_for(year, month),
        activity=json.dumps([{"action": "imported", "by": actor, "at": utcnow().isoformat(), "note": f"{len(parsed_rows)} rows"}]),
    )
    db.add(run)
    db.flush()
    for name_s, g, epf_ee, epf_er, socso_ee, socso_er, eis_ee, eis_er, pcb, zakat in parsed_rows:
        net = round(g - epf_ee - socso_ee - eis_ee - pcb - zakat, 2)
        db.add(PayrollPayslip(
            run_id=run.id, name=name_s,
            items_json=json.dumps([{"kind": "basic", "label": "Imported gross", "amount": g}]),
            gross=g, epf_employee=epf_ee, epf_employer=epf_er,
            socso_employee=socso_ee, socso_employer=socso_er,
            eis_employee=eis_ee, eis_employer=eis_er,
            pcb=pcb, zakat=zakat, net=net,
        ))
    db.commit()
    return _serialize_run(db, run, include_details=True)


@router.get("/api/payroll/runs/{run_id}")
def get_run(run_id: int, db: Session = Depends(get_db)):
    _seed_if_empty(db)
    run = db.get(PayrollRun, run_id)
    if not run:
        raise HTTPException(404, "Pay run not found.")
    return _serialize_run(db, run, include_details=True)


@router.put("/api/payroll/runs/{run_id}/payslips/{slip_id}")
def update_payslip(run_id: int, slip_id: int, payload: dict[str, Any], db: Session = Depends(get_db)):
    _seed_if_empty(db)
    run = db.get(PayrollRun, run_id)
    slip = db.get(PayrollPayslip, slip_id)
    if not run or not slip or slip.run_id != run_id:
        raise HTTPException(404, "Payslip not found.")
    if run.status != "draft":
        raise HTTPException(400, "Only draft pay runs can be edited.")
    items = payload.get("items", [])
    overrides = payload.get("overrides", {})
    pm = payload.get("payment_method", slip.payment_method)
    emp = db.get(PayrollEmployee, slip.employee_id) if slip.employee_id else None
    st = db.scalar(select(PayrollSettings).limit(1))

    deduction_kinds = {"unpaid_leave", "deduction", "zakat"}
    gross = round(sum(float(i.get("amount") or 0) for i in items if i.get("kind") not in deduction_kinds), 2)
    unpaid_ded = round(sum(float(i.get("amount") or 0) for i in items if i.get("kind") == "unpaid_leave"), 2)
    zakat_ded = round(sum(float(i.get("amount") or 0) for i in items if i.get("kind") == "zakat"), 2)
    other_ded = round(sum(float(i.get("amount") or 0) for i in items if i.get("kind") == "deduction"), 2)
    taxable_gross = max(0.0, round(gross - unpaid_ded, 2))

    ref_date = date(run.year, run.month, monthrange(run.year, run.month)[1])
    vals, table_vals, workings = _calc_statutory(emp, taxable_gross, zakat_ded, st.auto_socso_relief if st else True, overrides, ref_date)
    net = round(taxable_gross - vals["epf_employee"] - vals["socso_employee"] - vals["skbbk_employee"] - vals["eis_employee"] - vals["pcb"] - zakat_ded - other_ded, 2)

    slip.items_json = json.dumps(items)
    slip.overrides_json = json.dumps(overrides)
    slip.payment_method = pm
    slip.gross = taxable_gross
    slip.epf_employee = vals["epf_employee"]
    slip.epf_employer = vals["epf_employer"]
    slip.socso_employee = vals["socso_employee"]
    slip.skbbk_employee = vals["skbbk_employee"]
    slip.socso_employer = vals["socso_employer"]
    slip.eis_employee = vals["eis_employee"]
    slip.eis_employer = vals["eis_employer"]
    slip.pcb = vals["pcb"]
    slip.zakat = zakat_ded
    slip.other_deductions = other_ded
    slip.net = net
    slip.table_json = json.dumps(table_vals)
    slip.workings_json = json.dumps(workings)
    db.commit()
    return _serialize_run(db, run, include_details=True)


@router.get("/api/payroll/runs/{run_id}/payslips/{slip_id}/html")
def printable_payslip(run_id: int, slip_id: int, db: Session = Depends(get_db)):
    _seed_if_empty(db)
    run = db.get(PayrollRun, run_id)
    slip = db.get(PayrollPayslip, slip_id)
    if not run or not slip or slip.run_id != run_id:
        raise HTTPException(404, "Payslip not found.")
    items = json.loads(slip.items_json or "[]")
    ded_kinds = {"unpaid_leave", "deduction", "zakat"}
    rows_html = "".join(
        (
            f"<tr><td>{html.escape(str(i.get('label', '')))}</td>"
            f"<td style='text-align:right;color:#b3364c'>-RM {float(i.get('amount', 0)):,.2f}</td></tr>"
        )
        if i.get("kind") in ded_kinds
        else (
            f"<tr><td>{html.escape(str(i.get('label', '')))}</td>"
            f"<td style='text-align:right'>RM {float(i.get('amount', 0)):,.2f}</td></tr>"
        )
        for i in items
    )
    doc = f"""<!doctype html><html><head><meta charset="utf-8"><title>Payslip - {html.escape(slip.name)}</title>
    <style>body{{font-family:Avenir,Helvetica,Arial,sans-serif;color:#223358;max-width:720px;margin:32px auto;padding:24px;}}
    h1{{margin:0 0 4px;font-size:22px;}}table{{width:100%;border-collapse:collapse;margin:16px 0;}}
    td,th{{padding:8px 0;border-bottom:1px solid #e5e9f0;text-align:left;}}.tot{{font-weight:800;font-size:18px;}}</style></head>
    <body><h1>Kira Payslip · {MONTH_NAMES[run.month - 1]} {run.year}</h1>
    <p><strong>{html.escape(slip.name)}</strong> · Pay Date: {run.pay_date}</p>
    <table><thead><tr><th>Earnings &amp; Adjustments</th><th style="text-align:right">Amount</th></tr></thead><tbody>{rows_html}
    <tr><td><strong>Taxable Gross Pay</strong></td><td style="text-align:right"><strong>RM {slip.gross:,.2f}</strong></td></tr></tbody></table>
    <table><thead><tr><th>Statutory Deductions</th><th style="text-align:right">Employee</th><th style="text-align:right">Employer</th></tr></thead><tbody>
    <tr><td>EPF (KWSP)</td><td style="text-align:right">RM {slip.epf_employee:,.2f}</td><td style="text-align:right">RM {slip.epf_employer:,.2f}</td></tr>
    <tr><td>SOCSO (PERKESO)</td><td style="text-align:right">RM {slip.socso_employee:,.2f}</td><td style="text-align:right">RM {slip.socso_employer:,.2f}</td></tr>
    <tr><td>EIS (SIP)</td><td style="text-align:right">RM {slip.eis_employee:,.2f}</td><td style="text-align:right">RM {slip.eis_employer:,.2f}</td></tr>
    <tr><td>PCB (LHDN)</td><td style="text-align:right">RM {slip.pcb:,.2f}</td><td style="text-align:right">—</td></tr>
    </tbody></table>
    <p class="tot">Net Pay: RM {slip.net:,.2f}</p></body></html>"""
    return Response(doc, media_type="text/html")


def _append_run_activity(run: PayrollRun, action: str, actor: str, note: str = "") -> None:
    log = json.loads(run.activity or "[]")
    log.insert(0, {"action": action, "by": actor, "at": utcnow().isoformat(), "note": note})
    run.activity = json.dumps(log)


@router.post("/api/payroll/runs/{run_id}/submit")
def submit_run(run_id: int, request: Request, db: Session = Depends(get_db)):
    run = db.get(PayrollRun, run_id)
    if not run:
        raise HTTPException(404, "Pay run not found.")
    actor, _, _ = _viewer(request)
    st = db.scalar(select(PayrollSettings).limit(1))
    run.status = "pending_approval" if (st and st.require_approval) else "approved"
    _append_run_activity(run, "submitted", actor)
    db.commit()
    return _serialize_run(db, run, include_details=True)


@router.post("/api/payroll/runs/{run_id}/approve")
def approve_run(run_id: int, request: Request, db: Session = Depends(get_db)):
    run = db.get(PayrollRun, run_id)
    if not run:
        raise HTTPException(404, "Pay run not found.")
    actor, _, _ = _viewer(request)
    run.status = "approved"
    _append_run_activity(run, "approved", actor)
    db.commit()
    return _serialize_run(db, run, include_details=True)


@router.post("/api/payroll/runs/{run_id}/send-back")
def send_back_run(run_id: int, request: Request, payload: dict[str, Any] | None = Body(default=None), db: Session = Depends(get_db)):
    run = db.get(PayrollRun, run_id)
    if not run:
        raise HTTPException(404, "Pay run not found.")
    actor, _, _ = _viewer(request)
    run.status = "draft"
    _append_run_activity(run, "sent_back", actor, ((payload or {}).get("note") or "").strip())
    db.commit()
    return _serialize_run(db, run, include_details=True)


@router.delete("/api/payroll/runs/{run_id}")
def delete_run(run_id: int, db: Session = Depends(get_db)):
    run = db.get(PayrollRun, run_id)
    if not run:
        raise HTTPException(404, "Pay run not found.")
    if run.status != "draft":
        raise HTTPException(400, "Only draft pay runs can be deleted.")
    db.delete(run)
    db.commit()
    return {"ok": True}


@router.post("/api/payroll/runs/{run_id}/record-paid")
def record_salaries_paid(run_id: int, request: Request, payload: dict[str, Any] | None = Body(default=None), db: Session = Depends(get_db)):
    run = db.get(PayrollRun, run_id)
    if not run:
        raise HTTPException(404, "Pay run not found.")
    actor, _, _ = _viewer(request)
    slips = db.scalars(select(PayrollPayslip).where(PayrollPayslip.run_id == run_id)).all()
    raw_ids = (payload or {}).get("payslip_ids")
    ids = set(int(x) for x in raw_ids) if raw_ids else {s.id for s in slips if s.payment_status != "paid"}
    marked = 0
    for s in slips:
        if s.id in ids:
            s.payment_status = "paid"
            marked += 1
    if slips and all(s.payment_status == "paid" for s in slips):
        run.status = "paid"
    _append_run_activity(run, "salaries_paid", actor, f"Marked {marked} payslip(s) paid")
    db.commit()
    return _serialize_run(db, run, include_details=True)


@router.post("/api/payroll/runs/{run_id}/statutory/{body}/pay")
def mark_statutory_paid(run_id: int, body: str, payload: dict[str, Any], request: Request, db: Session = Depends(get_db)):
    if body not in ("epf", "perkeso", "pcb"):
        raise HTTPException(422, "Unknown statutory body.")
    actor, _, _ = _viewer(request)
    run_ids = payload.get("run_ids") or [run_id]
    info = {
        "date": payload.get("paid_date") or _today_str(),
        "account_id": payload.get("account_id"),
        "late_charge": float(payload.get("late_charge") or 0.0),
        "reference": payload.get("reference") or "",
        "memo": payload.get("memo") or "",
        "runs": run_ids,
    }
    for rid in run_ids:
        r = db.get(PayrollRun, int(rid))
        if not r:
            continue
        sp = json.loads(r.statutory_paid_json or "{}")
        sp[body] = info
        r.statutory_paid_json = json.dumps(sp)
        _append_run_activity(r, f"{body}_paid", actor, info["reference"])
    db.commit()
    run = db.get(PayrollRun, run_id)
    return _serialize_run(db, run, include_details=True)


@router.post("/api/payroll/runs/{run_id}/statutory/{body}/void")
def void_statutory_paid(run_id: int, body: str, request: Request, payload: dict[str, Any] | None = Body(default=None), db: Session = Depends(get_db)):
    run = db.get(PayrollRun, run_id)
    if not run:
        raise HTTPException(404, "Pay run not found.")
    actor, _, _ = _viewer(request)
    memo = (payload or {}).get("memo") or ""
    sp = json.loads(run.statutory_paid_json or "{}")
    old = sp.get(body) or {}
    rids = old.get("runs") or [run_id]
    for rid in rids:
        r = db.get(PayrollRun, int(rid))
        if not r:
            continue
        sp2 = json.loads(r.statutory_paid_json or "{}")
        sp2.pop(body, None)
        r.statutory_paid_json = json.dumps(sp2)
        _append_run_activity(r, f"{body}_voided", actor, memo)
    db.commit()
    return _serialize_run(db, run, include_details=True)


@router.get("/api/payroll/runs/{run_id}/export/{kind}")
def export_payroll_file(run_id: int, kind: str, db: Session = Depends(get_db)):
    run = db.get(PayrollRun, run_id)
    if not run:
        raise HTTPException(404, "Pay run not found.")
    slips = db.scalars(select(PayrollPayslip).where(PayrollPayslip.run_id == run_id)).all()
    emps_map = {e.id: e for e in db.scalars(select(PayrollEmployee)).all()}
    buf = io.StringIO()
    w = csv.writer(buf)
    tag = f"{run.year}-{run.month:02d}"
    if kind == "bank":
        w.writerow(["Employee", "Bank", "Account", "Method", "Net Pay (RM)"])
        for s in slips:
            e = emps_map.get(s.employee_id)
            w.writerow([s.name, BANK_MAP.get(e.bank_code, "") if e else "", f"••••{e.account_last4}" if (e and e.account_last4) else "", s.payment_method, f"{s.net:.2f}"])
        fname = f"kira-bank-transfer-{tag}.csv"
    elif kind == "epf":
        w.writerow(["KWSP No.", "IC / Passport", "Employee", "Gross (RM)", "Employee EPF", "Employer EPF"])
        for s in slips:
            e = emps_map.get(s.employee_id)
            w.writerow([e.epf_number if e else "", (e.ic_number or e.passport_number) if e else "", s.name, f"{s.gross:.2f}", f"{s.epf_employee:.2f}", f"{s.epf_employer:.2f}"])
        fname = f"kira-kwsp-borang-a-{tag}.csv"
    elif kind in ("perkeso", "socso"):
        w.writerow(["SOCSO No.", "IC / Passport", "Employee", "Gross (RM)", "SOCSO EE", "SOCSO ER", "EIS EE", "EIS ER"])
        for s in slips:
            e = emps_map.get(s.employee_id)
            w.writerow([(e.socso_number or e.ic_number) if e else "", (e.ic_number or e.passport_number) if e else "", s.name, f"{s.gross:.2f}", f"{s.socso_employee + s.skbbk_employee:.2f}", f"{s.socso_employer:.2f}", f"{s.eis_employee:.2f}", f"{s.eis_employer:.2f}"])
        fname = f"kira-perkeso-socso-{tag}.csv"
    elif kind == "eis":
        w.writerow(["SOCSO No.", "IC / Passport", "Employee", "Gross (RM)", "EIS EE", "EIS ER"])
        for s in slips:
            e = emps_map.get(s.employee_id)
            w.writerow([(e.socso_number or e.ic_number) if e else "", (e.ic_number or e.passport_number) if e else "", s.name, f"{s.gross:.2f}", f"{s.eis_employee:.2f}", f"{s.eis_employer:.2f}"])
        fname = f"kira-perkeso-eis-{tag}.csv"
    elif kind == "summary":
        w.writerow(["Employee", "Gross (RM)", "EPF EE", "EPF ER", "SOCSO EE", "SOCSO ER", "EIS EE", "EIS ER", "PCB", "Zakat", "Other Ded", "Net Pay (RM)"])
        for s in slips:
            w.writerow([s.name, f"{s.gross:.2f}", f"{s.epf_employee:.2f}", f"{s.epf_employer:.2f}", f"{s.socso_employee + s.skbbk_employee:.2f}", f"{s.socso_employer:.2f}", f"{s.eis_employee:.2f}", f"{s.eis_employer:.2f}", f"{s.pcb:.2f}", f"{s.zakat:.2f}", f"{s.other_deductions:.2f}", f"{s.net:.2f}"])
        fname = f"kira-payroll-register-{tag}.csv"
    else:
        w.writerow(["TIN", "IC / Passport", "Employee", "Gross (RM)", "PCB (RM)", "Zakat (RM)"])
        for s in slips:
            e = emps_map.get(s.employee_id)
            w.writerow([e.tax_number if e else "", (e.ic_number or e.passport_number) if e else "", s.name, f"{s.gross:.2f}", f"{s.pcb:.2f}", f"{s.zakat:.2f}"])
        fname = f"kira-lhdn-cp39-{tag}.csv"
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{fname}"'})


# ---------------------------------------------------------------- Leave helpers & endpoints
def _service_tier(join_date_str: str | None, year: int) -> int:
    if not join_date_str:
        return 0
    try:
        jd = date.fromisoformat(join_date_str[:10])
    except ValueError:
        return 0
    years = year - jd.year
    if years < 2:
        return 0
    if years < 5:
        return 1
    return 2


def _employee_leave_balances(db: Session, emp: PayrollEmployee, year: int) -> list[dict[str, Any]]:
    types = db.scalars(select(LeaveType).where(LeaveType.active.is_(True)).order_by(LeaveType.id)).all()
    reqs = db.scalars(select(LeaveRequest).where(LeaveRequest.employee_id == emp.id)).all()
    adjs = db.scalars(select(LeaveAdjustment).where(LeaveAdjustment.employee_id == emp.id, LeaveAdjustment.year == year)).all()
    tier = _service_tier(emp.join_date, year)

    out = []
    for lt in types:
        if lt.code == "maternity" and emp.gender != "female":
            continue
        if lt.code == "paternity" and emp.gender != "male":
            continue
        tiers = json.loads(lt.entitlement_json or "[0, 0, 0]")
        entitled = 0.0 if lt.unlimited else float(tiers[min(tier, len(tiers) - 1)])
        taken = round(sum(r.days for r in reqs if r.type_id == lt.id and r.status == "approved" and r.start_date.startswith(str(year))), 1)
        pending = round(sum(r.days for r in reqs if r.type_id == lt.id and r.status == "pending" and r.start_date.startswith(str(year))), 1)
        adjusted = round(sum(a.days for a in adjs if a.type_id == lt.id), 1)
        left = None if lt.unlimited else round(entitled + adjusted - taken, 1)
        out.append({
            "type_id": lt.id,
            "code": lt.code,
            "name": lt.name,
            "unlimited": lt.unlimited,
            "entitled": entitled,
            "carried": 0.0,
            "adjusted": adjusted,
            "taken": taken,
            "shared_taken": 0.0,
            "pending": pending,
            "left": left,
        })
    return out


def _count_leave_days(db: Session, start_s: str, end_s: str, half: str, unit: str, state_code: str) -> float:
    sd = date.fromisoformat(start_s[:10])
    ed = date.fromisoformat(end_s[:10])
    if ed < sd:
        return 0.0
    if sd == ed and half in ("am", "pm"):
        return 0.5
    if unit == "calendar":
        return float((ed - sd).days + 1)
    ls = db.scalar(select(LeaveSettings).limit(1))
    rest_days = set(json.loads(ls.rest_days_json if ls else "[5, 6]"))
    hols = {
        h.day for h in db.scalars(select(LeaveHoliday).where(LeaveHoliday.observed.is_(True))).all()
        if h.state in ("", state_code)
    }
    days = 0
    cur = sd
    while cur <= ed:
        if cur.weekday() not in rest_days and cur.isoformat() not in hols:
            days += 1
        cur += timedelta(days=1)
    return float(days)


@router.get("/api/leave")
def leave_overview(request: Request, year: int | None = None, db: Session = Depends(get_db)):
    _seed_if_empty(db)
    _, email, is_admin = _viewer(request)
    y = year or date.today().year
    ls = db.scalar(select(LeaveSettings).limit(1))
    st_code = ls.holiday_state if ls else "JHR"
    emps = db.scalars(select(PayrollEmployee).where(PayrollEmployee.active.is_(True)).order_by(PayrollEmployee.name)).all()
    me_emp = next((e for e in emps if email and e.email.lower() == email.lower()), emps[0] if emps else None)
    types = db.scalars(select(LeaveType).order_by(LeaveType.id)).all()
    type_map = {t.id: t for t in types}
    emp_map = {e.id: e for e in emps}
    reqs = db.scalars(select(LeaveRequest).order_by(LeaveRequest.start_date.desc(), LeaveRequest.id.desc())).all()
    reqs_year = [r for r in reqs if r.start_date.startswith(str(y))]

    hols = [h for h in db.scalars(select(LeaveHoliday).order_by(LeaveHoliday.day)).all() if h.day.startswith(str(y))]
    hol_by_state = {}
    if st_code:
        hol_by_state[st_code] = [
            {
                "id": h.id, "day": h.day, "name": h.name, "state": h.state,
                "compulsory": h.compulsory, "observed": h.observed,
                "expected": h.expected, "source": h.source, "replaces": None,
            }
            for h in hols if h.state in ("", st_code)
        ]

    return {
        "year": y,
        "today": _today_str(),
        "is_admin": is_admin,
        "see_all": is_admin,
        "me": {"employee_id": me_emp.id if me_emp else None},
        "calendar_available": True,
        "min_holidays": 11,
        "settings": {
            "rest_days": json.loads(ls.rest_days_json if ls else "[5, 6]"),
            "unpaid_leave_divisor": ls.unpaid_leave_divisor if ls else "26",
            "prorate_part_months": ls.prorate_part_months if ls else True,
            "holiday_state": st_code,
            "allow_self_approval": True,
        },
        "types": [
            {
                "id": t.id, "code": t.code, "name": t.name, "paid": t.paid,
                "builtin": t.builtin, "unit": t.unit,
                "entitlement": json.loads(t.entitlement_json or "[0,0,0]"),
                "unlimited": t.unlimited, "prorate": t.prorate,
                "carry_forward_max": t.carry_forward_max, "half_days": t.half_days,
                "active": t.active,
            }
            for t in types
        ],
        "employees": [
            {
                "id": e.id, "name": e.name, "gender": e.gender, "join_date": e.join_date,
                "location": "", "state": st_code,
                "balances": _employee_leave_balances(db, e, y),
            }
            for e in emps
        ],
        "requests": [
            {
                "id": r.id, "employee_id": r.employee_id,
                "employee": emp_map[r.employee_id].name if r.employee_id in emp_map else "Employee",
                "type_id": r.type_id,
                "type": type_map[r.type_id].name if r.type_id in type_map else "Leave",
                "paid": type_map[r.type_id].paid if r.type_id in type_map else True,
                "start_date": r.start_date, "end_date": r.end_date, "half": r.half,
                "days": r.days, "reason": r.reason, "status": r.status,
                "decided_by": r.decided_by, "decision_note": r.decision_note,
                "mc_filename": r.mc_filename or "",
            }
            for r in reqs_year
        ],
        "holiday_states": [{"code": st_code, "name": STATE_MAP.get(st_code, st_code), "employees": len(emps)}] if st_code else [],
        "holidays": hol_by_state,
    }


def _save_mc_attachment(filename: str, content_b64: str) -> tuple[str, str]:
    clean_name = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(filename).name).strip("._") or "mc_document.pdf"
    b64_payload = content_b64.split(",", 1)[1] if "," in content_b64 else content_b64
    try:
        raw = base64.b64decode(b64_payload, validate=True)
    except Exception:
        raise HTTPException(422, "Invalid MC attachment encoding.")
    if len(raw) == 0:
        raise HTTPException(422, "MC attachment file is empty.")
    if len(raw) > MC_MAX_BYTES:
        raise HTTPException(422, "MC attachment exceeds the 5 MB limit.")
    MC_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex[:12]}_{clean_name}"
    dest = MC_UPLOAD_DIR / stored_name
    dest.write_bytes(raw)
    return clean_name, str(dest)


@router.post("/api/leave/preview")
def preview_leave(payload: dict[str, Any], db: Session = Depends(get_db)):
    _seed_if_empty(db)
    emp = db.get(PayrollEmployee, int(payload.get("employee_id") or 0))
    lt = db.get(LeaveType, int(payload.get("type_id") or 0))
    sd = (payload.get("start_date") or "")[:10]
    ed = (payload.get("end_date") or "")[:10]
    half = (payload.get("half") or "") if sd == ed else ""
    if not emp or not lt or not sd or not ed:
        return {"days": 0, "problem": "Choose an employee, leave type, and dates.", "balance": {"left": None, "pending": 0}}
    try:
        date.fromisoformat(sd)
        date.fromisoformat(ed)
    except ValueError:
        return {"days": 0, "problem": "Invalid date format (expected YYYY-MM-DD).", "balance": {"left": None, "pending": 0}}
    if sd < date.today().isoformat():
        return {"days": 0, "problem": "Past-Date Validation Error: start date cannot be earlier than today.", "balance": {"left": None, "pending": 0}}
    if ed < sd:
        return {"days": 0, "problem": "Last day cannot be before first day.", "balance": {"left": None, "pending": 0}}
    ls = db.scalar(select(LeaveSettings).limit(1))
    st_code = ls.holiday_state if ls else "JHR"
    days = _count_leave_days(db, sd, ed, half, lt.unit, st_code)
    bals = _employee_leave_balances(db, emp, int(sd[:4]))
    bal = next((b for b in bals if b["type_id"] == lt.id), {"left": None, "pending": 0})
    problem = ""
    if days <= 0:
        problem = "Selected dates only fall on rest days or public holidays."
    elif bal["left"] is not None and (bal["left"] - bal["pending"] - days) < 0:
        problem = f"Not enough {lt.name} left ({bal['left'] - bal['pending']} available)."
    return {"days": days, "problem": problem, "balance": {"left": bal["left"], "pending": bal["pending"]}}


@router.post("/api/leave/requests")
def create_leave_request(payload: dict[str, Any], request: Request, db: Session = Depends(get_db)):
    _seed_if_empty(db)
    actor, email, is_admin = _viewer(request)
    emp = db.get(PayrollEmployee, int(payload.get("employee_id") or 0))
    lt = db.get(LeaveType, int(payload.get("type_id") or 0))
    if not emp or not lt:
        raise HTTPException(422, "Valid employee and leave type are required.")
    sd = (payload.get("start_date") or "")[:10]
    ed = (payload.get("end_date") or "")[:10]
    half = (payload.get("half") or "") if sd == ed else ""
    prev = preview_leave({**payload, "half": half}, db)
    if prev["problem"]:
        raise HTTPException(422, prev["problem"])
    mc_filename = ""
    mc_path = ""
    raw_mc_name = (payload.get("mc_filename") or "").strip()
    raw_mc_b64 = (payload.get("mc_content_base64") or "").strip()
    if raw_mc_name and raw_mc_b64:
        mc_filename, mc_path = _save_mc_attachment(raw_mc_name, raw_mc_b64)
    elif lt.code in ("sick", "hospitalisation"):
        raise HTTPException(422, "Medical Certificate (MC) attachment is required for sick or hospitalisation leave.")
    is_self = bool(email and emp.email.lower() == email.lower())
    status = "approved" if (is_admin and not is_self) else "pending"
    req = LeaveRequest(
        employee_id=emp.id, type_id=lt.id, start_date=sd, end_date=ed, half=half,
        days=prev["days"], reason=(payload.get("reason") or "").strip(),
        status=status, decided_by=actor if status == "approved" else "",
        mc_filename=mc_filename, mc_path=mc_path,
    )
    db.add(req)
    db.commit()
    return {
        "id": req.id, "status": req.status, "days": req.days,
        "type": lt.name, "employee": emp.name, "mc_filename": req.mc_filename,
    }


@router.get("/api/leave/requests/{req_id}/mc")
def download_leave_mc(req_id: int, db: Session = Depends(get_db)):
    req = db.get(LeaveRequest, req_id)
    if not req or not req.mc_path:
        raise HTTPException(404, "MC attachment not found.")
    resolved = Path(req.mc_path).resolve()
    try:
        resolved.relative_to(MC_UPLOAD_DIR.resolve())
    except ValueError:
        raise HTTPException(404, "MC attachment not found.")
    if not resolved.is_file():
        raise HTTPException(404, "MC attachment not found.")
    return FileResponse(str(resolved), filename=req.mc_filename or resolved.name)


@router.post("/api/leave/requests/{req_id}/{action}")
def decide_leave_request(req_id: int, action: str, request: Request, payload: dict[str, Any] | None = Body(default=None), db: Session = Depends(get_db)):
    req = db.get(LeaveRequest, req_id)
    if not req:
        raise HTTPException(404, "Leave request not found.")
    actor, _, _ = _viewer(request)
    if action == "approve":
        req.status = "approved"
    elif action == "reject":
        req.status = "rejected"
    elif action == "cancel":
        req.status = "cancelled"
    else:
        raise HTTPException(400, "Unknown action.")
    req.decided_by = actor
    req.decision_note = ((payload or {}).get("note") or "").strip()
    db.commit()
    return {"ok": True, "status": req.status}


@router.get("/api/leave/employees/{emp_id}/adjustments")
def list_leave_adjustments(emp_id: int, year: int | None = None, db: Session = Depends(get_db)):
    y = year or date.today().year
    adjs = db.scalars(select(LeaveAdjustment).where(LeaveAdjustment.employee_id == emp_id, LeaveAdjustment.year == y).order_by(LeaveAdjustment.id.desc())).all()
    tmap = {t.id: t.name for t in db.scalars(select(LeaveType)).all()}
    return [{"id": a.id, "type": tmap.get(a.type_id, "Leave"), "days": a.days, "note": a.note, "by": a.by} for a in adjs]


@router.post("/api/leave/adjustments")
def create_leave_adjustment(payload: dict[str, Any], request: Request, db: Session = Depends(get_db)):
    actor, _, _ = _viewer(request)
    try:
        emp_id = int(payload["employee_id"])
        type_id = int(payload["type_id"])
        days_val = float(payload["days"])
    except (KeyError, TypeError, ValueError):
        raise HTTPException(422, "employee_id, type_id, and numeric days are required.")
    adj = LeaveAdjustment(
        employee_id=emp_id,
        type_id=type_id,
        year=int(payload.get("year") or date.today().year),
        days=days_val,
        note=(payload.get("note") or "").strip(),
        by=actor,
    )
    db.add(adj)
    db.commit()
    return {"ok": True, "id": adj.id}


@router.post("/api/leave/types")
def create_leave_type(payload: dict[str, Any], db: Session = Depends(get_db)):
    name_s = (payload.get("name") or "").strip()
    if not name_s:
        raise HTTPException(422, "Leave type name is required.")
    lt = LeaveType(
        code="custom",
        name=name_s,
        paid=bool(payload.get("paid", True)),
        builtin=False,
        unit=payload.get("unit") or "working",
        entitlement_json=json.dumps(payload.get("entitlement") or [0, 0, 0]),
        unlimited=bool(payload.get("unlimited", False)),
        prorate=bool(payload.get("prorate", False)),
        carry_forward_max=float(payload.get("carry_forward_max") or 0),
        half_days=bool(payload.get("half_days", True)),
        active=bool(payload.get("active", True)),
    )
    db.add(lt)
    db.commit()
    return {"ok": True, "id": lt.id}


@router.put("/api/leave/types/{type_id}")
def update_leave_type(type_id: int, payload: dict[str, Any], db: Session = Depends(get_db)):
    lt = db.get(LeaveType, type_id)
    if not lt:
        raise HTTPException(404, "Leave type not found.")
    for k in ("name", "paid", "unit", "unlimited", "prorate", "carry_forward_max", "half_days", "active"):
        if k in payload:
            setattr(lt, k, payload[k])
    if "entitlement" in payload:
        lt.entitlement_json = json.dumps(payload["entitlement"])
    db.commit()
    return {"ok": True}


@router.post("/api/leave/holidays")
def add_holiday(payload: dict[str, Any], db: Session = Depends(get_db)):
    day_s = (payload.get("day") or "")[:10]
    name_s = (payload.get("name") or "").strip()
    if not day_s or not name_s:
        raise HTTPException(422, "Holiday date and name are required.")
    try:
        date.fromisoformat(day_s)
    except ValueError:
        raise HTTPException(422, "Invalid holiday date (expected YYYY-MM-DD).")
    h = LeaveHoliday(
        day=day_s,
        name=name_s,
        state=payload.get("state") or "",
        compulsory=False,
        observed=True,
        source="manual",
    )
    db.add(h)
    db.commit()
    return {"ok": True, "id": h.id}


@router.put("/api/leave/holidays/{hol_id}")
def update_holiday(hol_id: int, payload: dict[str, Any], db: Session = Depends(get_db)):
    h = db.get(LeaveHoliday, hol_id)
    if not h:
        raise HTTPException(404, "Holiday not found.")
    if "observed" in payload:
        h.observed = bool(payload["observed"])
    if "day" in payload and payload["day"]:
        h.day = str(payload["day"])[:10]
        h.expected = False
    db.commit()
    return {"ok": True}


@router.delete("/api/leave/holidays/{hol_id}")
def delete_holiday(hol_id: int, db: Session = Depends(get_db)):
    h = db.get(LeaveHoliday, hol_id)
    if not h:
        raise HTTPException(404, "Holiday not found.")
    db.delete(h)
    db.commit()
    return {"ok": True}


@router.put("/api/leave/settings")
def update_leave_settings(payload: dict[str, Any], db: Session = Depends(get_db)):
    _seed_if_empty(db)
    ls = db.scalar(select(LeaveSettings).limit(1))
    if not ls:
        ls = LeaveSettings()
        db.add(ls)
    if "rest_days" in payload:
        ls.rest_days_json = json.dumps(payload["rest_days"])
    if "unpaid_leave_divisor" in payload:
        ls.unpaid_leave_divisor = str(payload["unpaid_leave_divisor"])
    if "prorate_part_months" in payload:
        ls.prorate_part_months = bool(payload["prorate_part_months"])
    if "holiday_state" in payload:
        ls.holiday_state = str(payload["holiday_state"])
    db.commit()
    return {
        "ok": True,
        "rest_days": json.loads(ls.rest_days_json),
        "unpaid_leave_divisor": ls.unpaid_leave_divisor,
        "prorate_part_months": ls.prorate_part_months,
        "holiday_state": ls.holiday_state,
    }
