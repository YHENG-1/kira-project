"""Google for signing in and for sending Kira's emails.

Kira' sign-in page offers "Continue with Google" beside the emailed one-time link. Kira does both with one Google
OAuth client that the person running Kira creates in Google Cloud (APIs & Services → Credentials → OAuth client ID,
type "Web application", redirect URI  <Kira's address>/api/auth/google/callback, e.g.
http://localhost:8000/api/auth/google/callback) and enters on Kira’s own email page (/kira/email, Kira admins only):

  * Continue with Google  (scopes openid email profile): Google confirms the person's email, then Kira signs them in
    — or, for someone new, starts sign-up — exactly as the emailed link does.
  * Send with Gmail        (scope gmail.send): an admin connects one Gmail account once; sign-in links and invitations
    are then sent from it through the Gmail API (users.messages.send). Only the refresh token is kept, in Windows
    Credential Manager like the SMTP password; nothing else from the mailbox is read.

The client secret is kept in Credential Manager too. Nothing here runs until a client is set up.
"""
from __future__ import annotations

import base64
import os
import secrets
import time
import urllib.parse
from email.message import EmailMessage

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import platform
from .platform import Identity, get_platform_db

KEYRING_SERVICE = os.getenv("KIRA_GOOGLE_KEYRING", "kira-google")
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
SIGNIN_SCOPES = "openid email profile"
GMAIL_SCOPES = "openid email https://www.googleapis.com/auth/gmail.send"
STATE_SECONDS = 600

router = APIRouter(prefix="/api")
_states: dict[str, dict] = {}  # one-time OAuth states: purpose, who asked, where to go after
_access: dict[str, tuple[str, float]] = {}  # the Gmail access token and when it expires


# ---------------------------------------------------------------- settings
def _keyring():
    import keyring

    return keyring


def _secret(name: str) -> str:
    env = os.getenv("KIRA_GOOGLE_CLIENT_SECRET") if name == "client_secret" else None
    if env:
        return env
    try:
        return _keyring().get_password(KEYRING_SERVICE, name) or ""
    except Exception:
        return ""


def _set_secret(name: str, value: str) -> None:
    try:
        if value:
            _keyring().set_password(KEYRING_SERVICE, name, value)
        else:
            _keyring().delete_password(KEYRING_SERVICE, name)
    except Exception as e:
        if value:
            raise HTTPException(500, f"Windows couldn't keep the secret: {e}") from e


def client_id(db: Session) -> str:
    return os.getenv("KIRA_GOOGLE_CLIENT_ID") or platform.setting(db, "google_client_id")


def is_ready(db: Session) -> bool:
    """A Google client is set up (so Continue with Google works)."""
    return bool(client_id(db) and _secret("client_secret"))


MAILBOXES = ("onboarding", "notifications")


def _token_key(mailbox: str) -> str:
    return "gmail_refresh_token" if mailbox == "onboarding" else f"gmail_refresh_token:{mailbox}"


def _sender_key(mailbox: str) -> str:
    return "gmail_sender" if mailbox == "onboarding" else f"gmail_sender_{mailbox}"


def gmail_sender(db: Session, mailbox: str = "onboarding") -> str:
    """The Gmail address a mailbox sends from ("" when not connected): onboarding (sign-in links, invitations) or
    notifications."""
    return platform.setting(db, _sender_key(mailbox)) if _secret(_token_key(mailbox)) else ""


def public(db: Session) -> dict:
    return {"client_id": client_id(db), "has_secret": bool(_secret("client_secret")), "ready": is_ready(db), "gmail_sender": gmail_sender(db),
            "gmail_senders": {m: gmail_sender(db, m) for m in MAILBOXES}}


# ---------------------------------------------------------------- sending through Gmail
def _gmail_token(db: Session, mailbox: str = "onboarding") -> str:
    cached = _access.get(f"gmail:{mailbox}")
    if cached and cached[1] > time.time() + 60:
        return cached[0]
    r = httpx.post(TOKEN_URL, data={"client_id": client_id(db), "client_secret": _secret("client_secret"),
                                    "refresh_token": _secret(_token_key(mailbox)), "grant_type": "refresh_token"}, timeout=20)
    if r.status_code != 200:
        raise RuntimeError(f"Google refused the Gmail connection ({r.json().get('error', r.status_code) if r.headers.get('content-type', '').startswith('application/json') else r.status_code}). Kira’s sending mailbox needs to be connected again.")
    data = r.json()
    _access[f"gmail:{mailbox}"] = (data["access_token"], time.time() + int(data.get("expires_in", 3600)))
    return data["access_token"]


def send_with_gmail(db: Session, to: str, subject: str, html_body: str, text_body: str, mailbox: str = "onboarding") -> None:
    from .mailer import build_message

    sender = gmail_sender(db, mailbox)
    msg = build_message(subject, f"Kira <{sender}>", to, text_body, html_body)
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode()
    r = httpx.post(SEND_URL, json={"raw": raw}, headers={"Authorization": f"Bearer {_gmail_token(db, mailbox)}"}, timeout=30)
    if r.status_code >= 300:
        _access.pop(f"gmail:{mailbox}", None)
        try:
            why = r.json().get("error", {}).get("message", "")
        except Exception:
            why = ""
        if r.status_code in (401, 403):
            raise RuntimeError(f"Gmail refused to send ({why or r.status_code}). Kira’s sending mailbox needs to be connected again.")
        raise RuntimeError(f"Gmail didn't send the email to {to}: {why or f'error {r.status_code}'}.")


# ---------------------------------------------------------------- the OAuth dance
def _origin(request: Request) -> str:
    from .auth import _origin as origin

    return origin(request)


def _redirect_uri(request: Request) -> str:
    return f"{_origin(request)}/api/auth/google/callback"


def _new_state(**info) -> str:
    now = time.time()
    for k in [k for k, v in _states.items() if v["at"] < now - STATE_SECONDS]:
        _states.pop(k, None)
    token = secrets.token_urlsafe(24)
    _states[token] = {**info, "at": now}
    return token


def _consent_url(request: Request, db: Session, scopes: str, state: str, login_hint: str = "", offline: bool = False) -> str:
    q = {"client_id": client_id(db), "redirect_uri": _redirect_uri(request), "response_type": "code", "scope": scopes, "state": state}
    if offline:
        # Only the Gmail connection carries earlier grants along; a sign-in asks for name and email alone, so an
        # account that once allowed Gmail sending isn't shown "Manage drafts and send emails" again.
        q.update(access_type="offline", prompt="consent", include_granted_scopes="true")
    else:
        q["prompt"] = "select_account"
    if login_hint:
        q["login_hint"] = login_hint
    return f"{AUTH_URL}?{urllib.parse.urlencode(q)}"


@router.get("/auth/google/start")
def start_google(request: Request, purpose: str = "login", t: str = "", db: Session = Depends(get_platform_db)):
    """Continue with Google (sign in, or sign up for someone new); purpose=invite&t=<token> is Kira'
    "Sign in with Google" on an invitation (RegisterInviteOAuth)."""
    if not is_ready(db):
        back = f"/start/setup?t={urllib.parse.quote(t)}&google=not_configured" if purpose == "invite" else "/login?google=not_configured"
        return RedirectResponse(back, status_code=303)
    if purpose == "invite":
        return RedirectResponse(_consent_url(request, db, SIGNIN_SCOPES, _new_state(purpose="invite", invite=t)), status_code=303)
    return RedirectResponse(_consent_url(request, db, SIGNIN_SCOPES, _new_state(purpose=purpose if purpose in ("signup", "signup_firm") else "login")), status_code=303)


@router.get("/kira/email/gmail/connect")
def connect_gmail(request: Request, mailbox: str = "onboarding", hint: str = "", db: Session = Depends(get_platform_db)):
    """Send with Gmail: an organization admin connects the Gmail account a mailbox sends from — onboarding (sign-in
    links, invitations) or notifications. Google asks which account; `hint` pre-selects one."""
    identity = _kira_admin(db, request)
    if mailbox not in MAILBOXES:
        raise HTTPException(422, "Choose the onboarding or notifications mailbox.")
    if not is_ready(db):
        raise HTTPException(409, "Enter the Google client first.")
    state = _new_state(purpose="gmail", identity=identity.id, mailbox=mailbox)
    return RedirectResponse(_consent_url(request, db, GMAIL_SCOPES, state, login_hint=hint.strip() or identity.email, offline=True), status_code=303)


def _verify_id_token(token: str, audience: str) -> dict:
    from google.auth.transport import requests as g_requests
    from google.oauth2 import id_token

    return id_token.verify_oauth2_token(token, g_requests.Request(), audience)


@router.get("/auth/google/callback")
def google_callback(request: Request, state: str = "", code: str = "", error: str = "", db: Session = Depends(get_platform_db)):
    info = _states.pop(state, None)
    if info is None or info["at"] < time.time() - STATE_SECONDS:
        return RedirectResponse("/login?google=expired", status_code=303)
    back = ("/kira/email" if info["purpose"] == "gmail"
            else f"/start/setup?t={urllib.parse.quote(info.get('invite', ''))}" if info["purpose"] == "invite" else "/login")
    if error or not code:
        return RedirectResponse(f"{back}?google={urllib.parse.quote(error or 'cancelled')}", status_code=303)
    r = httpx.post(TOKEN_URL, data={"code": code, "client_id": client_id(db), "client_secret": _secret("client_secret"),
                                    "redirect_uri": _redirect_uri(request), "grant_type": "authorization_code"}, timeout=20)
    if r.status_code != 200:
        return RedirectResponse(f"{back}?google=token_refused", status_code=303)
    tokens = r.json()
    try:
        claims = _verify_id_token(tokens.get("id_token", ""), client_id(db))
    except Exception:
        return RedirectResponse(f"{back}?google=unverified", status_code=303)
    email = (claims.get("email") or "").lower()
    if not email or not claims.get("email_verified"):
        return RedirectResponse(f"{back}?google=unverified", status_code=303)

    if info["purpose"] == "gmail":
        if not tokens.get("refresh_token"):
            return RedirectResponse(f"{back}?google=no_refresh", status_code=303)
        mailbox = info.get("mailbox") or "onboarding"
        _set_secret(_token_key(mailbox), tokens["refresh_token"])
        platform.set_setting(db, _sender_key(mailbox), email)
        db.commit()
        _access.pop(f"gmail:{mailbox}", None)
        return RedirectResponse(f"{back}?google=connected", status_code=303)

    # Continue with Google: the same as opening an emailed link for this email.
    from .auth import _start_session

    identity = db.scalar(select(Identity).where(Identity.email == email))
    if identity is None:
        identity = Identity(email=email, first_name=(claims.get("given_name") or "")[:80], last_name=(claims.get("family_name") or "")[:80])
        db.add(identity)
        db.flush()
    if info["purpose"] == "invite":
        # The invitation proves who was invited; the Google account accepts it (Kira' RegisterInviteOAuth).
        from .auth import _invitation, join_invitation

        found = _invitation(db, info.get("invite", ""))
        if not found:
            return RedirectResponse(f"{back}&google=invite_invalid", status_code=303)
        if found[0].status != "pending":
            return RedirectResponse(back, status_code=303)
        slug = join_invitation(db, found[0], identity)
        db.commit()
        # Like Confirm on the invitation page: straight to the entity they were invited to (else the organization).
        org = db.get(platform.Organization, found[0].organization_id)
        response = RedirectResponse(f"/@{slug}/home" if slug else f"/organization/@{org.slug}", status_code=303)
        _start_session(db, identity, request, response, slug)
        return response
    rows = platform.memberships(db, identity.id)
    from .auth import landing_path

    response = RedirectResponse(landing_path(db, identity, info.get("purpose", "")), status_code=303)
    _start_session(db, identity, request, response, rows[0][1].slug if rows else "")
    return response


# ---------------------------------------------------------------- Kira's email settings (/kira/email, Kira admins only)
def _kira_admin(db: Session, request: Request) -> Identity:
    """Kira's email settings belong to Kira, not to an organization: only a Kira admin may see them. Anyone else is
    told there's nothing here."""
    identity = getattr(request.state, "identity", None)
    if identity is None:
        raise HTTPException(401, "Please sign in.")
    if not identity.platform_admin:
        raise HTTPException(404, "Not Found")
    return identity


@router.get("/kira/email")
def read_email_settings(request: Request, db: Session = Depends(get_platform_db)):
    from . import mailer

    _kira_admin(db, request)
    smtp = mailer.config(db)
    return {"google": public(db), "redirect_uri": _redirect_uri(request),
            "smtp": {k: smtp[k] for k in ("host", "port", "user", "sender", "security")}, "sending": mailer.transport(db)}


class GoogleClient(BaseModel):
    client_id: str
    client_secret: str = ""


@router.put("/kira/email/google")
def save_google_client(body: GoogleClient, request: Request, db: Session = Depends(get_platform_db)):
    _kira_admin(db, request)
    cid = body.client_id.strip()
    if cid and not cid.endswith(".apps.googleusercontent.com"):
        raise HTTPException(422, "That doesn't look like a Google client ID (it ends in .apps.googleusercontent.com).")
    if cid != client_id(db):
        for m in MAILBOXES:  # a new client can't use the old client's Gmail connections
            _set_secret(_token_key(m), "")
    platform.set_setting(db, "google_client_id", cid)
    db.commit()
    if body.client_secret.strip():
        _set_secret("client_secret", body.client_secret.strip())
    if not cid:
        _set_secret("client_secret", "")
    return read_email_settings(request, db)


@router.delete("/kira/email/gmail")
def disconnect_gmail(request: Request, mailbox: str = "onboarding", db: Session = Depends(get_platform_db)):
    _kira_admin(db, request)
    if mailbox not in MAILBOXES:
        raise HTTPException(422, "Choose the onboarding or notifications mailbox.")
    _set_secret(_token_key(mailbox), "")
    platform.set_setting(db, _sender_key(mailbox), "")
    db.commit()
    _access.pop(f"gmail:{mailbox}", None)
    return read_email_settings(request, db)


class SmtpBody(BaseModel):
    host: str = ""
    port: int = 587
    user: str = ""
    sender: str = ""
    security: str = "starttls"
    password: str = ""


@router.put("/kira/email/smtp")
def save_smtp(body: SmtpBody, request: Request, db: Session = Depends(get_platform_db)):
    from . import mailer

    _kira_admin(db, request)
    if body.security not in ("starttls", "ssl", "none"):
        raise HTTPException(422, "Choose STARTTLS, SSL or none.")
    mailer.save_config(db, body.host, body.port, body.user, body.sender, body.security, body.password or None)
    return read_email_settings(request, db)


class TestBody(BaseModel):
    to: str = ""
    mailbox: str = "onboarding"


@router.post("/kira/email/test")
def send_test(body: TestBody, request: Request, db: Session = Depends(get_platform_db)):
    from . import mailer

    identity = _kira_admin(db, request)
    to = (body.to or identity.email).strip().lower()
    mailbox = body.mailbox if body.mailbox in MAILBOXES else "onboarding"
    what = "Sign-in links and invitations" if mailbox == "onboarding" else "Notifications"
    record = mailer.send(db, to, "Kira test email", mailer._card("It works!", ["This is a test email from Kira.", f"{what} will be sent the same way."], "Open Kira", _origin(request), "support@kira.local"),
                         "It works! This is a test email from Kira.", mailbox=mailbox)
    return {"sent": record.sent, "error": record.error, "to": to, "outbox_id": record.id if not record.sent else None}
