"""Live subscriptions: what a browser keeps open to hear about changes as they happen.

See app/live.py for what each of the three carries and who hears it. Like the assistant's,
these names are camelCase.
"""
from typing import Annotated, AsyncGenerator

import strawberry
from graphql import GraphQLError
from strawberry.types import Info

from .. import auth, live


@strawberry.type(description="Something addressed to the person signed in, such as a comment assigned to them.")
class WebNotification:
    id: str
    legal_entity_id: str = strawberry.field(name="legalEntityId")
    event_type: str = strawberry.field(name="eventType", description="What happened, e.g. CommentAssigned.")
    name: str = strawberry.field(description="Who it came from.")
    display_key: str = strawberry.field(name="displayKey")
    target_action: str = strawberry.field(name="targetAction", description="The page to open, as a path inside the app.")
    asset_link: str = strawberry.field(name="assetLink")
    status: str
    message: str
    created_at: int = strawberry.field(name="createdAt")


@strawberry.type(description="A piece of background work starting or ending.")
class WorkflowEvent:
    workflow_id: str = strawberry.field(name="workflowId")
    definition_name: str = strawberry.field(name="definitionName", description="Which work, e.g. StatementReconciliation.")
    event_kind: str = strawberry.field(name="eventKind", description="Started, Completed or Failed.")
    timestamp: int
    business_outcome: str = strawberry.field(name="businessOutcome", description="How it ended, in a word; empty until it has.")


@strawberry.type(description="Finished background work, as a sentence worth showing.")
class WorkflowNotification:
    workflow_notification_id: str = strawberry.field(name="workflowNotificationID")
    workflow_id: str = strawberry.field(name="workflowID")
    definition_name: str = strawberry.field(name="definitionName")
    created_at: int = strawberry.field(name="createdAt")
    message: str
    kind: str = strawberry.field(description="Success or Warning.")
    notification_type: str = strawberry.field(name="notificationType")
    target_action: str = strawberry.field(name="targetAction")


async def _events(info: Info, topic: str):
    """This person's share of a topic, for as long as they stay signed in."""
    connection = info.context["request"]
    user = auth.signed_in_user(connection)
    if not user:
        raise GraphQLError("Please sign in.", extensions={"status": 401})
    async for event in live.listen(topic, user.id, info.context.get("legal_entity") or getattr(connection.state, "legal_entity", None)):
        # The stream can outlive the session it was opened under; it ends when that does.
        if not auth.signed_in_user(connection):
            return
        yield event


@strawberry.type
class LiveSubscription:
    @strawberry.subscription(name="notificationCreated")
    async def notification_created(self, info: Info) -> AsyncGenerator[WebNotification, None]:
        async for e in _events(info, live.NOTIFICATIONS):
            yield WebNotification(
                id=e["id"],
                legal_entity_id=e["legalEntityId"],
                event_type=e["eventType"],
                name=e["name"],
                display_key=e["displayKey"],
                target_action=e["targetAction"],
                asset_link=e["assetLink"],
                status=e["status"],
                message=e["message"],
                created_at=e["createdAt"],
            )

    @strawberry.subscription(name="workflowEvents")
    async def workflow_events(
        self, info: Info, legal_entity_id: Annotated[str | None, strawberry.argument(name="legalEntityId")] = None
    ) -> AsyncGenerator[WorkflowEvent, None]:
        async for e in _events(info, live.WORKFLOW_EVENTS):
            yield WorkflowEvent(
                workflow_id=e["workflowId"],
                definition_name=e["definitionName"],
                event_kind=e["eventKind"],
                timestamp=e["timestamp"],
                business_outcome=e["businessOutcome"],
            )

    @strawberry.subscription(name="workflowNotifications")
    async def workflow_notifications(
        self, info: Info, legal_entity_id: Annotated[str | None, strawberry.argument(name="legalEntityID")] = None
    ) -> AsyncGenerator[WorkflowNotification, None]:
        async for e in _events(info, live.WORKFLOW_NOTIFICATIONS):
            yield WorkflowNotification(
                workflow_notification_id=e["workflowNotificationID"],
                workflow_id=e["workflowID"],
                definition_name=e["definitionName"],
                created_at=e["createdAt"],
                message=e["message"],
                kind=e["kind"],
                notification_type=e["notificationType"],
                target_action=e["targetAction"],
            )
