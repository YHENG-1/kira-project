"""Shared plumbing for Kira's GraphQL API.

Resolvers reuse the same functions the REST routes used, so the rules (name clashes,
locked months, who can do what) stay in one place. This module turns their plain
dictionaries into typed GraphQL objects and their errors into GraphQL errors.
"""
import dataclasses
import types
import typing

import strawberry
from fastapi import HTTPException
from graphql import GraphQLError
from pydantic import ValidationError
from strawberry.extensions import SchemaExtension
from strawberry.types import Info

from .. import auth, developer, reconcile
from ..db import SessionLocal, session_for
from ..periods import PeriodLockedError, PeriodLockRefused


def rest():
    """The module holding the app's handlers, imported late because it imports this package."""
    from .. import main

    return main


def db_of(info: Info):
    return info.context["db"]


def request_of(info: Info):
    return info.context["request"]


def _coerce(tp, value):
    if value is None:
        return None
    origin = typing.get_origin(tp)
    if origin in (typing.Union, types.UnionType):
        inner = [a for a in typing.get_args(tp) if a is not type(None)]
        return _coerce(inner[0], value) if len(inner) == 1 else value
    if origin is list:
        (inner,) = typing.get_args(tp)
        return [_coerce(inner, v) for v in value]
    if dataclasses.is_dataclass(tp) and isinstance(value, dict):
        return build(tp, value)
    return value


def build(cls, data: dict | None):
    """A GraphQL object of type `cls` from a handler's dictionary; extra keys are ignored."""
    if data is None:
        return None
    hints = typing.get_type_hints(cls)
    return cls(**{f.name: _coerce(hints[f.name], data.get(f.name)) for f in dataclasses.fields(cls)})


def build_list(cls, rows) -> list:
    return [build(cls, r) for r in rows]


def given(value) -> dict:
    """The fields of an input object that the caller actually sent (null counts as sent)."""
    sent = {f.name: getattr(value, f.name) for f in dataclasses.fields(value)}
    return {k: _plain(v) for k, v in sent.items() if v is not strawberry.UNSET}


def _plain(value):
    """Nested input objects (an entry's lines) become dictionaries too."""
    if isinstance(value, list):
        return [_plain(v) for v in value]
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return given(value)
    return value


class DatabaseSession(SchemaExtension):
    """One database session per operation, closed when it finishes."""

    def on_operation(self):
        context = self.execution_context.context
        # The books of the business this request (or WebSocket) works on.
        legal_entity = context.get("legal_entity")
        context["db"] = session_for(legal_entity) if legal_entity else SessionLocal()
        try:
            yield
        finally:
            context["db"].close()


class StillSignedIn(SchemaExtension):
    """A WebSocket stays open long after its sign-in check, so each operation sent over one
    is checked again: signing out, or an expired session, stops it there and then."""

    def resolve(self, _next, root, info: Info, *args, **kwargs):
        connection = info.context["request"]
        if info.path.prev is None and connection.scope["type"] == "websocket":
            user = auth.signed_in_user(connection)
            if not user:
                raise GraphQLError("Please sign in.", extensions={"status": 401})
            connection.state.user = info.context["user"] = user
        return _next(root, info, *args, **kwargs)


class ServiceAccountScopes(SchemaExtension):
    """A request made with a service account's key may only touch what its scopes allow."""

    def resolve(self, _next, root, info: Info, *args, **kwargs):
        user = info.context.get("user")
        # Introspection (__schema, __typename) is how a program learns the API, so it is always allowed.
        if info.path.prev is None and getattr(user, "role", "") == "service" and not info.field_name.startswith("__"):
            needed = developer.scope_needed(info.operation.operation.value, info.field_name)
            if not needed or needed not in user.scopes:
                raise GraphQLError(f"This service account isn't allowed to use {info.field_name}.", extensions={"status": 403})
        return _next(root, info, *args, **kwargs)


class ReadOnlyAccess(SchemaExtension):
    """Kira' Read Only entity role: queries are answered, mutations refused."""

    def resolve(self, _next, root, info: Info, *args, **kwargs):
        user = info.context.get("user")
        if (info.path.prev is None and getattr(user, "role", "") == "associate" and info.operation.operation.value == "mutation"
                and ("comment" in info.field_name.lower() or "share" in info.field_name.lower())):
            raise GraphQLError("Your role on this client can’t comment or share.", extensions={"status": 403})
        if info.path.prev is None and getattr(user, "role", "") == "readonly" and info.operation.operation.value == "mutation":
            raise GraphQLError("You have read-only access to this business.", extensions={"status": 403})
        return _next(root, info, *args, **kwargs)


class HandlerErrors(SchemaExtension):
    """Refusals from the handlers become GraphQL errors that keep their message and status."""

    def resolve(self, _next, root, info: Info, *args, **kwargs):
        try:
            return _next(root, info, *args, **kwargs)
        except HTTPException as e:
            error = GraphQLError(str(e.detail), extensions={"status": e.status_code})
        except PeriodLockedError as e:
            when = getattr(e, "when", None)
            user = info.context.get("user")
            error = GraphQLError(str(e), extensions={"status": 409, "code": "period_locked", "date": when.isoformat() if when else None,
                                                     "can_approve": bool(user is not None and getattr(user, "role", "") == "admin")})
        except (PeriodLockRefused, reconcile.ReconciliationRefused) as e:
            error = GraphQLError(str(e), extensions={"status": 409})
        except ValidationError as e:
            first = e.errors()[0]
            error = GraphQLError(f"{'.'.join(str(p) for p in first['loc'])}: {first['msg']}", extensions={"status": 422})
        # Whatever the handler had started is undone, as when a REST request failed.
        info.context["db"].rollback()
        raise error from None


class KiraSchema(strawberry.Schema):
    def process_errors(self, errors, execution_context=None):
        # Refusals (a taken name, a locked month) are answers, not faults; only log the unexpected.
        unexpected = [e for e in errors if not (e.extensions or {}).get("status")]
        if unexpected:
            super().process_errors(unexpected, execution_context)
