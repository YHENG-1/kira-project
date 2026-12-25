"""Kira' Custom Reports and Scheduled reports: report packages, publishing a draft / the final report to the
client, and the schedule that makes and publishes them."""
from datetime import date

from sqlalchemy import select

from backend.app import platform
from backend.app.report_scheduler import last_completed, run_schedules

from .test_firm_affiliation import _browser, _gmail, _invite_token, firm  # noqa: F401  (fixtures)


def _client_owner(c, firm_slug, client, email="kira-test-report-owner@example.test"):
    c.post(f"/api/org/{firm_slug}/clients/{client}/invite", json={"given_name": "Kira", "family_name": "Owner", "email": email, "role": "client"})
    token, _ = _invite_token(email)
    owner = _browser()
    assert owner.post("/api/auth/invite/accept", json={"token": token, "first_name": "Kira", "last_name": "Owner"}).status_code == 200
    return owner


def _outbox(to: str) -> list[str]:
    with platform.PlatformSessionLocal() as pdb:
        return [r.subject for r in pdb.scalars(select(platform.OutboxEmail).where(platform.OutboxEmail.to == to)).all()]


def test_run_view_and_publish_a_report_like_kira(firm):
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    owner = _client_owner(c, firm_slug, client)
    r = c.post("/api/reports", json={"interval": "month", "year": 2026, "index": 10}, headers=h)
    assert r.status_code == 200, r.text
    p = r.json()
    assert (p["title"], p["period_name"], p["status"], p["prepared_by"]) == ("Month End Report", "October 2026", "draft", "Kira Test Firm")
    assert set(p["snapshot"]) == {"profit_and_loss", "balance_sheet", "cash_flow"}
    assert [e["kind"] for e in p["activity"]] == ["created"]
    listed = c.get("/api/reports?interval=month&year=2026&index=10", headers=h).json()
    assert [x["id"] for x in listed["packages"]] == [p["id"]] and listed["affiliated"] is True
    # The client's own team doesn't see a draft until it's shared.
    assert owner.get("/api/reports?interval=month&year=2026&index=10", headers=h).json()["packages"] == []
    assert owner.get(f"/api/reports/{p['id']}", headers=h).status_code == 404
    who = c.get(f"/api/reports/{p['id']}/recipients", headers=h).json()
    assert [x["email"] for x in who["recipients"]] == ["kira-test-report-owner@example.test"]
    shared = c.post(f"/api/reports/{p['id']}/publish", json={"as_draft": True}, headers=h).json()
    assert (shared["status"], shared["published_as_draft"], shared["emailed"]) == ("published", True, 1)
    assert "Kira Test Firm shared a draft report for Kira Test Client" in _outbox("kira-test-report-owner@example.test")
    assert [x["id"] for x in owner.get("/api/reports?interval=month&year=2026&index=10", headers=h).json()["packages"]] == [p["id"]]
    # Only the firm shares drafts; the final goes once.
    assert owner.post(f"/api/reports/{p['id']}/publish", json={"as_draft": True}, headers=h).status_code == 403
    final = c.post(f"/api/reports/{p['id']}/publish", json={"as_draft": False}, headers=h).json()
    assert (final["status"], final["published_as_draft"]) == ("published", False)
    assert [e["kind"] for e in final["activity"]] == ["created", "published_draft", "published_final"]
    assert c.post(f"/api/reports/{p['id']}/publish", json={"as_draft": False}, headers=h).status_code == 409
    assert c.post(f"/api/reports/{p['id']}/refresh", headers=h).status_code == 409
    copy = c.post(f"/api/reports/{p['id']}/duplicate", headers=h).json()
    assert copy["status"] == "draft" and copy["id"] != p["id"]
    assert c.delete(f"/api/reports/{copy['id']}", headers=h).status_code == 200
    owner.__exit__(None, None, None)


def test_last_completed_periods():
    assert last_completed("month", date(2026, 12, 3)) == (date(2026, 11, 1), date(2026, 11, 30), date(2026, 12, 1))
    assert last_completed("month", date(2027, 1, 1)) == (date(2026, 12, 1), date(2026, 12, 31), date(2027, 1, 1))
    assert last_completed("quarter", date(2026, 11, 20)) == (date(2026, 7, 1), date(2026, 9, 30), date(2026, 10, 1))
    assert last_completed("quarter", date(2027, 2, 1)) == (date(2026, 10, 1), date(2026, 12, 31), date(2027, 1, 1))


def test_the_schedule_makes_and_publishes_the_monthly_report(firm):
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    _client_owner(c, firm_slug, client, "kira-test-sched-client@example.test")
    c.put(f"/api/org/{firm_slug}/accounting/schedules/month",
          json={"auto_create_draft": True, "auto_publish_draft": True, "auto_publish_draft_day": 8, "auto_publish_final": True, "auto_publish_final_day": 15})
    key = f"{client}:month"
    assert key not in run_schedules(date(2026, 11, 30))  # November isn't over: October's draft first
    assert run_schedules(date(2026, 12, 1)).get(key) == ["created"]
    assert key not in run_schedules(date(2026, 12, 2))  # once per period
    pkgs = c.get("/api/reports?interval=month&year=2026&index=11", headers=h).json()["packages"]
    assert [(x["title"], x["status"], x["creation_method"], x["author"]) for x in pkgs] == [("Month End Report", "draft", "auto", "Kira")]
    assert run_schedules(date(2026, 12, 8)).get(key) == ["published_draft"]
    assert run_schedules(date(2026, 12, 15)).get(key) == ["published_final"]
    assert key not in run_schedules(date(2026, 12, 20))
    subjects = _outbox("kira-test-sched-client@example.test")
    assert "Kira Test Firm shared a draft report for Kira Test Client" in subjects
    assert "Kira Test Firm published Month End Report for Kira Test Client" in subjects
    # A client's own schedule wins over the firm's: switched off for this client, nothing more is made.
    c.put("/api/report-schedules/month", json={"auto_create_draft": False}, headers=h)
    assert key not in run_schedules(date(2027, 1, 1))


def test_report_builder_layout_and_statement_options(firm):
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    p = c.post("/api/reports", json={"interval": "quarter", "year": 2026, "index": 3}, headers=h).json()
    lay = p["layout"]
    assert lay["cover"] == {"title": "", "prepared_by": "firm", "custom_footer": "Internal purposes only. No assurance provided on these financial reports",
                            "show_account_numbers": "auto", "cover": "scenic"}
    assert [s["title"] for s in lay["sections"]] == ["Executive Summary", "Profit & Loss", "Balance Sheet", "Cash Flow"]
    assert [[w["type"] for w in r["widgets"]] for r in lay["sections"][0]["rows"]] == [["Text"], ["RevenueAnalysis"], ["ExpensesAnalysis"], ["TotalCash", "NetBurn", "RunwayChart"]]
    pnl = lay["sections"][1]["rows"][0]["widgets"][0]
    assert pnl["type"] == "StatementProfitAndLoss" and pnl["options"]["number_format"] == "rounded"
    # Autosave: a new cover, a text, a KPI, an unknown component dropped, a page deleted.
    lay["cover"].update(title="Kira Test Q3", cover="pink", show_account_numbers="off")
    lay["sections"][0]["rows"][0]["widgets"][0]["text"] = "Kira Test summary"
    lay["sections"][0]["rows"].append({"id": "r9", "widgets": [{"id": "k1", "type": "KPI", "title": "Kira Test KPI", "value": "42"}, {"id": "x", "type": "Nope"}]})
    del lay["sections"][3]
    saved = c.put(f"/api/reports/{p['id']}/layout", json={"layout": lay}, headers=h).json()
    assert saved["layout"]["cover"]["title"] == "Kira Test Q3" and saved["layout"]["cover"]["cover"] == "pink"
    assert [w["type"] for w in saved["layout"]["sections"][0]["rows"][-1]["widgets"]] == ["KPI"]
    assert len(saved["layout"]["sections"]) == 3 and saved["activity"][-1]["kind"] == "updated"
    again = c.put(f"/api/reports/{p['id']}/layout", json={"layout": saved["layout"]}, headers=h).json()
    assert [e["kind"] for e in again["activity"]] == ["created", "updated"]  # one "Last updated" per session
    # A quarter's P&L, broken down by month with the total, month over month, year over year, YTD and % of income.
    opts = {"monthly_breakdown": True, "show_total": True, "mom": True, "yoy": True, "ytd": True, "pct_income": True, "trendline": True}
    v = c.post(f"/api/reports/{p['id']}/statement", json={"kind": "profit_and_loss", "options": opts}, headers=h).json()
    assert [col["label"] for col in v["columns"]] == ["Jul 2026", "Aug 2026", "Sep 2026", "Total", "Prior Period", "Change", "Prior Year", "YoY", "Year to Date", "% of Income"]
    assert all(len(b["values"]) == 10 for b in v["blocks"]) and len(v["blocks"][0].get("trend") or []) == 12
    bs = c.post(f"/api/reports/{p['id']}/statement", json={"kind": "balance_sheet", "options": {"pct_total": True, "ytd": True}}, headers=h).json()
    assert [col["label"] for col in bs["columns"]] == ["Sep 30, 2026", "% of Total"]  # no YTD on a balance sheet
    # Publishing keeps the statement pages' figures.
    c.post(f"/api/reports/{p['id']}/publish", json={"as_draft": False}, headers=h)
    final = c.get(f"/api/reports/{p['id']}", headers=h).json()
    w = final["layout"]["sections"][1]["rows"][0]["widgets"][0]
    assert w["frozen"]["columns"][0]["label"] == "Jul – Sep 2026"
    assert c.put(f"/api/reports/{p['id']}/layout", json={"layout": final["layout"]}, headers=h).status_code == 409
    got = c.post(f"/api/reports/{p['id']}/statement", json={"widget_id": w["id"], "kind": "profit_and_loss"}, headers=h).json()
    assert got == w["frozen"]


def test_report_components_periods_drill_down_and_pdf(firm, monkeypatch):
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    gql = lambda q, **v: c.post("/api/graphql", json={"query": q, "variables": v}, headers=h).json()["data"]
    mk = lambda kind, name: int(gql("mutation($i: DimensionInput!){ create_dimension(input:$i){ id } }", i={"kind": kind, "name": name})["create_dimension"]["id"])
    hq, branch = mk("location", "Kira Test HQ"), mk("location", "Kira Test Branch")
    for amount, loc in ((1000, hq), (400, branch), (250, None)):
        gql("mutation($i: TransactionInput!){ create_transaction(input:$i){ id } }",
            i={"raw_description": "Kira Test Sale", "amount": amount, "date": "2026-08-10", "category_account_id": 76, "location_id": loc, "source_account_code": "11000"})
    p = c.post("/api/reports", json={"interval": "month", "year": 2026, "index": 8}, headers=h).json()
    # Kira' columns: the chosen ones, Other, Unassigned, Total
    v = c.post(f"/api/reports/{p['id']}/statement", json={"kind": "profit_and_loss", "options": {"drill_by": "location", "drill_ids": [hq]}}, headers=h).json()
    assert [col["label"] for col in v["columns"]] == ["Kira Test HQ", "Other", "Unassigned", "Total"]
    revenue = v["blocks"][0]["values"]
    assert revenue == [1000, 400, 250, 1650]
    v = c.post(f"/api/reports/{p['id']}/statement", json={"kind": "profit_and_loss", "options": {"drill_by": "location", "drill_ids": [hq], "hide_other": True, "hide_unassigned": True}}, headers=h).json()
    assert [col["label"] for col in v["columns"]] == ["Kira Test HQ", "Total"] and v["blocks"][0]["values"] == [1000, 1000]
    # A component's own Time Period (here July, where nothing was booked)
    july = {"preset": "Last Month", "start": "2026-07-01", "end": "2026-07-31", "p": {"type": "month", "year": 2026, "value": 7}}
    v = c.post(f"/api/reports/{p['id']}/statement", json={"kind": "profit_and_loss", "options": {}, "period": july}, headers=h).json()
    assert v["columns"][0]["label"] == "Jul 2026" and v["blocks"][0]["values"] == [0]
    lay = p["layout"]
    lay["sections"][1]["rows"][0]["widgets"][0]["period"] = july
    lay["sections"][0]["rows"][0]["widgets"][0]["period"] = july  # a Text has no Time Period
    saved = c.put(f"/api/reports/{p['id']}/layout", json={"layout": lay}, headers=h).json()["layout"]
    assert saved["sections"][1]["rows"][0]["widgets"][0]["period"]["preset"] == "Last Month"
    assert "period" not in saved["sections"][0]["rows"][0]["widgets"][0]
    c.post(f"/api/reports/{p['id']}/publish", json={"as_draft": False}, headers=h)
    frozen = c.get(f"/api/reports/{p['id']}", headers=h).json()["layout"]["sections"][1]["rows"][0]["widgets"][0]["frozen"]
    assert frozen["columns"][0]["label"] == "Jul 2026"
    # Download Report PDF: printed by Chrome from the report page
    from backend.app import report_pdf
    seen = {}
    monkeypatch.setattr(report_pdf, "render", lambda origin, slug, pid, identity: seen.update(slug=slug, pid=pid) or b"%PDF-1.7 kira test")
    r = c.get(f"/api/reports/{p['id']}/pdf", headers=h)
    assert r.status_code == 200 and r.content.startswith(b"%PDF") and r.headers["content-type"] == "application/pdf"
    assert 'filename="Kira Test Client Month End Report August 2026.pdf"' in r.headers["content-disposition"]
    assert seen == {"slug": client, "pid": p["id"]}


def test_deactivated_locations_and_direct_report_columns_like_kira(firm):
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}

    def gql(q, **v):
        return c.post("/api/graphql", json={"query": q, "variables": v}, headers=h).json()

    mk = lambda name, parent=None: int(gql("mutation($i: DimensionInput!){ create_dimension(input:$i){ id } }",
                                             i={"kind": "location", "name": name, "parent_id": parent})["data"]["create_dimension"]["id"])
    txn = lambda loc, amount=100, desc="Kira Test Sale": gql("mutation($i: TransactionInput!){ create_transaction(input:$i){ id } }",
                                                            i={"raw_description": desc, "amount": amount, "date": "2026-08-10", "category_account_id": 76,
                                                               "location_id": loc, "source_account_code": "11000"})
    hq = mk("Kira Test HQ")
    branch = mk("Kira Test Branch", hq)
    assert "errors" not in txn(hq, 1000) and "errors" not in txn(branch, 300)
    # Report columns count what's tagged directly (Kira), every location listed, nested ones too.
    p = c.post("/api/reports", json={"interval": "month", "year": 2026, "index": 8}, headers=h).json()
    v = c.post(f"/api/reports/{p['id']}/statement", json={"kind": "profit_and_loss", "options": {"drill_by": "location"}}, headers=h).json()
    assert [col["label"] for col in v["columns"]] == ["Kira Test HQ", "Kira Test Branch", "Unassigned", "Total"]
    assert v["blocks"][0]["values"] == [1000, 300, 0, 1300]
    v = c.post(f"/api/reports/{p['id']}/statement", json={"kind": "profit_and_loss", "options": {"drill_by": "location", "drill_ids": [hq]}}, headers=h).json()
    assert v["blocks"][0]["values"] == [1000, 300, 0, 1300]  # HQ, Other (the branch), Unassigned, Total
    # Deactivate HQ: nothing new is booked to it or the branch under it; what's tagged keeps its tag.
    out = gql("mutation($id: Int!, $i: DimensionUpdateInput!){ update_dimension(id:$id, input:$i){ active available } }", id=hq, i={"active": False})
    assert out["data"]["update_dimension"] == {"active": False, "available": False}
    rows = {d["name"]: d for d in gql('query { dimensions(kind: "location") { name active available line_count } }')["data"]["dimensions"]}
    assert rows["Kira Test Branch"] == {"name": "Kira Test Branch", "active": True, "available": False, "line_count": 1}
    for loc in (hq, branch):
        err = txn(loc)["errors"][0]["message"]
        assert "is deactivated. Reactivate it to book transactions to it." in err
    assert "errors" not in txn(None)
    v = c.post(f"/api/reports/{p['id']}/statement", json={"kind": "profit_and_loss", "options": {"drill_by": "location"}}, headers=h).json()
    assert v["blocks"][0]["values"][:2] == [1000, 300]  # amounts still count
    gql("mutation($id: Int!, $i: DimensionUpdateInput!){ update_dimension(id:$id, input:$i){ active } }", id=hq, i={"active": True})
    assert "errors" not in txn(branch)


def test_statements_page_table_like_kira(firm):
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    gql = lambda q, **v: c.post("/api/graphql", json={"query": q, "variables": v}, headers=h).json()
    for d, amount in (("2026-04-10", 100), ("2026-08-10", 300), ("2025-08-10", 200)):
        gql("mutation($i: TransactionInput!){ create_transaction(input:$i){ id } }",
            i={"raw_description": "Kira Test Sale", "amount": amount, "date": d, "category_account_id": 76, "source_account_code": "11000"})
    t = lambda kind, interval, start, **o: c.post("/api/statements/table", json={"kind": kind, "interval": interval, "period_start": start, "options": o}, headers=h).json()
    q = t("profit_and_loss", "quarter", "2026-07-01", count=4)
    assert [col["label"] for col in q["columns"]] == ["Q4 '25", "Q1 '26", "Q2 '26", "Q3 '26", "\u0394 Avg (%)"]
    assert q["blocks"][0]["values"][:4] == [0, 0, 100, 300] and q["labels"]["breakdown"] == "Quarterly Breakdown"
    assert q["columns"][3]["start"] == "2026-07-01" and q["columns"][3]["end"] == "2026-09-30"
    q = t("profit_and_loss", "quarter", "2026-07-01", breakdown=False, pop=True, yoy=True, ytd=True, pct_income=True)
    assert [col["label"] for col in q["columns"]] == ["Q3 '26", "Q2 '26", "QoQ (%)", "% of Income", "Q3 '25", "YoY (%)", "YTD"]
    rev = q["blocks"][0]["values"]
    assert rev[0] == 300 and rev[1] == 100 and rev[2] == 200.0 and rev[4] == 200 and rev[5] == 50.0 and rev[6] == 400
    bs = t("balance_sheet", "month", "2026-10-01", count=3, variance="percent")
    assert [col["label"] for col in bs["columns"]] == ["Aug 31 '26", "Sep 30 '26", "Oct 31 '26", "\u0394 (%)"]
    assert c.post("/api/statements/table", json={"kind": "nope", "period_start": "2026-10-01"}, headers=h).status_code == 422
