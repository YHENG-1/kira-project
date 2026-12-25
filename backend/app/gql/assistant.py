"""Ask Kira, as a subscription.

A question is answered as a short stream of events over the WebSocket at /api/graphql:

  1. Update    the question, echoed back as a comment on the thread
  2. Update    Kira's (still empty) reply, with its work marked Running
  3. Update    the reply filled in, work Completed: text, content blocks, suggestions
  4. Update    the same again with the entities the answer refers to
  5. Complete  a closing event

The names here (askAssistant, threadId, durationMs, ...) are camelCase, unlike the rest of
Kira's API, so that this stream has the same shape as the assistant it is modelled on.
"""
import asyncio
import time
import uuid
from typing import Annotated, AsyncGenerator

import strawberry
from graphql import GraphQLError
from sqlalchemy import func, select
from strawberry.scalars import JSON
from strawberry.types import Info

from .. import auth, graphql_schema, live
from ..db import SessionLocal, current_legal_entity
from ..models import Transaction


@strawberry.type
class AssistantWorkStep:
    sequence: int
    text: str


@strawberry.type(description="What Kira is doing, or did, to answer.")
class AssistantWork:
    comment_id: str = strawberry.field(name="commentId", description="The reply this work is producing.")
    duration_ms: int = strawberry.field(name="durationMs")
    status: str = strawberry.field(description="Running or Completed.")
    steps: list[AssistantWorkStep]


@strawberry.type
class AssistantComment:
    id: str
    author_id: str = strawberry.field(name="authorId", description="A user's id, or Kira's.")
    text: str
    timestamp: int
    edited_at: int | None = strawberry.field(name="editedAt", default=None)
    deleted_at: int | None = strawberry.field(name="deletedAt", default=None)


@strawberry.type
class AssistantEvent:
    kind: str = strawberry.field(description="Update while the turn is in progress; Complete for the last one.")
    thread_id: str = strawberry.field(name="threadId")
    work: AssistantWork | None = None
    comment: AssistantComment | None = None
    layout: JSON | None = None
    entities: JSON | None = strawberry.field(default=None, description="The categories, parties and transactions the answer refers to.")
    suggestions: list[str] | None = None
    outputs: JSON = strawberry.field(default_factory=list)
    toast: str = ""
    content: JSON = strawberry.field(default_factory=list, description="The answer as blocks: text, charts, tables, questions.")
    summary: JSON | None = strawberry.field(
        default=None, description="Kira's own plain form of the answer (text, one chart, one table) for screens that don't draw blocks."
    )


@strawberry.input
class AssistantMessage:
    text: str
    author_id: str | None = strawberry.field(name="authorId", default=None, description="Ignored: the author is whoever is signed in.")


@strawberry.input(description="What is being said on the thread now; the last message is the question.")
class AssistantThread:
    messages: list[AssistantMessage]


@strawberry.input(description="The answer to a question block Kira asked.")
class QAPairInput:
    question_id: str | None = strawberry.field(name="questionId", default=None)
    choice_id: str | None = strawberry.field(name="choiceId", default=None)
    custom_text: str | None = strawberry.field(name="customText", default=None)
    question: str | None = None
    answer: str | None = None


def _waiting_for_review(db) -> int:
    return db.scalar(select(func.count(Transaction.id)).where(Transaction.status == "needs_review")) or 0


def _answer(*, approving: bool, **turn) -> tuple[dict, int]:
    """Runs on a worker thread, with a database session of its own.
    Returns the turn, and how many transactions it approved along the way."""
    with SessionLocal() as db:
        before = _waiting_for_review(db) if approving else 0
        result = graphql_schema.build_assistant_turn(db, **turn)
        return result, (before - _waiting_for_review(db)) if approving else 0


def _history(thread_id: str) -> list[dict]:
    """What was said on this thread before, as the assistant expects it."""
    said = []
    for message in graphql_schema._ASSISTANT_THREADS.get(thread_id, {}).get("messages", []):
        if message.get("role") == "User":
            said.append({"role": "user", "content": message.get("text", "")})
        else:
            said.append({"role": "assistant", "content": (message.get("comment") or {}).get("text", "")})
    return said


def _elapsed_ms(started: float) -> int:
    return int((time.monotonic() - started) * 1000)


@strawberry.type
class AssistantSubscription:
    @strawberry.subscription(name="askAssistant", description="One turn of a conversation with Kira, streamed as it is worked out.")
    async def ask_assistant(
        self,
        info: Info,
        view_key: Annotated[JSON | None, strawberry.argument(name="viewKey")] = None,
        thread_id: Annotated[str | None, strawberry.argument(name="threadId")] = None,
        thread: AssistantThread | None = None,
        include_entities: Annotated[bool, strawberry.argument(name="includeEntities")] = True,
        supports_content_blocks: Annotated[bool, strawberry.argument(name="supportsContentBlocks")] = True,
        qa_responses: Annotated[list[QAPairInput] | None, strawberry.argument(name="qaResponses")] = None,
    ) -> AsyncGenerator[AssistantEvent, None]:
        # The socket may have been open a while: make sure whoever opened it is still signed in.
        user = auth.signed_in_user(info.context["request"])
        if not user:
            raise GraphQLError("Please sign in.", extensions={"status": 401})

        # Everything this answer does (on worker threads too) works on the books of this WebSocket's business.
        if info.context.get("legal_entity"):
            current_legal_entity.set(info.context["legal_entity"])
        question = thread.messages[-1].text if thread and thread.messages else ""
        thread_id = thread_id or str(uuid.uuid4())
        answers = [
            {"questionId": a.question_id, "choiceId": a.choice_id, "customText": a.custom_text, "question": a.question, "answer": a.answer}
            for a in (qa_responses or [])
        ]
        approving = any(a["choiceId"] == "approve_needs_review" for a in answers)
        started = time.monotonic()

        asked = AssistantComment(id=str(uuid.uuid4()), author_id=str(user.id), text=question, timestamp=int(time.time()))
        yield AssistantEvent(kind="Update", thread_id=thread_id, comment=asked)

        reply_id = str(uuid.uuid4())
        steps = [AssistantWorkStep(sequence=1, text="Applying your answer" if answers else "Loading accounting guidance")]
        reply = AssistantComment(id=reply_id, author_id=graphql_schema.KIRA_AI_AUTHOR_ID, text="", timestamp=int(time.time()))
        yield AssistantEvent(
            kind="Update",
            thread_id=thread_id,
            comment=reply,
            work=AssistantWork(comment_id=reply_id, duration_ms=_elapsed_ms(started), status="Running", steps=steps),
        )

        # Answering reads the books and may call a language model, so it stays off the event loop.
        ask = dict(question=question, history=_history(thread_id), thread_id=thread_id, view_key=view_key, qa_responses=answers or None)
        if approving:
            with live.Workflow("TransactionReview", by=user) as run:
                turn, approved = await asyncio.to_thread(_answer, approving=True, **ask)
                run.finish(
                    "Approved",
                    f"{user.name} approved {approved} transaction{'' if approved == 1 else 's'} in Needs Review." if approved else "",
                    "/transactions",
                )
        else:
            turn, _ = await asyncio.to_thread(_answer, approving=False, **ask)

        work_labels = turn.get("work_steps") or ["Loading accounting guidance"]
        done_steps = [AssistantWorkStep(sequence=i + 1, text=str(label)) for i, label in enumerate(work_labels)]
        work = AssistantWork(comment_id=reply_id, duration_ms=_elapsed_ms(started), status="Completed", steps=done_steps)
        said = turn.get("comment") or {}
        reply = AssistantComment(
            id=reply_id, author_id=graphql_schema.KIRA_AI_AUTHOR_ID, text=str(said.get("text") or ""), timestamp=int(said.get("timestamp") or time.time())
        )
        answered = dict(
            thread_id=thread_id,
            comment=reply,
            work=work,
            layout=turn.get("layout"),
            suggestions=turn.get("suggestions"),
            content=(turn.get("content") or []) if supports_content_blocks else [],
            summary={k: turn.get(k) for k in ("answer", "chart", "table", "engine", "period")},
        )
        yield AssistantEvent(kind="Update", **answered)
        if include_entities:
            yield AssistantEvent(kind="Update", entities=turn.get("entities"), **answered)
        yield AssistantEvent(kind="Complete", thread_id=thread_id, comment=reply, work=work)
