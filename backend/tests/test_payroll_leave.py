"""End-to-end API tests for the Malaysian Payroll, Employees & Leave module."""
from __future__ import annotations

import base64
from datetime import date, timedelta

from fastapi.testclient import TestClient


def test_payroll_overview_and_employee_crud(client: TestClient):
    r = client.get("/api/payroll")
    assert r.status_code == 200, r.text
    ov = r.json()
    assert "runs" in ov and "settings" in ov and "banks" in ov
    assert ov["employees"] >= 1

    # List employees
    r_list = client.get("/api/payroll/employees")
    assert r_list.status_code == 200
    emps = r_list.json()
    assert len(emps) >= 1

    # Create employee with frontend-exact payload
    r_add = client.post(
        "/api/payroll/employees",
        json={
            "name": "Farah Nadia",
            "email": "farah@kira.local",
            "position": "QA Engineer",
            "gender": "female",
            "nationality": "citizen",
            "ic_number": "960514-01-5218",
            "birth_date": "1996-05-14",
            "join_date": "2026-01-15",
            "active": True,
            "basic_salary": 4800,
            "fixed_allowance": 300,
            "payment_method": "bank",
            "bank_code": "MBB",
            "account_number": "164012349988",
            "epf_number": "22334455",
            "epf_employee_rate": "11",
            "socso_number": "960514015218",
            "socso_category": "1",
            "eis_covered": "auto",
            "tax_number": "SG 1234567800",
            "tax_category": 1,
            "children": 0,
            "zakat": 50,
            "tax_resident": True,
        },
    )
    assert r_add.status_code == 200, r_add.text
    emp = r_add.json()
    assert emp["name"] == "Farah Nadia"
    assert emp["account_last4"] == "9988"
    assert emp["epf_employee_rate"] == "11"
    assert emp["tax_category"] == 1

    # Update employee (also verify legacy string tax_category coercion works)
    r_upd = client.put(
        f"/api/payroll/employees/{emp['id']}",
        json={"position": "Senior QA Engineer", "basic_salary": 5500, "tax_category": "married_working"},
    )
    assert r_upd.status_code == 200, r_upd.text
    assert r_upd.json()["position"] == "Senior QA Engineer"
    assert r_upd.json()["tax_category"] == 3

    # Employee details + YTD EA summary
    r_det = client.get(f"/api/payroll/employees/{emp['id']}/details?year=2026")
    assert r_det.status_code == 200, r_det.text
    det = r_det.json()
    assert det["employee"]["id"] == emp["id"]
    assert "totals" in det and "leave" in det


def test_payroll_run_full_lifecycle_exports_and_statutory(client: TestClient):
    # Create automated draft run for a fresh month (2026-09)
    r_create = client.post("/api/payroll/runs", json={"year": 2026, "month": 9})
    assert r_create.status_code == 200, r_create.text
    run = r_create.json()
    rid = run["id"]
    assert run["status"] == "draft"
    assert len(run["payslips"]) >= 1

    # Edit first payslip (add bonus + override PCB)
    slip = run["payslips"][0]
    items = list(slip["items"]) + [{"label": "Performance Bonus", "kind": "bonus", "amount": 500}]
    r_slip = client.put(
        f"/api/payroll/runs/{rid}/payslips/{slip['id']}",
        json={"items": items, "overrides": {"pcb": 120.0, "reason": "CP38 test"}, "payment_method": "bank"},
    )
    assert r_slip.status_code == 200, r_slip.text
    updated_slip = next(s for s in r_slip.json()["payslips"] if s["id"] == slip["id"])
    assert updated_slip["gross"] > slip["gross"]
    assert updated_slip["pcb"] == 120.0

    # Printable HTML payslip
    r_html = client.get(f"/api/payroll/runs/{rid}/payslips/{slip['id']}/html")
    assert r_html.status_code == 200
    assert "text/html" in r_html.headers["content-type"]
    assert slip["name"] in r_html.text

    # Submit -> Send Back -> Submit -> Approve
    assert client.post(f"/api/payroll/runs/{rid}/submit").json()["status"] == "pending_approval"
    assert (
        client.post(f"/api/payroll/runs/{rid}/send-back", json={"note": "Check bonus"}).json()["status"]
        == "draft"
    )
    assert client.post(f"/api/payroll/runs/{rid}/submit").json()["status"] == "pending_approval"
    assert client.post(f"/api/payroll/runs/{rid}/approve").json()["status"] == "approved"

    # Record salaries paid (with explicit payslip_ids + empty fallback check)
    r_paid = client.post(
        f"/api/payroll/runs/{rid}/record-paid",
        json={"paid_date": "2026-09-28", "payslip_ids": [s["id"] for s in run["payslips"]]},
    )
    assert r_paid.status_code == 200, r_paid.text
    assert r_paid.json()["status"] == "paid"

    # Mark statutory paid & void (including empty body on void)
    r_stat_pay = client.post(
        f"/api/payroll/runs/{rid}/statutory/epf/pay",
        json={"paid_date": "2026-10-10", "reference": "KWSP-TEST-001"},
    )
    assert r_stat_pay.status_code == 200, r_stat_pay.text
    assert r_stat_pay.json()["statutory"]["epf"]["state"] == "paid"

    r_stat_void = client.post(f"/api/payroll/runs/{rid}/statutory/epf/void")
    assert r_stat_void.status_code == 200, r_stat_void.text
    assert r_stat_void.json()["statutory"]["epf"]["state"] != "paid"

    # All 6 CSV export endpoints
    for kind in ("bank", "epf", "socso", "eis", "pcb", "summary"):
        r_exp = client.get(f"/api/payroll/runs/{rid}/export/{kind}")
        assert r_exp.status_code == 200, f"Export {kind} failed: {r_exp.text}"
        lines = [ln for ln in r_exp.text.splitlines() if ln.strip()]
        assert len(lines) >= 2, f"Export {kind} returned empty rows"


def test_payroll_manual_import_delete_and_settings(client: TestClient):
    # Template download
    r_tpl = client.get("/api/payroll/import-template")
    assert r_tpl.status_code == 200
    assert "gross" in r_tpl.text.lower()

    # CSV import via JSON payload
    csv_text = "name,gross,epf_employee,epf_employer,socso_employee,socso_employer,eis_employee,eis_employer,pcb,zakat\nAli Test,4000,440,520,19.75,69.05,7.9,7.9,35,0\n"
    r_imp = client.post("/api/payroll/runs/import", json={"year": 2026, "month": 7, "csv": csv_text})
    assert r_imp.status_code == 200, r_imp.text
    imp_run = r_imp.json()
    assert imp_run["kind"] == "imported"
    assert imp_run["headcount"] == 1

    # Delete draft run
    r_del = client.delete(f"/api/payroll/runs/{imp_run['id']}")
    assert r_del.status_code == 200

    # Manual run
    r_man = client.post(
        "/api/payroll/runs/manual",
        json={"year": 2026, "month": 6, "headcount": 3, "gross": 12000, "epf_employee": 1320, "epf_employer": 1560},
    )
    assert r_man.status_code == 200, r_man.text
    assert r_man.json()["kind"] == "manual"

    # Settings update
    r_set = client.put(
        "/api/payroll/settings",
        json={"changes": {"mode": "automated", "pay_day": 25, "lhdn_employer_no_hq": "E 9999999-00"}},
    )
    assert r_set.status_code == 200, r_set.text
    assert r_set.json()["pay_day"] == 25
    assert r_set.json()["lhdn_employer_no_hq"] == "E 9999999-00"


def _next_working_pair(holidays: set[str]) -> tuple[str, str, str]:
    """Return two consecutive future working days plus a third future working day."""
    d = date.today() + timedelta(days=1)
    while True:
        d2 = d + timedelta(days=1)
        if (
            d.weekday() < 5
            and d2.weekday() < 5
            and d.isoformat() not in holidays
            and d2.isoformat() not in holidays
        ):
            d3 = d2 + timedelta(days=1)
            while d3.weekday() >= 5 or d3.isoformat() in holidays:
                d3 += timedelta(days=1)
            return d.isoformat(), d2.isoformat(), d3.isoformat()
        d += timedelta(days=1)


def test_leave_full_lifecycle(client: TestClient):
    cur_year = date.today().year
    r_lv = client.get(f"/api/leave?year={cur_year}")
    assert r_lv.status_code == 200, r_lv.text
    lv = r_lv.json()
    emp_id = lv["employees"][0]["id"]
    annual_type = next(t for t in lv["types"] if t["code"] == "annual")
    sick_type = next(t for t in lv["types"] if t["code"] == "sick")
    raw_holidays = lv.get("holidays") or {}
    holidays: set[str] = set()
    if isinstance(raw_holidays, dict):
        for items in raw_holidays.values():
            if isinstance(items, list):
                for h in items:
                    if isinstance(h, dict) and (h.get("day") or h.get("date")):
                        holidays.add(str(h.get("day") or h.get("date")))
    elif isinstance(raw_holidays, list):
        for h in raw_holidays:
            if isinstance(h, dict) and (h.get("day") or h.get("date")):
                holidays.add(str(h.get("day") or h.get("date")))
    d1, d2, d3 = _next_working_pair(holidays)

    # Past-Date Validation Error (preview + 422 on submit)
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    r_past_prev = client.post(
        "/api/leave/preview",
        json={
            "employee_id": emp_id,
            "type_id": annual_type["id"],
            "start_date": yesterday,
            "end_date": yesterday,
            "half": "",
        },
    )
    assert r_past_prev.status_code == 200, r_past_prev.text
    assert "past" in (r_past_prev.json().get("problem") or "").lower()
    r_past_req = client.post(
        "/api/leave/requests",
        json={
            "employee_id": emp_id,
            "type_id": annual_type["id"],
            "start_date": yesterday,
            "end_date": yesterday,
            "half": "",
            "reason": "Backdated",
        },
    )
    assert r_past_req.status_code == 422, r_past_req.text

    # Preview future working pair
    r_prev = client.post(
        "/api/leave/preview",
        json={
            "employee_id": emp_id,
            "type_id": annual_type["id"],
            "start_date": d1,
            "end_date": d2,
            "half": "",
        },
    )
    assert r_prev.status_code == 200, r_prev.text
    prev = r_prev.json()
    assert prev["days"] == 2.0
    assert prev.get("problem") in (None, "")

    # Submit request -> Approve -> Cancel
    r_req = client.post(
        "/api/leave/requests",
        json={
            "employee_id": emp_id,
            "type_id": annual_type["id"],
            "start_date": d1,
            "end_date": d2,
            "half": "",
            "reason": "Family trip",
        },
    )
    assert r_req.status_code == 200, r_req.text
    req_id = r_req.json()["id"]

    assert client.post(f"/api/leave/requests/{req_id}/approve", json={}).status_code == 200
    assert client.post(f"/api/leave/requests/{req_id}/cancel", json={}).status_code == 200

    # Sick Leave MC required (422 without MC, 200 + download with MC)
    r_mc_missing = client.post(
        "/api/leave/requests",
        json={
            "employee_id": emp_id,
            "type_id": sick_type["id"],
            "start_date": d3,
            "end_date": d3,
            "half": "",
            "reason": "Fever",
        },
    )
    assert r_mc_missing.status_code == 422, r_mc_missing.text

    mc_bytes = b"%PDF-1.4 mock-mc-certificate"
    r_mc_ok = client.post(
        "/api/leave/requests",
        json={
            "employee_id": emp_id,
            "type_id": sick_type["id"],
            "start_date": d3,
            "end_date": d3,
            "half": "",
            "reason": "Fever with MC",
            "mc_filename": "clinic_mc.pdf",
            "mc_content_base64": base64.b64encode(mc_bytes).decode("ascii"),
        },
    )
    assert r_mc_ok.status_code == 200, r_mc_ok.text
    mc_req_id = r_mc_ok.json()["id"]
    r_mc_dl = client.get(f"/api/leave/requests/{mc_req_id}/mc")
    assert r_mc_dl.status_code == 200, r_mc_dl.text
    assert r_mc_dl.content == mc_bytes
    assert client.post(f"/api/leave/requests/{mc_req_id}/cancel", json={}).status_code == 200

    # Balance adjustment + history
    r_adj = client.post(
        "/api/leave/adjustments",
        json={"employee_id": emp_id, "type_id": annual_type["id"], "year": 2026, "days": 2.0, "note": "Carry forward"},
    )
    assert r_adj.status_code == 200, r_adj.text
    r_hist = client.get(f"/api/leave/employees/{emp_id}/adjustments?year=2026")
    assert r_hist.status_code == 200
    assert any(h["note"] == "Carry forward" and h["days"] == 2.0 for h in r_hist.json())

    # Add & edit leave type
    r_lt = client.post(
        "/api/leave/types",
        json={
            "name": "Compassionate Leave",
            "paid": True,
            "unit": "working",
            "unlimited": False,
            "entitlement": [3, 3, 5],
            "carry_forward_max": 0,
            "prorate": False,
            "half_days": False,
            "active": True,
        },
    )
    assert r_lt.status_code == 200, r_lt.text
    lt_id = r_lt.json()["id"]
    assert client.put(f"/api/leave/types/{lt_id}", json={"name": "Compassionate Leave (MY)", "active": True}).status_code == 200

    # Add, toggle, delete holiday
    r_hol = client.post(
        "/api/leave/holidays",
        json={"day": "2026-12-28", "name": "Company Founder Day", "state": "JHR", "observed": True},
    )
    assert r_hol.status_code == 200, r_hol.text
    hol_id = r_hol.json()["id"]
    assert client.put(f"/api/leave/holidays/{hol_id}", json={"observed": False}).status_code == 200
    assert client.delete(f"/api/leave/holidays/{hol_id}").status_code == 200

    # Leave settings update
    r_lset = client.put(
        "/api/leave/settings",
        json={"holiday_state": "SGR", "unpaid_leave_divisor": "26", "prorate_part_months": True},
    )
    assert r_lset.status_code == 200, r_lset.text
    assert r_lset.json()["holiday_state"] == "SGR"
