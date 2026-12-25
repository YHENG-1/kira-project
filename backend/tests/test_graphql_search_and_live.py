"""Search as you type, and the live subscriptions a browser keeps open."""
import base64
from contextlib import contextmanager

from backend.app import live

from .gqlhelp import books, cats, gql, via_graphql


def _month_name(key: str) -> str:
    months = "January February March April May June July August September October November December".split()
    return f"{months[int(key[5:]) - 1]} {key[:4]}"

SEARCH = (
    "query SearchTerms($text: String!, $kinds: [String!], $sort: [SearchEntitiesSort!], $limit: Int! = 10) { "
    "searchTerms(text: $text, kinds: $kinds, sort: $sort, limit: $limit) { total tookSecs kindCounts { kind count } "
    "results { score highlights { field term start end } objectId { id kind legalEntityId } } entities } }"
)
SUMMARY = (
    "query SummarizeTransactionsByTime($filter: SummaryFilterInput!, $origin: IntervalOrigin!, $direction: String! = \"Past\") { "
    "dimensionalTransactionSummary(filter: $filter, origin: $origin, direction: $direction, dimensions: [\"Time\"]) { partialData "
    "time { summary { isPeriodBookClosed period { name interval startedAt endedAt } "
    "total { transactionsCount value { iso4217CurrencyCode currencyMultiplier amount } } } } } }"
)
TOP = {"kinds": ["Category", "Party"], "sort": [{"field": "Score", "ascending": False}, {"field": "Date", "ascending": False}]}
TXNS = {"kinds": ["Transaction"], "sort": [{"field": "Date", "ascending": False}]}


def search(client, text, **variables):
    result = gql(client, SEARCH, {"text": text, **variables})
    assert not result.errors, result.message
    return result.data["searchTerms"]


def summary(client, origin, **filter):
    result = gql(client, SUMMARY, {"filter": {"productArea": "All", **filter}, "origin": origin})
    assert not result.errors, result.message
    return [t["summary"] for t in result.data["dimensionalTransactionSummary"]["time"]]


# ---------------------------------------------------------------- search
def test_typing_a_name_finds_categories_and_parties_with_the_whole_word_marked(client):
    found = search(client, "so", **TOP)
    assert found["total"] >= 1 and found["kindCounts"][0]["kind"] in ("Category", "Party")
    names = {c["id"]: c["name"] for c in found["entities"]["categories"]}
    hit = next(h for h in found["results"] if h["objectId"]["kind"] == "Category" and names[h["objectId"]["id"]] == "Software & SaaS")
    # Two letters are enough, and the whole word they begin is what gets marked.
    assert hit["highlights"] == [{"field": "name", "term": "software", "start": 0, "end": 8}]
    assert [h["score"] for h in found["results"]] == sorted((h["score"] for h in found["results"]), reverse=True)


def test_a_match_must_start_a_word_and_be_two_letters_long(client):
    assert search(client, "s", **TOP)["total"] == 0  # one letter matches too much
    assert search(client, "oftware", **TOP)["total"] == 0  # the middle of a word is not a match
    saas = search(client, "saas", **TOP)  # the start of a later word is
    assert saas["results"][0]["highlights"][0]["start"] > 0


def test_a_whole_question_matches_nothing(client):
    assert search(client, "How much did we spend on software last month?", **TOP)["total"] == 0
    assert search(client, "How much did we spend on software last month?", **TXNS)["total"] == 0


def test_transactions_are_found_by_description_party_or_category_newest_first(client):
    party = next(p for p in books.parties(client, "kind=vendor").json() if p["name"])
    word = party["name"].split()[0]
    found = search(client, word, limit=50, **TXNS)
    assert found["total"] >= 1 and found["kindCounts"] == [{"kind": "Transaction", "count": found["total"]}]
    dates = [t["date"] for t in found["entities"]["transactions"]]
    by_id = {t["id"]: t for t in found["entities"]["transactions"]}
    ordered = [by_id[h["objectId"]["id"]]["date"] for h in found["results"]]
    assert ordered == sorted(dates, reverse=True)
    fields = {h2["field"] for h in found["results"] for h2 in h["highlights"]}
    assert fields <= {"description", "party.name", "category.name"} and fields


def test_search_needs_a_sign_in(anonymous):
    assert gql(anonymous, SEARCH, {"text": "soft"}).status == 401


def test_a_category_is_summarized_month_by_month_newest_first(client):
    category = next(c for c in search(client, "software", **TOP)["entities"]["categories"] if c["name"] == "Software & SaaS")
    months = summary(client, {"index": 11, "intervalCount": 12, "interval": "Month", "year": 2026}, categoryId=category["id"])
    assert len(months) == 12 and [m["period"]["name"] for m in months[:2]] == ["November", "October"]
    assert all(m["period"]["interval"] == "Month" and m["period"]["startedAt"] < m["period"]["endedAt"] for m in months)
    assert months[0]["total"]["value"]["iso4217CurrencyCode"] == "USD" and months[0]["total"]["value"]["currencyMultiplier"] == 1_000_000

    # The same figures as the category manager shows for those months.
    monthly = cats.monthly(client).json()
    expected = monthly["values"][category["id"]]
    assert monthly["keys"][-1] == "2026-11"
    got = [round(m["total"]["value"]["amount"] / 1_000_000, 2) for m in reversed(months)]
    assert got == expected and sum(got) > 0
    assert all((m["total"]["transactionsCount"] > 0) == (m["total"]["value"]["amount"] != 0) or m["total"]["transactionsCount"] > 0 for m in months)


def test_a_vendor_is_summarized_as_what_was_spent_with_them(client):
    activity = gql(client, '{ party_activity(kind: "vendor", months: 12) { keys rows { party_id values total } } }').data["party_activity"]
    assert activity["keys"][-1].startswith("2026-11")
    row = next(r for r in activity["rows"] if r["party_id"] and r["total"] > 0)
    months = summary(client, {"index": 11, "intervalCount": 12, "interval": "Month", "year": 2026}, partyId=str(row["party_id"]))
    assert [round(m["total"]["value"]["amount"] / 1_000_000, 2) for m in reversed(months)] == row["values"]


def test_a_summary_of_nothing_is_twelve_empty_months(client):
    months = summary(client, {"index": 11, "intervalCount": 12, "interval": "Month", "year": 2026})
    assert len(months) == 12 and all(m["total"]["value"]["amount"] == 0 and m["total"]["transactionsCount"] == 0 for m in months)


def test_dashboard_spans_for_quarter_and_year_return_pnl_and_party_activity(client):
    for months in (30, 120):
        pnl = gql(client, f'{{ profit_and_loss(months: {months}) {{ keys blocks {{ key rows {{ account_id name total }} }} }} }}').data["profit_and_loss"]
        assert len(pnl["keys"]) == months
        opex = next(b for b in pnl["blocks"] if b["key"] == "opex")
        assert len(opex["rows"]) > 0
        vendors = gql(client, f'{{ party_activity(kind: "vendor", months: {months}) {{ keys rows {{ party_id total }} }} }}').data["party_activity"]
        assert len(vendors["keys"]) == months
        assert any(r["total"] > 0 for r in vendors["rows"])


# ---------------------------------------------------------------- live subscriptions
EVENTS = "subscription($legalEntityId: String) { workflowEvents(legalEntityId: $legalEntityId) { workflowId definitionName eventKind timestamp businessOutcome } }"
NOTICES = "subscription($legalEntityID: String) { workflowNotifications(legalEntityID: $legalEntityID) { workflowNotificationID workflowID definitionName createdAt message kind notificationType targetAction } }"
MINE = "subscription { notificationCreated { id legalEntityId eventType name displayKey targetAction assetLink status message createdAt } }"


@contextmanager
def listening(client, **queries):
    """Opens the socket and starts the given subscriptions; yields a function that waits for
    the next event of one of them."""
    with client.websocket_connect("/api/graphql", subprotocols=["graphql-transport-ws"]) as ws:
        ws.send_json({"type": "connection_init"})
        assert ws.receive_json() == {"type": "connection_ack"}
        for name, query in queries.items():
            ws.send_json({"id": name, "type": "subscribe", "payload": {"query": query, "variables": {"legalEntityId": "kira-default", "legalEntityID": "kira-default"}}})
        # A harmless query after them: its answer means the subscriptions before it are in place.
        ws.send_json({"id": "ready", "type": "subscribe", "payload": {"query": "{ __typename }"}})
        held = []
        while True:
            m = ws.receive_json()
            if m.get("id") == "ready" and m["type"] == "complete":
                break
            held.append(m)

        def next_event(name):
            for i, m in enumerate(held):
                if m.get("id") == name:
                    return next(iter(held.pop(i)["payload"]["data"].values()))
            while True:
                m = ws.receive_json()
                if m.get("id") == name:
                    assert m["type"] == "next", m
                    return next(iter(m["payload"]["data"].values()))
                held.append(m)

        yield next_event


def _statement(client):
    """A bank account with an open month, and a statement for it that matches the books."""
    overview = via_graphql(client, "get", "/api/reconciliations").json()
    row = sorted((r for r in overview["rows"] if r["status"] == "not_started"), key=lambda r: r["month"])[0]
    account = next(a for a in overview["accounts"] if a["id"] == row["account_id"])
    rec = via_graphql(client, "get", f"/api/reconciliations/{account['id']}/{row['month']}").json()
    sign = 1 if account["subtype"] == "bank" else -1
    lines = [l for l in rec["lines"] if l["date"][:7] == row["month"]]
    running = round(rec["ledger"]["closing"] - sign * sum(l["amount"] for l in lines), 2)
    out = ["Date,Description,Amount,Balance"]
    for l in lines:
        running = round(running + sign * l["amount"], 2)
        out.append(f'{l["date"]},"{l["party"]}",{l["amount"]},{running}')
    return account, row["month"], "\n".join(out)


def test_reconciling_a_statement_is_announced_to_everyone_else(client, member):
    account, month, csv_text = _statement(client)
    with listening(member, events=EVENTS, notices=NOTICES) as theirs, listening(client, events=EVENTS, notices=NOTICES, probe=MINE) as mine:
        res = via_graphql(client, "post", f"/api/reconciliations/{account['id']}/{month}/statement", json={"filename": "s.csv", "csv_text": csv_text})
        assert res.status_code == 200, res.text

        # Both browsers hear the work start and finish.
        for hear in (theirs, mine):
            started, finished = hear("events"), hear("events")
            assert (started["definitionName"], started["eventKind"], started["businessOutcome"]) == ("StatementReconciliation", "Started", "")
            assert (finished["eventKind"], finished["workflowId"]) == ("Completed", started["workflowId"])
            assert finished["businessOutcome"] in ("Balanced", "OutOfBalance")

        # The teammate is told in words, with the page to open.
        notice = theirs("notices")
        assert account["name"] in notice["message"] and notice["targetAction"] == f"/reconciliation/{account['id']}/{month}"
        assert notice["workflowID"] == finished["workflowId"] and notice["notificationType"] == "Toast"

        # Finalizing is announced the same way, by name.
        assert finished["businessOutcome"] == "Balanced"
        assert via_graphql(client, "post", f"/api/reconciliations/{account['id']}/{month}/finalize").status_code == 200
        notice = theirs("notices")
        assert notice["message"] == f"Test Admin finalized the {account['name']} reconciliation for {_month_name(month)}."
        assert notice["definitionName"] == "ReconciliationFinalize"

        # The person who did both hears neither sentence: the first notice to reach them is a later one.
        marker = {**notice, "message": "marker", "workflowNotificationID": "marker"}
        live.publish(live.WORKFLOW_NOTIFICATIONS, marker)
        assert mine("notices")["message"] == "marker"


def test_a_refused_statement_is_reported_as_failed(client):
    account, month, _ = _statement(client)
    with listening(client, events=EVENTS) as hear:
        res = via_graphql(client, "post", f"/api/reconciliations/{account['id']}/{month}/statement", json={"filename": "empty.csv", "csv_text": "nothing useful"})
        assert res.status_code != 200
        assert hear("events")["eventKind"] == "Started"
        failed = hear("events")
        assert (failed["eventKind"], failed["businessOutcome"]) == ("Failed", "Refused")


def test_a_comment_assigned_to_someone_reaches_only_them(client, member):
    me = client.get("/api/auth/status").json()["user"]
    them = member.get("/api/auth/status").json()["user"]
    txn = books.transactions(client, "limit=1").json()["items"][0]
    with listening(member, mine=MINE) as theirs, listening(client, mine=MINE, events=EVENTS) as mine:
        q = "mutation($id: Int!, $text: String!, $assignee_id: Int) { comment_on_transaction(id: $id, text: $text, assignee_id: $assignee_id) { ok } }"
        assert not gql(client, q, {"id": txn["id"], "text": "Can you check this one?", "assignee_id": them["id"]}).errors

        note = theirs("mine")
        assert note["eventType"] == "CommentAssigned" and note["name"] == me["name"] and note["message"] == "Can you check this one?"
        assert note["targetAction"] == f"/transactions/{txn['id']}" and note["status"] == "Unread"

        # Assigning to yourself notifies nobody; the next thing I hear is an unrelated workflow.
        assert not gql(client, q, {"id": txn["id"], "text": "Note to self", "assignee_id": me["id"]}).errors
        upload = gql(client, 'mutation($f: String!) { upload_to_vault(filename: "kira-test.txt", file_base64: $f) { id status } }', {"f": base64.b64encode(b"hello").decode()})
        assert not upload.errors
        assert mine("events")["definitionName"] == "DocumentIntake"


def test_a_stream_ends_with_the_session_it_was_opened_under(client, member):
    them = member.get("/api/auth/status").json()["user"]
    txn = books.transactions(client, "limit=1").json()["items"][0]
    q = "mutation($id: Int!, $text: String!, $assignee_id: Int) { comment_on_transaction(id: $id, text: $text, assignee_id: $assignee_id) { ok } }"
    with member.websocket_connect("/api/graphql", subprotocols=["graphql-transport-ws"]) as ws:
        ws.send_json({"type": "connection_init"})
        assert ws.receive_json() == {"type": "connection_ack"}
        ws.send_json({"id": "mine", "type": "subscribe", "payload": {"query": MINE}})
        ws.send_json({"id": "ready", "type": "subscribe", "payload": {"query": "{ __typename }"}})
        while ws.receive_json().get("type") != "complete":
            pass
        assert member.post("/api/auth/logout").status_code == 200
        assert not gql(client, q, {"id": txn["id"], "text": "Are you there?", "assignee_id": them["id"]}).errors
        # Nothing is delivered: the stream just closes.
        assert ws.receive_json() == {"id": "mine", "type": "complete"}
