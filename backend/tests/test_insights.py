"""Kira' "Did you know?" sentences (ListInsights, ruleType Delta) are rule-based: the change from the bucket before,
then its drivers — one subcategory, one party, or up to four "notable changes"."""
from datetime import date

from backend.app.db import SessionLocal
from backend.app.reports import insights


def _text(parts):
    out = []
    for p in parts:
        if "text" in p:
            out.append(p["text"])
        elif p["kind"] == "pct":
            out.append(f"{p['value']}%")
        elif p["kind"] == "money":
            out.append(f"${p['value']}")
        else:
            out.append(p["name"])
    return "".join(out)


def test_insight_sentences_follow_kira_templates():
    with SessionLocal() as db:
        for scene, verb in (("revenue", "You earned "), ("expenses", "You spent ")):
            got = insights(db, scene, date(2026, 10, 1), date(2026, 10, 31), date(2026, 9, 1), date(2026, 9, 30), "October", "month")
            assert 0 < len(got) <= 5
            for s in got:
                t = _text(s["parts"])
                assert t.startswith(verb) and " in October compared to the prior month" in t and t.endswith(".")
                assert (" more " in t) or (" less " in t)
                goods = [p["good"] for p in s["parts"] if p.get("kind") in ("pct", "money")]
                assert goods and all(isinstance(g, bool) for g in goods)
            # Sentences with drivers come first, like Kira' globalScore.
            first = _text(got[0]["parts"])
            assert "Notable changes include" in first or " due to a " in first or len(got) == 1


def test_cost_of_revenue_suppliers_and_row_counts():
    """Kira' Cost of Revenue → Suppliers counts only cost-of-revenue spend; list rows show "N TRANSACTIONS"."""
    from backend.app.models import Account
    from backend.app.reports import party_activity, scene_counts
    from sqlalchemy import select

    with SessionLocal() as db:
        cogs_ids = {a.id for a in db.scalars(select(Account).where(Account.type == "expense", Account.subtype == "cogs"))}
        sup = party_activity(db, "supplier", date(2025, 12, 1), date(2026, 11, 30))
        ven = party_activity(db, "vendor", date(2025, 12, 1), date(2026, 11, 30))
        assert sum(r["total"] for r in sup["rows"]) <= sum(r["total"] for r in ven["rows"])
        assert all("category" in r for r in sup["rows"])
        counts = scene_counts(db, "cogs", date(2025, 12, 1), date(2026, 11, 30))
        assert set(int(k) for k in counts["accounts"]) <= cogs_ids
        assert all(v > 0 for v in counts["accounts"].values())


def test_books_span_is_first_and_latest_entry():
    """Kira' readLegalEntityMetadata (firstTransactionTimestamp / latestTransactionTimestamp): All Time runs between
    the years of the books' first and latest entries."""
    from sqlalchemy import func, select

    from backend.app.main import get_books_span
    from backend.app.models import JournalEntry

    with SessionLocal() as db:
        got = get_books_span(db)
        first, latest = db.execute(select(func.min(JournalEntry.date), func.max(JournalEntry.date))).one()
        assert got == {"first": first.isoformat(), "latest": latest.isoformat()}
        assert got["first"] <= got["latest"]
