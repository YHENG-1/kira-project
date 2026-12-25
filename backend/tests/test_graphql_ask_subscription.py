"""Ask Kira runs as a GraphQL subscription over a WebSocket, streaming its progress."""
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from backend.app.graphql_schema import KIRA_AI_AUTHOR_ID
from backend.app.main import app

from .gqlhelp import ASK_ASSISTANT, ask, gql, subscribe


def test_a_question_is_answered_as_a_stream_of_events(client):
    asked, running, answered, with_entities, done = ask(client, "What is my cash balance?")

    # 1. The question comes back first, as a comment by whoever asked it.
    me = client.get("/api/auth/status").json()["user"]["id"]
    assert asked["kind"] == "Update" and asked["comment"]["text"] == "What is my cash balance?"
    assert asked["comment"]["authorId"] == str(me) and asked["work"] is None and asked["content"] == [] and asked["entities"] is None
    # 2. Then Kira's reply, still empty, with its work running.
    assert running["comment"]["authorId"] == KIRA_AI_AUTHOR_ID and running["comment"]["text"] == ""
    assert running["work"]["status"] == "Running" and running["work"]["steps"] == [{"sequence": 1, "text": "Loading accounting guidance"}]
    assert running["work"]["commentId"] == running["comment"]["id"]
    # 3. Then the reply filled in, with how long it took.
    assert answered["kind"] == "Update" and answered["work"]["status"] == "Completed" and answered["work"]["durationMs"] >= 0
    assert answered["comment"]["id"] == running["comment"]["id"] and "bank accounts" in answered["comment"]["text"]
    assert answered["content"][0]["__typename"] == "TextBlock" and answered["suggestions"]
    assert answered["summary"]["answer"] == answered["comment"]["text"] and answered["entities"] is None
    # 4. Then the things the answer refers to.
    assert with_entities["entities"]["__typename"] == "ObjectEntities" and with_entities["entities"]["categories"]
    assert with_entities["content"] == answered["content"]
    # 5. And a closing event.
    assert done["kind"] == "Complete" and done["work"]["status"] == "Completed" and done["content"] == []
    assert len({e["threadId"] for e in (asked, running, answered, with_entities, done)}) == 1


def test_entities_and_blocks_can_be_left_out(client):
    events = ask(client, "What is our runway?", includeEntities=False, supportsContentBlocks=False)
    assert [e["kind"] for e in events] == ["Update", "Update", "Update", "Complete"]
    assert all(e["entities"] is None and e["content"] == [] for e in events)
    assert "runway" in events[2]["comment"]["text"].lower()


def test_a_follow_up_stays_on_the_same_thread(client):
    thread = ask(client, "What is our burn?")[0]["threadId"]
    again = ask(client, "And our runway?", threadId=thread)
    assert {e["threadId"] for e in again} == {thread}


def test_answering_a_question_block_says_so_in_the_work_step(client):
    answer = [{"questionId": "q-review-queue", "choiceId": "inspect_needs_review", "answer": "Review individually in Ledger"}]
    events = ask(client, "Review individually in Ledger", qaResponses=answer)
    assert events[1]["work"]["steps"][0]["text"] == "Applying your answer"
    assert any(b["__typename"] == "QAResponseBlock" for b in events[2]["content"])


def test_the_websocket_refuses_anyone_not_signed_in(client):
    with TestClient(app) as stranger:
        with pytest.raises(WebSocketDisconnect):
            with stranger.websocket_connect("/api/graphql", subprotocols=["graphql-transport-ws"]) as ws:
                ws.send_json({"type": "connection_init"})
                ws.receive_json()


def test_the_websocket_refuses_pages_from_other_sites(client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            "/api/graphql", subprotocols=["graphql-transport-ws"], headers={"origin": "https://elsewhere.example"}
        ) as ws:
            ws.send_json({"type": "connection_init"})
            ws.receive_json()


def test_writes_over_the_websocket_keep_their_permission_checks(member):
    """Any operation can travel over the socket, so it must know who is asking, as a POST does."""
    messages = subscribe(member, 'mutation { reopen_periods(months: ["2026-01"]) { key } }')
    first = messages[0]
    errors = first["payload"] if first["type"] == "error" else first["payload"].get("errors")
    assert errors and "admin" in errors[0]["message"].lower()


def test_a_socket_stops_working_once_its_owner_signs_out(client):
    with client.websocket_connect("/api/graphql", subprotocols=["graphql-transport-ws"]) as ws:
        ws.send_json({"type": "connection_init"})
        assert ws.receive_json() == {"type": "connection_ack"}
        assert client.post("/api/auth/logout").status_code == 200

        question = {"thread": {"messages": [{"text": "What is my cash balance?"}]}}
        ws.send_json({"id": "1", "type": "subscribe", "payload": {"query": ASK_ASSISTANT, "variables": question}})
        refused = ws.receive_json()
        errors = refused["payload"] if refused["type"] == "error" else refused["payload"].get("errors")
        assert errors[0]["message"] == "Please sign in." and not (refused["payload"].get("data") if refused["type"] == "next" else None)

        ws.send_json({"id": "2", "type": "subscribe", "payload": {"query": "{ categories { id name } }"}})
        while True:
            refused = ws.receive_json()
            if refused.get("id") == "2":
                break
        errors = refused["payload"] if refused["type"] == "error" else refused["payload"].get("errors")
        assert errors[0]["message"] == "Please sign in."


def test_asking_is_not_a_mutation(client):
    assert "askAssistant" in gql(client, "mutation { askAssistant { kind } }").message


def test_an_answer_can_be_stopped_and_the_socket_carries_on(client):
    with client.websocket_connect("/api/graphql", subprotocols=["graphql-transport-ws"]) as ws:
        ws.send_json({"type": "connection_init"})
        assert ws.receive_json() == {"type": "connection_ack"}
        question = {"thread": {"messages": [{"text": "What is my cash balance?"}]}}
        ws.send_json({"id": "1", "type": "subscribe", "payload": {"query": ASK_ASSISTANT, "variables": question}})
        assert ws.receive_json()["payload"]["data"]["askAssistant"]["comment"]["text"] == "What is my cash balance?"
        # Stop Answering: the browser tells the server to drop the stream.
        ws.send_json({"id": "1", "type": "complete"})

        ws.send_json({"id": "2", "type": "subscribe", "payload": {"query": ASK_ASSISTANT, "variables": question}})
        later = []
        while True:
            m = ws.receive_json()
            if m.get("id") != "2":
                continue  # anything still in flight for the stopped one
            later.append(m)
            if m["type"] == "complete":
                break
        assert [m["type"] for m in later] == ["next"] * 5 + ["complete"]
