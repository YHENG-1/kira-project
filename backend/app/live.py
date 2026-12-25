"""Live events, pushed to open browsers over the WebSocket at /api/graphql.

Three kinds of event travel this way, each with its own GraphQL subscription:

  workflow events          something Kira does in the background of a request started or
                           finished (reconciling a statement, approving the review queue);
                           every open browser hears these and quietly refreshes
  workflow notifications   the same work, as a sentence worth showing: "Kira reconciled
                           Mercury Checking for October 2026"; sent to everyone but the
                           person who caused it, who can already see the result
  notifications            something addressed to one person, such as a comment assigned
                           to them

Whatever handles a request calls `publish`; each subscription reads its share with `listen`.
Handlers run on worker threads as well as the event loop, so publishing is thread-safe.
"""
import asyncio
import threading
import time
import uuid
from dataclasses import dataclass, field

WORKFLOW_EVENTS = "workflow-events"
WORKFLOW_NOTIFICATIONS = "workflow-notifications"
NOTIFICATIONS = "notifications"

# The books belong to one company; its id is what the frontend calls the legal entity.
LEGAL_ENTITY_ID = "kira-default"


@dataclass(eq=False)
class _Listener:
    topic: str
    user_id: int
    loop: asyncio.AbstractEventLoop
    # User ids are per business, so a listener hears only its own business's events.
    legal_entity: str = ""
    queue: asyncio.Queue = field(default_factory=asyncio.Queue)


_listeners: set[_Listener] = set()
_lock = threading.Lock()


def _legal_entity() -> str:
    from .db import current_legal_entity

    return current_legal_entity.get()


def publish(topic: str, event: dict, *, only_user: int | None = None, except_user: int | None = None) -> None:
    legal_entity = _legal_entity()
    with _lock:
        targets = [
            l
            for l in _listeners
            if l.topic == topic and l.legal_entity == legal_entity and (only_user is None or l.user_id == only_user) and (except_user is None or l.user_id != except_user)
        ]
    for listener in targets:
        try:
            listener.loop.call_soon_threadsafe(listener.queue.put_nowait, event)
        except RuntimeError:
            # That browser's connection is shutting down.
            pass


async def listen(topic: str, user_id: int, legal_entity: str | None = None):
    """Every event published on `topic` for this user (in this business), until the subscription is dropped."""
    listener = _Listener(topic, user_id, asyncio.get_running_loop(), legal_entity=legal_entity or _legal_entity())
    with _lock:
        _listeners.add(listener)
    try:
        while True:
            yield await listener.queue.get()
    finally:
        with _lock:
            _listeners.discard(listener)


def listener_count(topic: str | None = None) -> int:
    with _lock:
        return sum(1 for l in _listeners if topic is None or l.topic == topic)


def _id() -> str:
    return uuid.uuid4().hex


def workflow_event(workflow_id: str, definition: str, kind: str, outcome: str = "") -> None:
    """`kind` is Started, Completed or Failed; `outcome` says how it ended, in a word."""
    publish(
        WORKFLOW_EVENTS,
        {"workflowId": workflow_id, "definitionName": definition, "eventKind": kind, "timestamp": int(time.time()), "businessOutcome": outcome},
    )


class Workflow:
    """One run of some background work, announced as it starts and as it ends.

        with live.Workflow("StatementReconciliation", by=user) as run:
            ...do the work...
            run.finish("Drafted", "Kira reconciled Mercury Checking for October 2026", "/reconciliation/1/2026-10")

    Leaving the block without `finish`, or with an error, reports the run as failed.
    """

    def __init__(self, definition: str, by=None):
        self.id = _id()
        self.definition = definition
        self.by = by
        self.done = False

    def __enter__(self):
        workflow_event(self.id, self.definition, "Started")
        return self

    def finish(self, outcome: str, message: str = "", target: str = "", kind: str = "Success") -> None:
        self.done = True
        workflow_event(self.id, self.definition, "Completed", outcome)
        if message:
            publish(
                WORKFLOW_NOTIFICATIONS,
                {
                    "workflowNotificationID": _id(),
                    "workflowID": self.id,
                    "definitionName": self.definition,
                    "createdAt": int(time.time()),
                    "message": message,
                    "kind": kind,
                    "notificationType": "Toast",
                    "targetAction": target,
                },
                except_user=self.by.id if self.by else None,
            )

    def __exit__(self, error_type, error, traceback):
        if not self.done:
            # A stopped answer cancels whatever was waiting on the work, which is not a refusal.
            stopped = error_type is not None and issubclass(error_type, (asyncio.CancelledError, GeneratorExit))
            workflow_event(self.id, self.definition, "Failed", "Stopped" if stopped else "Refused" if error_type else "")
        return False


def notify(user_id: int, *, event_type: str, name: str, message: str, target: str = "", display_key: str = "") -> None:
    """Something addressed to one person: only their browsers hear it."""
    publish(
        NOTIFICATIONS,
        {
            "id": _id(),
            "legalEntityId": LEGAL_ENTITY_ID,
            "eventType": event_type,
            "name": name,
            "displayKey": display_key,
            "targetAction": target,
            "assetLink": "",
            "status": "Unread",
            "message": message,
            "createdAt": int(time.time()),
        },
        only_user=user_id,
    )
