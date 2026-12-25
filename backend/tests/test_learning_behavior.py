"""What one correction teaches, replayed from the Kira Developer Sandbox test of 2026-11-12:
after correcting "KIRA TEST ZEPHYRWOOD ARTISAN KITE SUPPLY 4471", Kira booked the same text and a
different shop worded the same way ("KIRA TEST BRIARCLIFF ARTISAN KITE SUPPLY 5520") to the corrected
category, but not the same shop reworded ("Zephyrwood Artisan Kites - online order 9912")."""
from datetime import date

import pytest
from sqlalchemy import select

from backend.app.ai import categorizer as c
from backend.app.db import SessionLocal
from backend.app.models import Account, PeriodLock


@pytest.fixture(autouse=True)
def _no_ai(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)


def test_a_correction_carries_to_similar_wording_not_to_a_rewording():
    db = SessionLocal()
    try:
        for lock in db.scalars(select(PeriodLock)).all():
            db.delete(lock)
        bank = db.scalars(select(Account).where(Account.subtype == "bank")).first().id
        target = db.scalars(select(Account).where(Account.type == "expense", Account.subtype == "opex")).first()
        day = date(2026, 11, 12)
        first = c.ingest(db, day, "KIRA TEST ZEPHYRWOOD ARTISAN KITE SUPPLY 4471", -4820, bank)
        db.flush()
        c.learn_from_correction(db, first, target.id, first.category_account_id)
        db.flush()

        same = c.ingest(db, day, "KIRA TEST ZEPHYRWOOD ARTISAN KITE SUPPLY 4471", -4820, bank)
        lookalike = c.ingest(db, day, "KIRA TEST BRIARCLIFF ARTISAN KITE SUPPLY 5520", -4820, bank)
        reworded = c.ingest(db, day, "Zephyrwood Artisan Kites - online order 9912", -6150, bank)

        assert same.category_account_id == target.id
        assert lookalike.category_account_id == target.id and lookalike.ai_source == "vector"
        assert reworded.category_account_id != target.id
    finally:
        db.rollback()
        db.close()
