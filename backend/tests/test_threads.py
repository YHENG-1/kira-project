"""Kira' comments and follow-ups: threads on an item, assigning the client / firm / a person, the assignee's
Checklist → Comments, mentions, notifications (cards and emails), resolve, edit, delete, reactions."""
from sqlalchemy import select

from backend.app import platform

from .test_custom_reports import _client_owner, _outbox
from .test_firm_affiliation import _browser, _gmail, _invite_token, firm  # noqa: F401  (fixtures)


def test_follow_ups_between_the_firm_and_the_client_like_kira(firm):
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    owner = _client_owner(c, firm_slug, client, "kira-test-thread-owner@example.test")
    item = {"kind": "report", "object_id": "kira-test-report-1", "object_name": "Kira Test Month End Report", "link": f"/@{client}/report/kira-test-report-1"}
    listed = c.get("/api/threads", params={"kind": "report", "object_id": "kira-test-report-1"}, headers=h).json()
    assert listed["threads"] == [] and listed["default_assignee"]["kind"] == "client" and listed["me"]["side"] == "firm"
    names = {p["name"]: p for p in listed["people"]}
    assert names["Kira Owner"]["side"] == "client" and names["Kira Firm"]["side"] == "firm"
    # The firm asks the client; the client's team is notified (a card and an email) and sees it on its Checklist.
    t = c.post("/api/threads", json={**item, "text": "Kira Test: can you confirm the October rent?", "assignee": {"kind": "client", "id": client}}, headers=h).json()
    assert t["assignee"]["name"] == "Kira Test Client" and len(t["comments"]) == 1 and not t["assigned_to_me"]
    fresh = owner.get("/api/notifications", params={"fresh": True}).json()["notifications"]
    assert [n["event_type"] for n in fresh] == ["ObjectAssignment"] and fresh[0]["target"] == item["link"]
    assert fresh[0]["message"].startswith("Kira Firm assigned you a comment on Kira Test Month End Report")
    assert owner.get("/api/notifications", params={"fresh": True}).json()["notifications"] == []  # shown once
    assert "Kira Firm assigned you a comment on Kira Test Month End Report" in _outbox("kira-test-thread-owner@example.test")
    mine = owner.get("/api/threads/assigned", headers=h).json()
    assert mine["count"] == 1 and mine["threads"][0]["assigned_to_me"]
    assert c.get("/api/threads/assigned", headers=h).json()["count"] == 0
    # The client replies, mentioning the firm's admin, and hands it back to the firm.
    r = owner.post(f"/api/threads/{t['id']}/comments", json={"text": "Confirmed, @Kira Firm. Kira Test reply", "assignee": {"kind": "firm", "id": firm_slug}}, headers=h).json()
    assert len(r["comments"]) == 2 and r["assignee"]["kind"] == "firm"
    events = [n["event_type"] for n in c.get("/api/notifications").json()["notifications"]]
    assert events[0] == "ObjectMention"
    assert c.get("/api/threads/assigned", headers=h).json()["count"] == 1
    assert owner.get("/api/threads/assigned", headers=h).json()["count"] == 0
    # Reactions toggle; only the author edits or deletes; resolving takes it off the Checklist; a reply reopens it.
    cid = r["comments"][1]["id"]
    liked = c.post(f"/api/threads/{t['id']}/comments/{cid}/reactions", json={"reaction": "like"}, headers=h).json()
    assert liked["comments"][1]["reactions"] == [{"reaction": "like", "count": 1, "mine": True}]
    assert c.patch(f"/api/threads/{t['id']}/comments/{cid}", json={"text": "nope"}, headers=h).status_code == 403
    edited = owner.patch(f"/api/threads/{t['id']}/comments/{cid}", json={"text": "Confirmed. Kira Test reply (edited)"}, headers=h).json()
    assert edited["comments"][1]["edited_at"]
    done = c.post(f"/api/threads/{t['id']}/resolve", headers=h).json()
    assert done["resolved_by"] == "Kira Firm" and c.get("/api/threads/assigned", headers=h).json()["count"] == 0
    again = owner.post(f"/api/threads/{t['id']}/comments", json={"text": "Kira Test one more thing"}, headers=h).json()
    assert again["resolved_at"] is None
    # Reading a card marks it read.
    note = owner.get("/api/notifications").json()["notifications"][0]
    assert owner.post(f"/api/notifications/{note['id']}", json={"status": "read"}).json()["status"] == "read"
    # Deleting every comment of a thread removes it.
    solo = owner.post("/api/threads", json={**item, "text": "Kira Test to delete"}, headers=h).json()
    gone = owner.delete(f"/api/threads/{solo['id']}/comments/{solo['comments'][0]['id']}", headers=h).json()
    assert gone == {"deleted": solo["id"]}
    assert len(c.get("/api/threads", params={"kind": "report", "object_id": "kira-test-report-1"}, headers=h).json()["threads"]) == 1
    owner.__exit__(None, None, None)


def test_comment_attachments_and_category_bill_threads(firm):
    import base64

    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    owner = _client_owner(c, firm_slug, client, "kira-test-attach@example.test")
    payload = b"Receipt PDF content for October rent"
    att = {"filename": "oct-rent receipt.pdf", "content_type": "application/pdf", "data_base64": base64.b64encode(payload).decode()}

    # Category comment with attachment (and empty text allowed when file attached).
    t = c.post(
        "/api/threads",
        json={"kind": "category", "object_id": "6100", "object_name": "Rent", "link": f"/@{client}/category/6100", "text": "", "assignee": {"kind": "client", "id": client}, "attachments": [att]},
        headers=h,
    ).json()
    assert len(t["comments"]) == 1
    atts = t["comments"][0]["attachments"]
    assert len(atts) == 1 and atts[0]["filename"] == "oct-rent receipt.pdf" and atts[0]["size"] == len(payload)
    dl = owner.get(atts[0]["url"], headers=h)
    assert dl.status_code == 200 and dl.content == payload
    assert dl.headers.get("x-content-type-options") == "nosniff"
    assert "attachment" in dl.headers.get("content-disposition", "")
    assert dl.headers["content-type"].startswith("application/pdf")
    # A file that says it's a web page or an SVG is only ever served as plain bytes.
    page = {"filename": "kira-test.html", "content_type": "text/html", "data_base64": base64.b64encode(b"<script>alert(1)</script>").decode()}
    ht = c.post(f"/api/threads/{t['id']}/comments", json={"text": "Kira Test page", "attachments": [page]}, headers=h).json()
    got = owner.get(ht["comments"][1]["attachments"][0]["url"], headers=h)
    assert got.headers["content-type"] == "application/octet-stream"

    # Client replies with an attachment on a bill thread and hands back to the firm.
    bt = owner.post(
        "/api/threads",
        json={"kind": "bill", "object_id": "42", "object_name": "Bill #42 · Acme", "link": f"/@{client}/bill/42", "text": "Attached signed invoice", "assignee": {"kind": "firm", "id": firm_slug}, "attachments": [att]},
        headers=h,
    ).json()
    assert bt["kind"] == "bill" and len(bt["comments"][0]["attachments"]) == 1
    assert c.get("/api/threads/assigned", headers=h).json()["count"] == 1

    # Deleting the comment removes its attachment.
    del_url = bt["comments"][0]["attachments"][0]["url"]
    owner.delete(f"/api/threads/{bt['id']}/comments/{bt['comments'][0]['id']}", headers=h)
    assert c.get(del_url, headers=h).status_code == 404

    # Invalid base64 is rejected cleanly.
    bad = c.post(
        "/api/threads",
        json={"kind": "category", "object_id": "6100", "text": "bad", "attachments": [{"filename": "x.txt", "data_base64": "!!!not-b64!!!"}]},
        headers=h,
    )
    assert bad.status_code == 422
    owner.__exit__(None, None, None)
