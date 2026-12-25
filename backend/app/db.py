"""Database engines and sessions.

Kira keeps each legal entity's books (Kira' name for a company) in a database of its own (SQLite by default),
the way Kira keeps a legal entity's books apart. The legal entity a request works on is set once, in
`use_legal_entity`, and every `SessionLocal()` / `get_db` after that opens its database — so the rest of the code
never needs to know there is more than one. People, sign-ins and the list of legal entities live in a separate
platform database (app/platform.py).

KIRA_DB still names the first legal entity's database (the books Kira had before it held several).
"""
from __future__ import annotations

import contextlib
import os
import threading
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Callable

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_DEFAULT = "sqlite:///" + os.path.join(BACKEND_DIR, "kira.db")
DB_URL = os.getenv("KIRA_DB", _DEFAULT)
# Where new legal entities' databases go (one file each).
LEGAL_ENTITY_DIR = os.getenv("KIRA_LEGAL_ENTITY_DIR", os.path.join(BACKEND_DIR, "legal_entities"))


class Base(DeclarativeBase):
    pass


def utcnow() -> datetime:
    """Return the current UTC time as a naive datetime (matching SQLite DateTime storage)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class LegalEntitySession(Session):
    """A session on one business's books. Listeners that guard the books (locked months) attach here,
    so they run for every business but never for the platform database."""

    legal_entity: str = ""


# Memory-mapped books (Kira keeps each legal entity in a memory-mapped flat file): every SQLite connection maps up
# to this many bytes of its file into memory, so reads come straight from the operating system's page cache instead
# of a read() call per page. Writes still go through SQLite's normal journal, so a crash can't corrupt the books.
# KIRA_MMAP_BYTES=0 turns it off.
MMAP_BYTES = int(os.getenv("KIRA_MMAP_BYTES", str(256 * 1024 * 1024)))


def memory_map(engine: Engine) -> Engine:
    """Memory-map an SQLite engine's database file on every new connection (no effect on other databases)."""
    if engine.url.get_backend_name() != "sqlite":
        return engine

    @event.listens_for(engine, "connect")
    def _mmap(dbapi_conn, _record):  # noqa: ANN001
        cur = dbapi_conn.cursor()
        cur.execute(f"PRAGMA mmap_size={max(0, MMAP_BYTES)}")
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA busy_timeout=15000")
        cur.close()

    return engine


def _make_engine(url: str) -> Engine:
    return memory_map(create_engine(url, connect_args={"check_same_thread": False} if url.startswith("sqlite") else {}))


# The first business: the books Kira had before it held several. Its slug is set by the platform at start-up.
DEFAULT_LEGAL_ENTITY = os.getenv("KIRA_DEFAULT_LEGAL_ENTITY", "acme-robotics")
engine = _make_engine(DB_URL)

_lock = threading.Lock()
_engines: dict[str, Engine] = {DEFAULT_LEGAL_ENTITY: engine}
_makers: dict[str, sessionmaker] = {
    DEFAULT_LEGAL_ENTITY: sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, class_=LegalEntitySession)
}
# slug -> database URL, supplied by the platform registry; `prepare` builds a new database's tables on first use.
_resolve: Callable[[str], str | None] = lambda slug: None
_prepare: Callable[[Engine, str], None] = lambda eng, slug: None
_prepared: set[str] = {DEFAULT_LEGAL_ENTITY}

current_legal_entity: ContextVar[str] = ContextVar("kira_legal_entity", default=DEFAULT_LEGAL_ENTITY)


class UnknownLegalEntity(LookupError):
    pass


def configure(resolve: Callable[[str], str | None], prepare: Callable[[Engine, str], None]) -> None:
    global _resolve, _prepare
    _resolve, _prepare = resolve, prepare


def set_default_legal_entity(slug: str) -> None:
    """Rename the first business's slot (the platform knows its real slug once the registry is read)."""
    global DEFAULT_LEGAL_ENTITY
    with _lock:
        if slug == DEFAULT_LEGAL_ENTITY:
            return
        _engines[slug] = _engines.pop(DEFAULT_LEGAL_ENTITY)
        _makers[slug] = _makers.pop(DEFAULT_LEGAL_ENTITY)
        _prepared.discard(DEFAULT_LEGAL_ENTITY)
        _prepared.add(slug)
        DEFAULT_LEGAL_ENTITY = slug
    current_legal_entity.set(slug)


def legal_entity_url(slug: str) -> str:
    return "sqlite:///" + os.path.join(LEGAL_ENTITY_DIR, f"{slug}.db").replace("\\", "/")


def engine_for(slug: str) -> Engine:
    with _lock:
        eng = _engines.get(slug)
    if eng is None:
        url = _resolve(slug)
        if not url:
            raise UnknownLegalEntity(slug)
        if url.startswith("sqlite:///"):
            os.makedirs(os.path.dirname(url[len("sqlite:///"):]) or ".", exist_ok=True)
        eng = _make_engine(url)
        with _lock:
            eng = _engines.setdefault(slug, eng)
            _makers.setdefault(slug, sessionmaker(bind=eng, autoflush=False, expire_on_commit=False, class_=LegalEntitySession))
    if slug not in _prepared:
        with _lock:
            ready = slug in _prepared
        if not ready:
            _prepare(eng, slug)
            with _lock:
                _prepared.add(slug)
    return eng


def session_for(slug: str) -> LegalEntitySession:
    engine_for(slug)
    with _lock:
        maker = _makers[slug]
    s = maker()
    s.legal_entity = slug
    return s


def discard(slug: str) -> None:
    """Close and drop a business's engine so its database is opened (and prepared) afresh — Start over."""
    with _lock:
        eng = _engines.pop(slug, None)
        _makers.pop(slug, None)
        _prepared.discard(slug)
    if eng is not None:
        eng.dispose()


def forget(slug: str) -> None:
    """Close a business's connections (tests swap database files underneath)."""
    with _lock:
        eng = _engines.get(slug)
    if eng is not None:
        eng.dispose()


@contextlib.contextmanager
def use_legal_entity(slug: str):
    """Work on one business's books for the rest of this block (and anything it calls)."""
    token = current_legal_entity.set(slug)
    try:
        yield slug
    finally:
        current_legal_entity.reset(token)


class _SessionFactory:
    """`SessionLocal()` opens a session on the current business's books."""

    def __call__(self) -> LegalEntitySession:
        return session_for(current_legal_entity.get())


SessionLocal = _SessionFactory()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
