"""Kira' locked-period proposals: an approver (admin) changes a locked period after confirming (recorded as
self-approved); anyone else's change becomes a proposal that an approver approves (replayed, field by field for an
edit) or rejects with a reason; the author can cancel; unlocking approves the proposals it reopens; moving the lock date
is proposed too."""
import json

from sqlalchemy import select

from backend.app import platform
from backend.app.db import session_for
from backend.app.models import Account, ClosedPeriodRequest, Transaction

from .test_custom_reports import _client_owner
from .test_firm_affiliation import _gmail, firm  # noqa: F401  (fixtures)
from .test_schedules import _seed

UPDATE = "mutation UpdateTransaction($id: Int!, $input: TransactionUpdateInput!) { update_transaction(id: $id, input: $input) { __typename } }"


def _as_member(client_slug, email):
    """The client's owner, made a plain member (not an approver)."""
    with platform.PlatformSessionLocal() as pdb:
        ident = pdb.scalar(select(platform.Identity).where(platform.Identity.email == email))
        le = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == client_slug))
        for e in pdb.scalars(select(platform.Employee).where(platform.Employee.identity_id == ident.id)).all():
            e.role = "member"
        m = pdb.scalar(select(platform.Membership).where(platform.Membership.identity_id == ident.id, platform.Membership.legal_entity_id == le.id))
        if m is not None and m.role == "admin":
            m.role = "member"
        pdb.commit()


def _gql(client, h, txn_id, change, extra=None):
    body = json.dumps({"query": UPDATE, "variables": {"id": txn_id, "input": change}})
    r = client.post("/api/graphql", content=body, headers={**h, "content-type": "application/json", **(extra or {})})
    return r, body


def test_locked_period_proposals_like_kira(firm):
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    laptop, _policy, _pre = _seed(client)
    email = "kira-test-cp-member@example.test"
    member = _client_owner(c, firm_slug, client, email)
    _as_member(client, email)
    assert c.put("/api/books-lock", json={"locked_through": "2026-03-31"}, headers=h).json()["locked_through"] == "2026-03-31"

    # A member's edit in the locked period is refused with Kira' signal, and filed as a proposal instead.
    r, body = _gql(member, h, laptop, {"memo": "Kira Test proposed memo"})
    err = r.json()["errors"][0]
    assert err["extensions"]["code"] == "period_locked" and err["extensions"]["can_approve"] is False and err["extensions"]["date"] == "2025-12-23"
    p = member.post("/api/closed-period-requests", json={"method": "POST", "path": "/api/graphql", "body": body,
                                                         "reason": "Kira Test: the memo was wrong"}, headers=h).json()
    assert p["kind"] == "edit" and p["status"] == "pending" and p["mine"] and p["transaction_id"] == laptop
    assert [(ch["label"], ch["proposed"]) for ch in p["changes"]] == [("Memo", "Kira Test proposed memo")]
    assert member.post(f"/api/closed-period-requests/{p['id']}/resolve", json={"resolution": "approve"}, headers=h).status_code == 403
    listed = c.get("/api/closed-period-requests", headers=h).json()
    assert [x["id"] for x in listed["transactions"]] == [p["id"]] and listed["can_approve"] is True
    assert c.get("/api/closed-period-requests/count", headers=h).json() == {"pending": 1}
    # The approver approves: the change is made (replayed past the lock) and the proposal is applied.
    done = c.post(f"/api/closed-period-requests/{p['id']}/resolve", json={"resolution": "approve"}, headers=h).json()
    assert done["status"] == "applied" and done["resolved_by"] == "Kira Firm"
    with session_for(client) as db:
        assert db.get(Transaction, laptop).memo == "Kira Test proposed memo"

    # Field by field: the category is rejected, the memo approved.
    with session_for(client) as db:
        other = db.scalar(select(Account).where(Account.name == "Insurance")).id
    r, body = _gql(member, h, laptop, {"memo": "Kira Test second memo", "category_account_id": other})
    p2 = member.post("/api/closed-period-requests", json={"method": "POST", "path": "/api/graphql", "body": body}, headers=h).json()
    cat = next(ch for ch in p2["changes"] if ch["label"] == "Category")
    assert cat["proposed"] == "Insurance"
    c.post(f"/api/closed-period-requests/{p2['id']}/resolve", json={"resolution": "approve", "rejected_changes": [cat["id"]]}, headers=h)
    with session_for(client) as db:
        t = db.get(Transaction, laptop)
        assert t.memo == "Kira Test second memo" and t.category_account_id != other

    # Reject with a reason; cancel by the author.
    r, body = _gql(member, h, laptop, {"memo": "Kira Test rejected"})
    p3 = member.post("/api/closed-period-requests", json={"method": "POST", "path": "/api/graphql", "body": body}, headers=h).json()
    rej = c.post(f"/api/closed-period-requests/{p3['id']}/resolve", json={"resolution": "reject", "rejection_reason": "Kira Test: not needed"}, headers=h).json()
    assert rej["status"] == "rejected" and rej["rejection_reason"] == "Kira Test: not needed"
    r, body = _gql(member, h, laptop, {"memo": "Kira Test canceled"})
    p4 = member.post("/api/closed-period-requests", json={"method": "POST", "path": "/api/graphql", "body": body}, headers=h).json()
    assert c.post(f"/api/closed-period-requests/{p4['id']}/cancel", headers=h).status_code == 403
    assert member.post(f"/api/closed-period-requests/{p4['id']}/cancel", headers=h).json()["status"] == "canceled"

    # The approver edits directly after confirming: recorded as self-approved; pending proposals on it are rejected.
    r, body = _gql(member, h, laptop, {"memo": "Kira Test pending"})
    p5 = member.post("/api/closed-period-requests", json={"method": "POST", "path": "/api/graphql", "body": body}, headers=h).json()
    blocked, _ = _gql(c, h, laptop, {"memo": "Kira Test approver"})
    assert blocked.json()["errors"][0]["extensions"]["can_approve"] is True
    ok, _ = _gql(c, h, laptop, {"memo": "Kira Test approver"}, {"x-kira-locked-period": "approve"})
    assert "errors" not in ok.json()
    with session_for(client) as db:
        assert db.get(ClosedPeriodRequest, p5["id"]).status == "rejected"
        assert db.scalar(select(ClosedPeriodRequest).where(ClosedPeriodRequest.self_approved.is_(True))) is not None
    assert _gql(member, h, laptop, {"memo": "x"}, {"x-kira-locked-period": "approve"})[0].status_code == 403

    # A member's lock-date change is proposed; the approver approves it.
    pr = member.put("/api/books-lock", json={"locked_through": "2026-06-30"}, headers=h).json()
    assert pr["proposed"] is True and pr["locked_through"] == "2026-03-31"
    d = c.get("/api/closed-period-requests", headers=h).json()["dates"][0]
    assert d["kind"] == "date" and d["summary"]["proposed"] == "2026-06-30"
    c.post(f"/api/closed-period-requests/{d['id']}/resolve", json={"resolution": "approve"}, headers=h)
    assert c.get("/api/books-lock", headers=h).json()["locked_through"] == "2026-06-30"

    # Unlocking approves the proposals in the range it reopens.
    r, body = _gql(member, h, laptop, {"memo": "Kira Test after unlock"})
    p6 = member.post("/api/closed-period-requests", json={"method": "POST", "path": "/api/graphql", "body": body}, headers=h).json()
    assert c.get("/api/closed-period-requests/affected", headers=h).json() == {"affected": 1}
    assert c.put("/api/books-lock", json={"unlock_all": True}, headers=h).json()["approved"] == 1
    with session_for(client) as db:
        assert db.get(Transaction, laptop).memo == "Kira Test after unlock"
        assert db.get(ClosedPeriodRequest, p6["id"]).status == "applied"
    member.__exit__(None, None, None)


def test_field_level_edit_and_reject_like_kira(firm):
    """Kira' per-field ⋮ menu: Edit… substitutes a value (with a reason), Reject… drops one field (with a reason);
    the proposal stays pending until Approve, which applies the rest."""
    c, firm_slug, client = firm
    h = {"x-kira-legal-entity": client}
    laptop, _policy, _pre = _seed(client)
    email = "kira-test-cp-field@example.test"
    member = _client_owner(c, firm_slug, client, email)
    _as_member(client, email)
    c.put("/api/books-lock", json={"locked_through": "2026-03-31"}, headers=h)
    with session_for(client) as db:
        insurance = db.scalar(select(Account).where(Account.name == "Insurance")).id
        original_amount = db.get(Transaction, laptop).amount_cents
    _r, body = _gql(member, h, laptop, {"memo": "Kira Test field memo", "category_account_id": insurance, "amount": 999})
    p = member.post("/api/closed-period-requests", json={"method": "POST", "path": "/api/graphql", "body": body}, headers=h).json()
    by = {ch["label"]: ch for ch in p["changes"]}
    url = f"/api/closed-period-requests/{p['id']}/changes"
    assert member.post(f"{url}/{by['Memo']['id']}/resolve", json={"resolution": "reject"}, headers=h).status_code == 403
    # Edit… the memo; Reject… the amount.
    out = c.post(f"{url}/{by['Memo']['id']}/resolve", json={"resolution": "edit", "new_value": "Kira Test approver memo",
                                                            "rejection_reason": "Kira Test: clearer"}, headers=h).json()
    memo = next(ch for ch in out["changes"] if ch["label"] == "Memo")
    assert out["status"] == "pending" and memo["status"] == "edited" and memo["proposed"] == "Kira Test approver memo"
    assert memo["original_proposed"] == "Kira Test field memo" and memo["edit_reason"] == "Kira Test: clearer"
    out = c.post(f"{url}/{by['Amount']['id']}/resolve", json={"resolution": "reject", "rejection_reason": "Kira Test: amount is right"},
                 headers=h).json()
    amt = next(ch for ch in out["changes"] if ch["label"] == "Amount")
    assert amt["status"] == "rejected" and amt["rejection_reason"] == "Kira Test: amount is right"
    # Restore puts a field back as proposed.
    c.post(f"{url}/{by['Category']['id']}/resolve", json={"resolution": "reject"}, headers=h)
    back = c.post(f"{url}/{by['Category']['id']}/resolve", json={"resolution": "restore"}, headers=h).json()
    assert next(ch for ch in back["changes"] if ch["label"] == "Category")["status"] == "pending"
    done = c.post(f"/api/closed-period-requests/{p['id']}/resolve", json={"resolution": "approve"}, headers=h).json()
    assert done["status"] == "applied"
    with session_for(client) as db:
        t = db.get(Transaction, laptop)
        assert t.memo == "Kira Test approver memo" and t.category_account_id == insurance and t.amount_cents == original_amount
    assert {ch["label"]: ch["status"] for ch in done["changes"]} == {"Memo": "approved", "Category": "approved", "Amount": "rejected"}
