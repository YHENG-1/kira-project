"""Comprehensive tests for all 6 stages of Kira's Kira-compatible AGL AI Pipeline."""
from __future__ import annotations

import io
from datetime import date

import pymupdf
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import func, select

from backend.app import bill_upload, review_checks as rc
from backend.app.ai import assistant, bill_reader, categorizer, insights, knowledge, llm, normalize
from backend.app.ai.ml_classifier import CLASSIFIER
from backend.app.ai.vector import INDEX
from backend.app.db import SessionLocal
from backend.app.ledger import post_transaction
from backend.app.main import app
from backend.app.models import Account, Party, PeriodLock, Transaction, TransactionEmbedding

from .conftest import TODAY
from .gqlhelp import gql


def _make_pdf(lines: list[tuple[str, float, float, float]]) -> bytes:
    """Create a tiny valid PDF with positioned text spans: (text, x, y, fontsize)."""
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    for text, x, y, size in lines:
        page.insert_text((x, y), text, fontsize=size)
    data = doc.tobytes()
    doc.close()
    return data


def test_stage1_dense_vectors_ml_classifier_and_multicandidate_ensemble(client):
    with SessionLocal() as db:
        status = categorizer.pipeline_status(db)
        assert status["stages"]["categorization"]["vector_index"]["dense_dims"] >= 2
        assert status["stages"]["categorization"]["vector_index"]["backend"].startswith("local:svd-dense-")
        assert status["stages"]["categorization"]["ml_classifier"]["ready"] is True
        assert status["stages"]["categorization"]["ml_classifier"]["local_samples"] >= 6

        # Persistent float32 dense embeddings stored in SQLite
        emb_count = db.scalar(select(func.count(TransactionEmbedding.text_hash)))
        assert emb_count > 0

        # ML classifier returns calibrated top-k probabilities
        bank = db.scalar(select(Account).where(Account.subtype == "bank"))
        preds = CLASSIFIER.predict_topk("AMAZON WEB SERVICES CLOUD", -15000, is_card=False, when=TODAY, top_n=3)
        assert len(preds) >= 1 and 0.0 < preds[0][1] <= 1.0

        # Categorizer returns top alternatives & respects merchant graph
        sugg = categorizer.categorize(db, "STRIPE* ANTHROPIC CLAUDE.AI PRO", -2000, bank.id, use_llm=False, when=TODAY)
        assert sugg.account_id is not None and sugg.confidence >= 0.80
        assert sugg.party is not None and sugg.party.name == "Anthropic"
        assert len(sugg.alternatives) >= 1

        # Amount-bucket party memory separates small consumables from large capital spend
        for lock in db.scalars(select(PeriodLock)).all():
            db.delete(lock)
        supplies = db.scalar(select(Account).where(Account.code == "6600"))
        equip = db.scalar(select(Account).where(Account.code == "1500"))
        if supplies and equip:
            p = categorizer.get_or_create_party(db, "Kira Bucket Vendor", "vendor")
            for amt_c, acc in ((-3500, supplies), (-4200, supplies), (-250000, equip), (-310000, equip)):
                t = Transaction(
                    date=date(2026, 11, 2), raw_description="KIRA BUCKET VENDOR", description="Kira Bucket Vendor",
                    amount_cents=amt_c, source_account_id=bank.id, category_account_id=acc.id, party_id=p.id, status="confirmed",
                )
                db.add(t)
                db.flush()
                post_transaction(db, t)
            small_s = categorizer.categorize(db, "KIRA BUCKET VENDOR #10", -4000, bank.id, use_llm=False)
            large_s = categorizer.categorize(db, "KIRA BUCKET VENDOR #11", -280000, bank.id, use_llm=False)
            assert small_s.account_id == supplies.id
            assert large_s.account_id == equip.id
        db.rollback()


def test_stage2_merchant_graph_rails_and_fuzzy_entity_resolution(client):
    assert len(knowledge.MERCHANT_GRAPH) >= 150
    node = knowledge.lookup_rich("STRIPE* SUPABASE PRO PLAN")
    assert node is not None and node.canonical_name == "Supabase" and node.domain == "supabase.com"

    assert normalize.detect_rail("SQ *BLUE BOTTLE 0231 SF CA") == "Square"
    assert normalize.detect_rail("INCOMING WIRE ACME CORP") == "Wire"
    assert normalize.detect_rail("FPX PAYMENT TENAGA NASIONAL") == "FPX/DuitNow"
    assert normalize.detect_rail("ACH DEBIT GUSTO NET") == "ACH"

    with SessionLocal() as db:
        existing = categorizer.get_or_create_party(db, "Blue Bottle Coffee", "vendor")
        db.flush()
        resolved, score, method = normalize.resolve_party(db, "SQ *BLUE BOTTLE COFFEE #412 OAKLAND CA", sign=-1)
        assert resolved is not None and resolved.id == existing.id and score >= 0.84
        # Also resolves minor naming variant for custom ledger vendor
        custom = categorizer.get_or_create_party(db, "Meridian Precision Robotics", "vendor")
        db.flush()
        res2, sc2, m2 = normalize.resolve_party(db, "ACH DEBIT MERIDIAN PRECISION ROBOTIC INC 8842 CA", sign=-1)
        assert res2 is not None and res2.id == custom.id and m2 == "fuzzy" and sc2 >= 0.84
        db.rollback()


def test_stage3_document_ai_multicurrency_math_verification_and_bill_ml(client):
    pdf = _make_pdf([
        ("Cloudflare Inc", 50, 60, 20),
        ("Invoice #: CF-2026-991", 50, 95, 11),
        ("PO #: PO-4412", 320, 95, 11),
        ("Invoice Date: Nov 10, 2026", 50, 115, 11),
        ("Terms: Net 30", 320, 115, 11),
        ("Description", 50, 160, 11),
        ("Qty", 300, 160, 11),
        ("Price", 370, 160, 11),
        ("Amount", 460, 160, 11),
        ("Enterprise CDN Plan", 50, 185, 10),
        ("1", 300, 185, 10),
        ("RM 1,000.00", 370, 185, 10),
        ("RM 1,000.00", 460, 185, 10),
        ("Subtotal: RM 1,000.00", 350, 220, 11),
        ("Tax: RM 80.00", 350, 240, 11),
        ("Total Due: RM 1,080.00", 350, 265, 12),
    ])
    found, how = bill_reader.read("cloudflare_inv.pdf", pdf)
    assert how == "text"
    assert found["vendor_name"] == "Cloudflare Inc"
    assert found["currency"] == "MYR"
    assert found["po_number"] == "PO-4412"
    assert found["subtotal"] == 1000.0 and found["tax"] == 80.0 and found["total"] == 1080.0
    assert found["math_verified"] is True
    assert found["field_confidence"]["total"] >= 0.95

    # Pillow image preprocessing smoke test
    img = Image.new("RGB", (120, 80), color=(240, 240, 240))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    cleaned = bill_reader._preprocess_image(buf.getvalue())
    assert cleaned.startswith(b"\x89PNG")

    # Bill upload line categorization uses AGL merchant graph / ML classifier
    with SessionLocal() as db:
        p = categorizer.get_or_create_party(db, "Cloudflare Inc", "vendor")
        acct = bill_upload._guess_account(db, p, "Cloudflare Inc Enterprise CDN Plan")
        assert acct is not None and acct.type == "expense"
        db.rollback()


def test_stage4_agentic_ask_kira_tools_scenarios_and_llm_loop(client, monkeypatch):
    with SessionLocal() as db:
        # 1. What-if hiring & runway simulation
        sim = assistant.answer(db, "Can we afford to hire 2 engineers at $12k/month?", TODAY)
        assert "simulate_runway_scenario" in sim.get("tools_used", [])
        assert len(sim.get("work_steps", [])) >= 1
        assert sim.get("table") and len(sim["table"]["rows"]) == 3

        # 2. Variance driver attribution
        var = assistant.answer(db, "Why did expenses change last month?", TODAY)
        assert "analyze_variance_drivers" in var.get("tools_used", [])
        assert len(var.get("work_steps", [])) >= 1

        # 3. Anomalies, Balance Sheet, Cash Flow, Locked Periods, Review Checks
        for q, expected_tool in [
            ("Any unusual spend or anomalies?", "get_insights_and_anomalies"),
            ("Show our balance sheet", "get_financial_statement"),
            ("What's our cash flow last 3 months?", "get_financial_statement"),
            ("Which periods are locked?", "get_locked_periods"),
            ("What quality checks need attention?", "get_review_checks"),
        ]:
            ans = assistant.answer(db, q, TODAY)
            assert expected_tool in ans.get("tools_used", []), f"Query '{q}' returned {ans}"
            assert ans.get("work_steps")

        # 4. Native OpenAI tool-calling multi-turn loop (mocked HTTPS)
        monkeypatch.setenv("OPENAI_API_KEY", "sk-test-fake")
        monkeypatch.delenv("GEMINI_API_KEY", raising=False)
        calls = {"n": 0}

        def fake_post(url, body, headers, timeout):
            calls["n"] += 1
            if calls["n"] == 1:
                assert "tools" in body and len(body["tools"]) == 12
                return {
                    "choices": [{
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [{
                                "id": "call_1",
                                "type": "function",
                                "function": {"name": "get_dashboard_kpis", "arguments": "{}"},
                            }],
                        }
                    }]
                }
            # Second turn receives the live tool result message and replies
            tool_msgs = [m for m in body["messages"] if m.get("role") == "tool"]
            assert len(tool_msgs) == 1 and "cash" in tool_msgs[0]["content"]
            return {"choices": [{"message": {"role": "assistant", "content": "Live cash verified via tool call."}}]}

        monkeypatch.setattr(llm, "_post", fake_post)
        agentic = assistant.answer(db, "Give me a live executive briefing on our cash position.", TODAY)
        assert agentic["answer"] == "Live cash verified via tool call."
        assert "get_dashboard_kpis" in agentic["tools_used"]
        assert len(agentic["work_steps"]) == 1
        monkeypatch.delenv("OPENAI_API_KEY", raising=False)

    # 5. Live REST endpoints /api/ai/status, /api/ai/activity, and Connect /v1/ai/status
    st = client.get("/api/ai/status")
    assert st.status_code == 200
    body = st.json()
    assert set(body["stages"].keys()) == {"categorization", "entity_resolution", "document_ai", "ask_kira", "insights", "review_checks"}

    act = client.get("/api/ai/activity")
    assert act.status_code == 200 and isinstance(act.json(), list) and len(act.json()) >= 1

    sa = gql(
        client,
        'mutation { create_service_account(input: {name: "AI Status Reader", scopes: ["ledger_read"]}) { key } }',
    ).data["create_service_account"]["key"]
    with TestClient(app) as prog:
        v1_st = prog.get("/v1/ai/status", headers={"Authorization": f"Bearer {sa}"})
        assert v1_st.status_code == 200 and v1_st.json()["stages"]["review_checks"]["total_checks"] == 22


def test_stage5_proactive_insights_creep_churn_and_narrative(client):
    with SessionLocal() as db:
        for lock in db.scalars(select(PeriodLock)).all():
            db.delete(lock)
        bank = db.scalar(select(Account).where(Account.subtype == "bank"))
        saas = db.scalar(select(Account).where(Account.code == "6200"))
        rev = db.scalar(select(Account).where(Account.code == "4000"))

        # Inject a steady recurring vendor ($500 x 3 months) that jumps to $620 (+24% subscription creep)
        creep_v = categorizer.get_or_create_party(db, "Kira Steady SaaS", "vendor")
        for m, amt in ((7, -50000), (8, -50000), (9, -50000), (10, -62000)):
            t = Transaction(
                date=date(2026, m, 5), raw_description="KIRA STEADY SAAS", description="Kira Steady SaaS",
                amount_cents=amt, source_account_id=bank.id, category_account_id=saas.id, party_id=creep_v.id, status="confirmed",
            )
            db.add(t)
            db.flush()
            post_transaction(db, t)

        # Inject a recurring customer who paid $2,000 in Aug & Sep, then $0 in Oct (churn risk)
        churn_c = categorizer.get_or_create_party(db, "Kira Churn Customer", "customer")
        for m in (8, 9):
            t = Transaction(
                date=date(2026, m, 10), raw_description="KIRA CHURN CUSTOMER", description="Kira Churn Customer",
                amount_cents=200000, source_account_id=bank.id, category_account_id=rev.id, party_id=churn_c.id, status="confirmed",
            )
            db.add(t)
            db.flush()
            post_transaction(db, t)

        sigs = insights.insights(db, TODAY)
        kinds = {s["kind"] for s in sigs}
        assert "subscription_creep" in kinds
        assert "churn_risk" in kinds
        assert all("impact_score" in s for s in sigs)

        nar = insights.narrative(db, TODAY)
        assert nar["text"] and nar["signal_count"] == len(sigs)
        db.rollback()


def test_stage6_review_checks_enhanced_nl_compiler_and_suggestions(client):
    with SessionLocal() as db:
        # Natural period + keyword exclusion + merchant alias ("AWS" -> Amazon Web Services)
        d1 = rc.draft(
            db,
            TODAY,
            "missing_receipt",
            "Over the last 2 quarters, flag expenses over $200, ignore AWS, and exclude transactions containing reimbursement",
        )
        assert d1["blocked"] == []
        assert d1["params"]["months"] == 6
        assert d1["params"]["threshold"] == 200.0
        assert "reimbursement" in d1["params"]["exclude_keywords"]
        assert "Amazon Web Services" in d1["params"]["exclude_parties"]

        # Confidence threshold on low_confidence_category
        d2 = rc.draft(db, TODAY, "low_confidence_category", "Flag transactions with confidence below 70% over the last year")
        assert d2["params"]["months"] == 12
        assert d2["params"]["max_confidence"] == 0.70

        # Source account filter
        bank = db.scalar(select(Account).where(Account.subtype == "bank"))
        d3 = rc.draft(db, TODAY, "uncategorized", f"Only check {bank.name}")
        assert bank.name in d3["params"]["only_sources"]

        # Verify keyword filter works in _passes
        dummy_item = {
            "transaction": {"description": "Team reimbursement lunch", "raw_description": "REIMBURSEMENT", "memo": "", "amount": -250.0, "source": bank.name}
        }
        assert rc._passes(rc._Books(db, TODAY), dummy_item, d1["params"]) is False
        db.rollback()
