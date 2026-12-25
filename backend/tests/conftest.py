"""Shared test setup. Everything runs on temporary databases, never backend/kira.db or kira_platform.db."""
import os
import re
import shutil
import tempfile
from datetime import date

_tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
_db_path = os.path.join(_tmp.name, "test.db")
_template_path = os.path.join(_tmp.name, "template.db")
_platform_path = os.path.join(_tmp.name, "platform.db")
_platform_template = os.path.join(_tmp.name, "platform-template.db")
_legal_entity_dir = os.path.join(_tmp.name, "legal_entities")
os.environ["KIRA_DB"] = "sqlite:///" + _db_path.replace("\\", "/")
os.environ["KIRA_PLATFORM_DB"] = "sqlite:///" + _platform_path.replace("\\", "/")
os.environ["KIRA_LEGAL_ENTITY_DIR"] = _legal_entity_dir
# Tests never call a real AI provider, even when a key is saved for the live server.
os.environ["KIRA_AI_KEYRING"] = "off"
for _k in ("KIRA_SMTP_HOST", "KIRA_SMTP_SENDER", "KIRA_SMTP_USER", "KIRA_SMTP_PASSWORD", "GEMINI_API_KEY", "OPENAI_API_KEY", "OLLAMA_HOST"):
    os.environ.pop(_k, None)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from backend.app import auth, periods  # noqa: E402
from backend.app import db as books  # noqa: E402
from backend.app import platform  # noqa: E402
from backend.app.ai.vector import INDEX  # noqa: E402
from backend.app.db import Base, SessionLocal, engine  # noqa: E402
from backend.app.main import app, prepare_legal_entity  # noqa: E402
from backend.app.seed import seed  # noqa: E402

TODAY = date(2026, 11, 5)
LEGAL_ENTITY = books.DEFAULT_LEGAL_ENTITY
ADMIN = {"name": "Test Admin", "email": "admin@example.test"}
MEMBER = {"name": "Test Member", "email": "member@example.test"}

periods.today = lambda: TODAY
auth.LOCAL_CLIENTS = {*auth.LOCAL_CLIENTS, "testclient"}


def _reset_engines():
    engine.dispose()
    platform.engine.dispose()
    with books._lock:
        for slug in [s for s in books._engines if s != books.DEFAULT_LEGAL_ENTITY]:
            books._engines.pop(slug).dispose()
            books._makers.pop(slug, None)
            books._prepared.discard(slug)


@pytest.fixture(scope="session", autouse=True)
def _template_database():
    """Seeding is slow, so seed once and give each test its own copy (books and platform)."""
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        seed(db, TODAY)
    platform.bootstrap(prepare_legal_entity)
    _reset_engines()
    shutil.copyfile(_db_path, _template_path)
    shutil.copyfile(_platform_path, _platform_template)
    yield
    _reset_engines()


@pytest.fixture(autouse=True)
def fresh_database():
    _reset_engines()
    shutil.copyfile(_template_path, _db_path)
    shutil.copyfile(_platform_template, _platform_path)
    shutil.rmtree(_legal_entity_dir, ignore_errors=True)
    INDEX.version = None
    auth._link_requests.clear()
    yield
    _reset_engines()


def link_token(email: str) -> str:
    """The token in the latest sign-in email sent to `email` (tests read the outbox; no mail server is set up)."""
    with platform.PlatformSessionLocal() as pdb:
        record = pdb.scalar(select(platform.OutboxEmail).where(platform.OutboxEmail.to == email.lower()).order_by(platform.OutboxEmail.id.desc()))
    assert record, f"no email to {email}"
    return re.search(r"token=([A-Za-z0-9_\-]+)", record.html).group(1)


def add_member(email: str, name: str, role: str, slug: str = LEGAL_ENTITY) -> None:
    with platform.PlatformSessionLocal() as pdb:
        ident = pdb.scalar(select(platform.Identity).where(platform.Identity.email == email))
        if ident is None:
            first, _, last = name.partition(" ")
            ident = platform.Identity(email=email, first_name=first, last_name=last)
            pdb.add(ident)
            pdb.flush()
        legal_entity = pdb.scalar(select(platform.LegalEntity).where(platform.LegalEntity.slug == slug))
        pdb.add(platform.Membership(identity_id=ident.id, legal_entity_id=legal_entity.id, role=role))
        # On the business's organization team too (Kira: an employee); admins as organization admins.
        if legal_entity.organization_id and platform.employee_for(pdb, legal_entity.organization_id, ident.id) is None:
            pdb.add(platform.Employee(organization_id=legal_entity.organization_id, identity_id=ident.id, email=email, given_name=ident.first_name,
                                      family_name=ident.last_name, role="admin" if role == "admin" else "readonly", status="active"))
        pdb.commit()


def sign_in(c: TestClient, email: str) -> dict:
    """Continue with Email, then open the link from the email."""
    r = c.post("/api/auth/link", json={"email": email, "purpose": "login"})
    assert r.status_code == 200, r.text
    v = c.post("/api/auth/link/verify", json={"token": link_token(email)})
    assert v.status_code == 200, v.text
    return v.json()


@pytest.fixture()
def anonymous():
    """A browser with no session."""
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def client(anonymous):
    """Signed in as an admin of the test business."""
    add_member(ADMIN["email"], ADMIN["name"], "admin")
    sign_in(anonymous, ADMIN["email"])
    return anonymous


@pytest.fixture()
def member(client):
    """A separate browser signed in as a member; `client` remains the admin."""
    assert client.post("/api/users", json={**MEMBER, "role": "member"}).status_code == 200
    with TestClient(app) as c:
        sign_in(c, MEMBER["email"])
        yield c
