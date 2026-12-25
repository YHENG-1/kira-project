"""Every business's books and the platform database are memory-mapped (Kira' memory-mapped flat files)."""
from sqlalchemy import text

from backend.app import db, platform


def test_books_and_platform_are_memory_mapped(tmp_path):
    for engine in (db.engine, platform.engine, db._make_engine(f"sqlite:///{(tmp_path / 'kira-test-mmap.db').as_posix()}")):
        with engine.connect() as c:
            assert c.execute(text("PRAGMA mmap_size")).scalar() == db.MMAP_BYTES > 0
