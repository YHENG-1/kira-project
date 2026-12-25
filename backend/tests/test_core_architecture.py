"""Tests for the Kira-aligned GraphQL, ObjectEntities, AssistantBlock, QualityChecks, Insights, and ReconciliationFlags architecture."""
from .gqlhelp import via_graphql



def test_ask_endpoint_returns_both_kira_and_kira_assistant_block_schema(client):
    res = via_graphql(client, "post", "/api/ask", json={"question": "What is our cash runway and burn?"})
    assert res.status_code == 200, res.text
    body = res.json()
    # Backwards-compatible Kira fields
    assert "answer" in body and isinstance(body["answer"], str)
    assert "suggestions" in body and isinstance(body["suggestions"], list)
    # Kira AssistantTurn fields
    assert "threadId" in body
    assert "content" in body and isinstance(body["content"], list) and len(body["content"]) >= 1
    assert body["content"][0]["__typename"] == "TextBlock"
    assert "entities" in body and body["entities"]["__typename"] == "ObjectEntities"
    assert len(body["entities"]["categories"]) > 0
    assert "comment" in body and body["comment"]["authorId"] == "d4f26d49-d957-4b48-9a28-9e4199c13151"


def test_graphql_ask_assistant_and_interactive_question_block(client):
    res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "AskAssistant",
            "query": "mutation AskAssistant { askAssistant { threadId content { __typename } entities { __typename } } }",
            "variables": {
                "question": "Check the review queue and pending transactions",
            },
        },
    )
    assert res.status_code == 200, res.text
    payload = res.json()
    assert "errors" not in payload
    turn = payload["data"]["askAssistant"]
    assert turn["threadId"]
    block_types = [b["__typename"] for b in turn["content"]]
    assert "TextBlock" in block_types
    assert "QuestionBlock" in block_types
    q_block = next(b for b in turn["content"] if b["__typename"] == "QuestionBlock")
    assert q_block["choices"][0]["id"] == "approve_needs_review"

    # Follow up with QAPairInput approval
    res2 = client.post(
        "/api/kira-operations",
        json={
            "operationName": "AskAssistant",
            "query": "mutation AskAssistant { askAssistant { threadId content { __typename } } }",
            "variables": {
                "threadId": turn["threadId"],
                "qaResponses": [
                    {
                        "questionId": q_block["id"],
                        "choiceId": "inspect_needs_review",
                        "question": q_block["prompt"],
                        "answer": "Review individually in Ledger",
                    }
                ],
            },
        },
    )
    assert res2.status_code == 200, res2.text
    turn2 = res2.json()["data"]["askAssistant"]
    qa_blocks = [b for b in turn2["content"] if b["__typename"] == "QAResponseBlock"]
    assert len(qa_blocks) == 1
    assert qa_blocks[0]["responses"][0]["answer"] == "Review individually in Ledger"


def test_graphql_list_and_mutate_categories(client):
    res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "ListCategories",
            "query": "query ListCategories { listCategories { categories { category { id name code type subtype categoryState } } } }",
            "variables": {},
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()["data"]
    cats = data["listCategories"]["categories"]
    assert len(cats) > 10
    assert all("categoryState" in c["category"] for c in cats)

    # Create a new category via GraphQL CreateCategory
    create_res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "CreateCategory",
            "query": "mutation CreateCategory { createCategory { category { id name code type subtype icon } } }",
            "variables": {
                "name": "AI Infrastructure",
                "type": "expense",
                "subtype": "opex",
                "icon": "Stars01",
            },
        },
    )
    assert create_res.status_code == 200, create_res.text
    created = create_res.json()["data"]["createCategory"]["category"]
    assert created["name"] == "AI Infrastructure"
    assert created["icon"] == "Stars01"

    # Update category via GraphQL UpdateCategory
    upd_res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "UpdateCategory",
            "query": "mutation UpdateCategory { updateCategory { category { id name description } } }",
            "variables": {
                "id": created["id"],
                "name": "AI Compute & Models",
                "description": "GPU clusters and LLM APIs",
            },
        },
    )
    assert upd_res.status_code == 200, upd_res.text
    updated = upd_res.json()["data"]["updateCategory"]["category"]
    assert updated["name"] == "AI Compute & Models"
    assert updated["description"] == "GPU clusters and LLM APIs"


def test_graphql_quality_checks_and_dry_run(client):
    res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "ListQualityCheckGroups",
            "query": "query ListQualityCheckGroups { listQualityCheckGroups { groups { name checks { id name instruction { id userInstruction } } } } }",
            "variables": {},
        },
    )
    assert res.status_code == 200, res.text
    groups = res.json()["data"]["listQualityCheckGroups"]["groups"]
    assert len(groups) >= 1
    first_check = groups[0]["checks"][0]

    # Draft quality check instruction with @-tagged entity
    draft_res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "DraftQualityCheckInstruction",
            "query": "mutation DraftQualityCheckInstruction { draftQualityCheckInstruction { instruction { id userInstruction userInstructionTags { kind id } } } }",
            "variables": {
                "checkId": first_check["id"],
                "userInstruction": 'Flag any <kira-entity data-id="1" data-decorator="Category">Software & SaaS</kira-entity> bill over $2,500',
            },
        },
    )
    assert draft_res.status_code == 200, draft_res.text
    draft = draft_res.json()["data"]["draftQualityCheckInstruction"]
    assert "Flag any" in draft["instruction"]["userInstruction"]
    assert draft["instruction"]["userInstructionTags"] == [
        {"__typename": "ObjectIdentifier", "kind": "Category", "id": "1"}
    ]

    # Trigger dry run
    dry_res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "TriggerQualityCheckDryRun",
            "query": "mutation TriggerQualityCheckDryRun { triggerQualityCheckDryRun { checkId status evaluatedCount flaggedCount } }",
            "variables": {"checkId": first_check["id"]},
        },
    )
    assert dry_res.status_code == 200, dry_res.text
    dry = dry_res.json()["data"]["triggerQualityCheckDryRun"]
    assert dry["status"] == "Completed"
    assert dry["evaluatedCount"] >= 0


def test_graphql_insights_reconciliation_flags_and_flexible_statement(client):
    # ListInsights
    ins_res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "ListInsights",
            "query": "query ListInsights { listInsights { insights { subjectId sentence ruleType } } }",
            "variables": {},
        },
    )
    assert ins_res.status_code == 200, ins_res.text
    insights = ins_res.json()["data"]["listInsights"]["insights"]
    assert isinstance(insights, list) and len(insights) >= 1
    assert insights[0]["ruleType"] == "PeriodOverPeriodVariance"

    # ListReconciliationFlags
    flags_res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "ListReconciliationFlags",
            "query": "query ListReconciliationFlags { listReconciliationFlags { flags { flagId flagType } } }",
            "variables": {},
        },
    )
    assert flags_res.status_code == 200, flags_res.text
    rf = flags_res.json()["data"]["listReconciliationFlags"]
    assert "flags" in rf and isinstance(rf["flags"], list)

    # ReadFlexibleStatement
    stmt_res = client.post(
        "/api/kira-operations",
        json={
            "operationName": "ReadFlexibleStatement",
            "query": "query ReadFlexibleStatement { readFlexibleStatement { statement insights { subjectId } } }",
            "variables": {"statementKind": "ProfitAndLoss"},
        },
    )
    assert stmt_res.status_code == 200, stmt_res.text
    stmt = stmt_res.json()["data"]["readFlexibleStatement"]
    assert "blocks" in stmt["statement"]


def test_rest_entities_quality_checks_and_reconciliation_flags(client):
    ent = via_graphql(client, "get", "/api/entities").json()
    assert ent["__typename"] == "ObjectEntities"
    assert len(ent["categories"]) > 0

    qc = client.get("/api/quality-checks").json()
    assert "groups" in qc and len(qc["groups"]) > 0

    rf = client.get("/api/reconciliation-flags").json()
    assert isinstance(rf, list) and len(rf) >= 1
    assert rf[0]["__typename"] == "ReconciliationFlag"


def test_reconciliation_period_stats_counts_drafts_and_finalized(client):
    res = client.post("/api/kira-operations", json={"operationName": "ReadReconciliationPeriodStats", "query": "query ReadReconciliationPeriodStats { x }"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert "errors" not in body, body
    stats = body["data"]["readReconciliationPeriodStats"]
    assert stats["totalCategories"] >= 1
    assert stats["drafts"] >= 0 and stats["finalized"] >= 0 and stats["notStarted"] >= 0


def test_kira_parity_endpoints_policies_parties_catalog_budgets_audit(client):
    # 1. Quality checks toggle, save instruction, dry-run, and reset
    qc = client.get("/api/quality-checks").json()
    check_id = qc["groups"][0]["checks"][0]["id"]

    toggle_res = client.patch(f"/api/quality-checks/{check_id}", json={"enabled": False})
    assert toggle_res.status_code == 200
    assert toggle_res.json()["enabled"] is False

    instr_res = client.post(
        f"/api/quality-checks/{check_id}/instructions",
        json={"userInstruction": "Flag any @Software & SaaS charge > $1,000"},
    )
    assert instr_res.status_code == 200
    assert "Software & SaaS" in instr_res.json()["instruction"]["userInstruction"]

    dry_res = client.post(f"/api/quality-checks/{check_id}/dry-run")
    assert dry_res.status_code == 200
    dry_body = dry_res.json()
    assert dry_body["status"] == "Completed"
    assert isinstance(dry_body.get("summaryBullets"), list)

    reset_res = client.post(f"/api/quality-checks/{check_id}/reset")
    assert reset_res.status_code == 200

    # 2. Reconciliation flags resolve/dismiss
    flags = client.get("/api/reconciliation-flags").json()
    assert len(flags) >= 1
    flag_id = flags[0]["flagId"]
    res_flag = client.post(f"/api/reconciliation-flags/{flag_id}/resolve", json={"status": "resolved"})
    assert res_flag.status_code == 200
    assert res_flag.json()["status"] == "resolved"

    # 3. Parties merge candidates, 1099 readiness, request W-9, create party
    mc = client.get("/api/parties/merge-candidates?kind=vendor")
    assert mc.status_code == 200
    assert isinstance(mc.json(), list)

    r1099 = client.get("/api/parties/1099-readiness")
    assert r1099.status_code == 200
    r1099_body = r1099.json()
    rows_1099 = r1099_body["items"] if isinstance(r1099_body, dict) else r1099_body
    assert isinstance(rows_1099, list) and len(rows_1099) >= 1

    w9_res = client.post(f"/api/parties/{rows_1099[0]['partyId']}/request-w9")
    assert w9_res.status_code == 200
    assert w9_res.json()["w9Status"] == "awaiting"

    new_party = client.post("/api/parties", json={"name": "Anthropic PBC", "kind": "vendor"})
    assert new_party.status_code == 200
    assert new_party.json()["name"] == "Anthropic PBC"

    # 4. Insights, Budgets, Audit Log, Products & Services, Discounts
    ins = client.get("/api/insights")
    assert ins.status_code == 200
    assert len(ins.json()) >= 1

    budgets = client.get("/api/budgets")
    assert budgets.status_code == 200
    assert len(budgets.json()) >= 1
    created_budget = client.post("/api/budgets", json={"name": "Q4 Stretch Plan", "fiscalYear": 2026})
    assert created_budget.status_code == 200
    assert created_budget.json()["name"] == "Q4 Stretch Plan"

    audit = client.get("/api/audit-log")
    assert audit.status_code == 200
    assert len(audit.json()) >= 1

    prods = client.get("/api/products-services")
    assert prods.status_code == 200
    assert len(prods.json()) >= 1
    new_prod = client.post(
        "/api/products-services",
        json={"name": "AI Bookkeeping Add-on", "group": "SaaS", "unitPrice": 299},
    )
    assert new_prod.status_code == 200
    assert new_prod.json()["name"] == "AI Bookkeeping Add-on"

    discs = client.get("/api/discounts")
    assert discs.status_code == 200
    assert len(discs.json()) >= 1
    new_disc = client.post(
        "/api/discounts",
        json={"name": "Startup Partner 20%", "discountType": "percentage", "rate": 20},
    )
    assert new_disc.status_code == 200
    assert new_disc.json()["name"] == "Startup Partner 20%"

