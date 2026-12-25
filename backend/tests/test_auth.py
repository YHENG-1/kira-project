"""Sign-in by one-time emailed link (as Kira: no passwords), sessions, businesses and roles."""
import re
from datetime import timedelta

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app import auth, platform
from backend.app.main import app

from .conftest import ADMIN, LEGAL_ENTITY, MEMBER, add_member, link_token, sign_in
from .gqlhelp import books


def _api_routes(routes):
    """Every route under /api, including the ones on routers the app includes (sign-in, GraphQL)."""
    for route in routes:
        inner = getattr(route, "original_router", None)
        if inner is not None:
            yield from _api_routes(inner.routes)
        elif isinstance(route, APIRoute) and route.path.startswith("/api"):
            yield route


def test_every_api_route_refuses_anonymous_requests(client):
    with TestClient(app) as stranger:
        seen = set()
        for route in _api_routes(app.routes):
            if route.path in auth.PUBLIC_PATHS:
                continue
            path = re.sub(r"\{[^}]+\}", "1", route.path)
            for method in route.methods:
                res = stranger.request(method, path, json={})
                assert res.status_code == 401, f"{method} {route.path} returned {res.status_code}"
                seen.add(route.path)
        assert "/api/graphql" in seen and "/api/users" in seen and "/api/vault/{document_id}/file" in seen
        for body in ({"query": "{ categories { id } }"}, {"query": "mutation { delete_transaction(id: 1) }"}):
            assert stranger.post("/api/graphql", json=body).status_code == 401


def test_password_endpoints_are_gone(client):
    for path in ("/api/auth/login", "/api/auth/setup", "/api/auth/password"):
        assert client.post(path, json={"email": ADMIN["email"], "password": "x" * 20}).status_code in (404, 405)


def test_api_docs_are_not_public(anonymous):
    assert anonymous.get("/openapi.json").status_code != 200 or "paths" not in anonymous.get("/openapi.json").text


def test_cross_origin_requests_get_no_cors_permission(client):
    res = client.post("/api/graphql", json={"query": "{ meta { today } }"}, headers={"Origin": "https://evil.example"})
    assert res.status_code == 200
    assert "access-control-allow-origin" not in res.headers


def test_sign_in_link_email_is_kira_sign_in_email(anonymous):
    add_member(ADMIN["email"], ADMIN["name"], "admin")
    r = anonymous.post("/api/auth/link", json={"email": ADMIN["email"], "purpose": "login"})
    assert r.status_code == 200 and r.json()["sent"] is False and r.json()["error"] == "not_configured"
    with platform.PlatformSessionLocal() as pdb:
        mail = pdb.scalar(select(platform.OutboxEmail).order_by(platform.OutboxEmail.id.desc()))
    for words in ("Welcome Back to Kira!", "Here is your one-time link to access Kira without a password.",
                  "This link will expire after use. A friendly reminder to keep this email private!", "If you did not request this link", "Launch Kira"):
        assert words in mail.html
    # Before email is set up, the computer running Kira can open it.
    assert anonymous.get(f"/api/auth/outbox/{r.json()['outbox_id']}").status_code == 200


def test_a_link_works_once_and_only_its_hash_is_stored(anonymous):
    add_member(ADMIN["email"], ADMIN["name"], "admin")
    anonymous.post("/api/auth/link", json={"email": ADMIN["email"], "purpose": "login"})
    token = link_token(ADMIN["email"])
    with platform.PlatformSessionLocal() as pdb:
        assert pdb.get(platform.MagicLink, token) is None
        assert pdb.get(platform.MagicLink, auth._token_hash(token)) is not None
    first = anonymous.post("/api/auth/link/verify", json={"token": token})
    assert first.status_code == 200 and first.json()["next"] == f"/@{LEGAL_ENTITY}/home"
    assert books.meta(anonymous).status_code == 200
    again = anonymous.post("/api/auth/link/verify", json={"token": token})
    assert again.status_code == 410 and "expired or already been used" in again.json()["detail"]


def test_expired_links_are_refused(anonymous):
    add_member(ADMIN["email"], ADMIN["name"], "admin")
    anonymous.post("/api/auth/link", json={"email": ADMIN["email"], "purpose": "login"})
    token = link_token(ADMIN["email"])
    with platform.PlatformSessionLocal() as pdb:
        link = pdb.get(platform.MagicLink, auth._token_hash(token))
        link.expires_at = auth._now() - timedelta(seconds=1)
        pdb.commit()
    assert anonymous.post("/api/auth/link/verify", json={"token": token}).status_code == 410


def test_sign_up_and_sign_in_answer_like_kira(anonymous):
    add_member(ADMIN["email"], ADMIN["name"], "admin")
    taken = anonymous.post("/api/auth/link", json={"email": ADMIN["email"], "purpose": "signup"})
    assert taken.status_code == 409 and taken.json()["detail"] == "This email is already registered"
    unknown = anonymous.post("/api/auth/link", json={"email": "nobody@example.test", "purpose": "login"})
    assert unknown.status_code == 404
    bad = anonymous.post("/api/auth/link", json={"email": "not-an-email", "purpose": "login"})
    assert bad.status_code == 400


def test_a_new_person_lands_on_welcome(anonymous):
    r = anonymous.post("/api/auth/link", json={"email": "kira-test-new@example.test", "purpose": "signup"})
    assert r.status_code == 200
    v = anonymous.post("/api/auth/link/verify", json={"token": link_token("kira-test-new@example.test")})
    assert v.status_code == 200 and v.json()["next"] == "/join/business"
    status = anonymous.get("/api/auth/status").json()
    assert status["identity"]["email"] == "kira-test-new@example.test" and status["legal_entities"] == [] and status["user"] is None
    # No business yet, so the books can't be opened.
    assert anonymous.post("/api/graphql", json={"query": "{ meta { today } }"}).status_code == 409


def test_link_requests_are_throttled(anonymous):
    add_member(ADMIN["email"], ADMIN["name"], "admin")
    codes = [anonymous.post("/api/auth/link", json={"email": ADMIN["email"], "purpose": "login"}).status_code for _ in range(auth.MAX_LINKS + 1)]
    assert codes[:-1] == [200] * auth.MAX_LINKS and codes[-1] == 429


def test_session_cookie_is_protected(anonymous):
    add_member(ADMIN["email"], ADMIN["name"], "admin")
    anonymous.post("/api/auth/link", json={"email": ADMIN["email"], "purpose": "login"})
    res = anonymous.post("/api/auth/link/verify", json={"token": link_token(ADMIN["email"])})
    cookie = res.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie


def test_logout_kills_the_session_on_the_server(client):
    token = client.cookies.get(auth.COOKIE)
    client.post("/api/auth/logout")
    assert books.meta(client).status_code == 401
    with TestClient(app) as replay:
        replay.cookies.set(auth.COOKIE, token)
        assert books.meta(replay).status_code == 401


def test_expired_sessions_are_refused(client):
    with platform.PlatformSessionLocal() as pdb:
        session = pdb.scalars(select(platform.PlatformSession)).first()
        session.expires_at = auth._now() - timedelta(seconds=1)
        pdb.commit()
    assert books.meta(client).status_code == 401


def test_a_legal_entity_the_person_is_not_in_is_refused(client):
    res = client.post("/api/graphql", json={"query": "{ meta { today } }"}, headers={auth.LEGAL_ENTITY_HEADER: "someone-elses-business"})
    assert res.status_code == 403


def test_members_cannot_use_admin_actions(member):
    assert books.reopen_periods(member, json={"months": ["2026-09"]}).status_code == 403
    assert member.get("/api/users").status_code == 403
    assert member.post("/api/users", json={**MEMBER, "email": "x@example.test"}).status_code == 403
    assert member.delete("/api/users/1").status_code == 403


def test_members_can_do_the_books(member):
    assert books.transactions(member, "limit=1").status_code == 200
    assert books.lock_periods(member, json={"months": ["2026-09"]}).status_code == 200


def test_adding_a_member_emails_them_a_link(client):
    r = client.post("/api/users", json={**MEMBER, "role": "member"})
    assert r.status_code == 200 and r.json()["email_sent"] is False
    assert link_token(MEMBER["email"])
    assert client.post("/api/users", json={**MEMBER, "role": "member"}).status_code == 409


def test_removing_a_member_shuts_them_out(client, member):
    me = member.get("/api/auth/status").json()["user"]
    assert client.delete(f"/api/users/{me['id']}").status_code == 200
    assert member.post("/api/graphql", json={"query": "{ meta { today } }"}).status_code in (403, 409)


def test_admin_cannot_remove_themselves(client):
    me = client.get("/api/auth/status").json()["user"]
    assert client.delete(f"/api/users/{me['id']}").status_code == 409


def test_status_lists_the_legal_entities(client):
    s = client.get("/api/auth/status").json()
    assert s["identity"]["email"] == ADMIN["email"]
    assert [b["slug"] for b in s["legal_entities"]] == [LEGAL_ENTITY] and s["legal_entity"]["role"] == "admin"


def test_frontend_pages_still_load_without_a_session(anonymous):
    assert anonymous.get("/api/auth/status").status_code == 200
