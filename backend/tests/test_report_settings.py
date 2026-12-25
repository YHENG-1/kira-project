"""Kira' Firm Settings → Accounting: Number format (firm default the clients follow) and Scheduled reports."""
from .test_firm_affiliation import _browser, _gmail, _invite_token, _staff, firm  # noqa: F401  (fixtures: mail on, Kira Test Firm)


def test_firm_number_format_is_the_clients_default(firm):
    c, firm_slug, client = firm
    acc = c.get(f"/api/org/{firm_slug}/accounting").json()
    assert acc["negative_number_format"] == "minus" and acc["can_edit_number_format"] and acc["can_edit_schedules"]
    q = "{ settings { negative_numbers inherited_negative_numbers } }"
    s = c.post("/api/graphql", json={"query": q}, headers={"x-kira-legal-entity": client}).json()["data"]["settings"]
    assert s == {"negative_numbers": "default", "inherited_negative_numbers": "minus"}
    assert c.put(f"/api/org/{firm_slug}/accounting/number-format", json={"negative_number_format": "dots"}).status_code == 422
    r = c.put(f"/api/org/{firm_slug}/accounting/number-format", json={"negative_number_format": "parentheses"})
    assert r.status_code == 200 and r.json()["negative_number_format"] == "parentheses"
    s = c.post("/api/graphql", json={"query": q}, headers={"x-kira-legal-entity": client}).json()["data"]["settings"]
    assert s["inherited_negative_numbers"] == "parentheses"  # "Use firm default: (436)"


def test_firm_schedule_rules_like_kira(firm):
    c, firm_slug, _ = firm
    base = f"/api/org/{firm_slug}/accounting/schedules"
    acc = c.get(f"/api/org/{firm_slug}/accounting").json()
    assert acc["schedules"]["month"] == {"auto_create_draft": False, "auto_publish_draft": False, "auto_publish_draft_day": 8,
                                         "auto_publish_final": False, "auto_publish_final_day": 15}
    assert c.put(f"{base}/year", json={}).status_code == 404
    # The publishes need Auto-create draft.
    m = c.put(f"{base}/month", json={"auto_publish_draft": True}).json()["schedules"]["month"]
    assert m["auto_publish_draft"] is False
    m = c.put(f"{base}/month", json={"auto_create_draft": True, "auto_publish_draft": True, "auto_publish_final": True}).json()["schedules"]["month"]
    assert (m["auto_create_draft"], m["auto_publish_draft"], m["auto_publish_final"]) == (True, True, True)
    # Moving the draft day onto the final pushes the final to the next day; days run 2nd–28th.
    m = c.put(f"{base}/month", json={"auto_publish_draft_day": 15}).json()["schedules"]["month"]
    assert (m["auto_publish_draft_day"], m["auto_publish_final_day"]) == (15, 16)
    assert c.put(f"{base}/month", json={"auto_publish_final_day": 10}).status_code == 422
    assert c.put(f"{base}/month", json={"auto_publish_draft_day": 1}).status_code == 422
    assert c.put(f"{base}/month", json={"auto_publish_final_day": 29}).status_code == 422
    # Turning Auto-create draft off turns both publishes off; quarterly runs on its own.
    acc = c.put(f"{base}/month", json={"auto_create_draft": False}).json()
    assert (acc["schedules"]["month"]["auto_publish_draft"], acc["schedules"]["month"]["auto_publish_final"]) == (False, False)
    assert acc["schedules"]["quarter"]["auto_create_draft"] is False


def test_who_may_change_the_firm_accounting_settings(firm):
    c, firm_slug, _ = firm
    manager = _staff(c, firm_slug, "kira-test-acc-manager@example.test", "accountmanager")
    acc = manager.get(f"/api/org/{firm_slug}/accounting").json()
    assert (acc["can_edit_number_format"], acc["can_edit_schedules"]) == (False, True)
    assert manager.put(f"/api/org/{firm_slug}/accounting/number-format", json={"negative_number_format": "parentheses"}).status_code == 403
    assert manager.put(f"/api/org/{firm_slug}/accounting/schedules/quarter", json={"auto_create_draft": True}).status_code == 200
    manager.__exit__(None, None, None)
    associate = _staff(c, firm_slug, "kira-test-acc-associate@example.test", "limited")
    acc = associate.get(f"/api/org/{firm_slug}/accounting").json()
    assert acc["can_edit_schedules"] is False and acc["schedules"] is None  # Kira hides Scheduled reports
    assert associate.put(f"/api/org/{firm_slug}/accounting/schedules/month", json={"auto_create_draft": True}).status_code == 403
    associate.__exit__(None, None, None)


def test_a_client_overrides_the_firm_schedule_from_its_books(firm):
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    c.put(f"/api/org/{firm_slug}/accounting/schedules/month", json={"auto_create_draft": True, "auto_publish_draft": True})
    mine = c.get("/api/report-schedules", headers=h).json()
    assert mine["firm"]["slug"] == firm_slug and mine["can_open_firm_settings"]
    assert mine["schedules"]["month"]["own"] is False and mine["schedules"]["month"]["auto_publish_draft"] is True  # follows the firm
    r = c.put("/api/report-schedules/month", json={"auto_publish_draft_day": 20}, headers=h).json()
    assert r["schedules"]["month"] == {"auto_create_draft": True, "auto_publish_draft": True, "auto_publish_draft_day": 20,
                                       "auto_publish_final": False, "auto_publish_final_day": 21, "own": True}
    assert r["firm_schedules"]["month"]["auto_publish_draft_day"] == 8  # the firm's default is untouched
    # The client's own team doesn't schedule the firm's reports.
    c.post(f"/api/org/{firm_slug}/clients/{client}/invite",
           json={"given_name": "Kira", "family_name": "Owner", "email": "kira-test-sched-owner@example.test", "role": "client"})
    token, _ = _invite_token("kira-test-sched-owner@example.test")
    owner = _browser()
    assert owner.post("/api/auth/invite/accept", json={"token": token, "first_name": "Kira", "last_name": "Owner"}).status_code == 200
    assert owner.get("/api/report-schedules", headers=h).status_code == 404
    owner.__exit__(None, None, None)
