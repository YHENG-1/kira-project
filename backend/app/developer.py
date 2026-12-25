"""Service accounts and OAuth 2.0 credentials for Kira's GraphQL, Kira-compatible Connect API, and MCP server.

A service account is created on the Developer page by an admin, who picks what it may do:

  source_sync   put source data into the ledger (create/import transactions, POST /v1/source/transactions)
  ledger_read   read anything in the books (every GraphQL query, Connect API GET, MCP read tools)
  ledger_write  edit transactions, post journal entries, bills, invoices, and categories (respecting locked periods)
  vault_write   upload files to the vault

Creating one shows its key once (`kira_sa_...`). Only a SHA-256 hash is stored, so a lost key cannot be
recovered, only replaced. Programs can either:
  - send `Authorization: Bearer kira_sa_...` directly to POST /api/graphql, /v1/*, or /mcp; OR
  - exchange it at `POST /v1/oauth/token` (grant_type=client_credentials) for a short-lived Bearer access token
    (`kira_at_...`), matching the Kira Connect API OAuth 2.0 flow.
Service accounts never count as an admin and can never override locked periods.
"""
import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import SessionLocal
from .models import OAuthToken, ServiceAccount

KEY_PREFIX = "kira_sa_"
TOKEN_PREFIX = "kira_at_"
TOKEN_TTL_SECONDS = 3600

SCOPES = {
    "source_sync": ("Source Sync", "Sync raw transaction data into the Ledger"),
    "ledger_read": ("Ledger Read", "Read transactions, reports, and accounts from the Ledger"),
    "ledger_write": ("Ledger Write", "Edit transactions, post entries, bills, invoices, and categories (respecting locked periods)"),
    "vault_write": ("Vault Write", "Upload files to Documents"),
}
# Kira Connect API uses colon notation (`ledger:read`, `source:sync`); accept both seamlessly.
SCOPE_ALIASES = {
    "source:sync": "source_sync",
    "ledger:read": "ledger_read",
    "ledger:write": "ledger_write",
    "vault:write": "vault_write",
}
SCOPE_TO_KIRA = {v: k for k, v in SCOPE_ALIASES.items()}

# What each scope lets a service account change in GraphQL. Reading (any query) needs ledger_read.
MUTATIONS = {
    "create_transaction": "source_sync",
    "import_transactions_csv": "source_sync",
    "upload_to_vault": "vault_write",
    "update_transaction": "ledger_write",
    "split_transaction": "ledger_write",
    "create_journal_entry": "ledger_write",
    "replace_journal_entry": "ledger_write",
    "create_category": "ledger_write",
    "update_category": "ledger_write",
    "create_bill": "ledger_write",
    "create_invoice": "ledger_write",
}
# On /api/*, a service account key is ONLY accepted on POST /api/graphql.
API_PATH = "/api/graphql"


class DeveloperRefused(ValueError):
    """Something about a service account that can't be done as asked; the message is safe to show."""


@dataclass(frozen=True)
class ServicePrincipal:
    """Who a request made with a key or OAuth token belongs to. Stands where a User would, with no admin rights."""

    account_id: int
    name: str
    scopes: frozenset
    role: str = "service"
    email: str = ""

    @property
    def id(self) -> int:
        # Negative, so it can never be mistaken for a person's id.
        return -self.account_id


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def normalize_scope(scope: str) -> str:
    s = (scope or "").strip().lower()
    return SCOPE_ALIASES.get(s, s)


def _public(account: ServiceAccount) -> dict:
    return {
        "id": account.id,
        "name": account.name,
        "description": account.description,
        "scopes": [s for s in SCOPES if s in account.scopes.split(",")],
        "key_hint": account.key_hint,
        "created_by": account.created_by,
        "created_at": account.created_at.isoformat(),
        "last_used_at": account.last_used_at.isoformat() if account.last_used_at else None,
    }


def list_accounts(db: Session) -> list[dict]:
    rows = db.scalars(
        select(ServiceAccount)
        .where(ServiceAccount.revoked_at.is_(None))
        .order_by(ServiceAccount.created_at.desc(), ServiceAccount.id.desc())
    )
    return [_public(a) for a in rows]


def create(db: Session, *, name: str, description: str, scopes: list[str], created_by: str) -> tuple[dict, str]:
    """Makes a service account. Returns it, and its key: the only time the key is ever available."""
    name, description = (name or "").strip(), (description or "").strip()
    if not name:
        raise DeveloperRefused("Give the service account a name.")
    if len(name) > 80:
        raise DeveloperRefused("That name is too long.")
    if len(description) > 300:
        raise DeveloperRefused("That description is too long.")
    normalized = [normalize_scope(s) for s in scopes]
    wanted = [s for s in SCOPES if s in normalized]
    unknown = [raw for raw, norm in zip(scopes, normalized) if norm not in SCOPES]
    if unknown:
        raise DeveloperRefused(f"Unknown scope: {unknown[0]}.")
    if not wanted:
        raise DeveloperRefused("Choose at least one scope.")
    key = KEY_PREFIX + secrets.token_urlsafe(32)
    account = ServiceAccount(
        name=name,
        description=description,
        scopes=",".join(wanted),
        key_hash=_hash(key),
        key_hint=key[: len(KEY_PREFIX) + 4],
        created_by=created_by,
        created_at=_now(),
    )
    db.add(account)
    db.commit()
    return _public(account), key


def revoke(db: Session, account_id: int) -> int:
    account = db.get(ServiceAccount, account_id)
    if not account or account.revoked_at:
        raise DeveloperRefused("That service account wasn't found.")
    account.revoked_at = _now()
    db.commit()
    return account.id


def issue_oauth_token(
    db: Session,
    *,
    client_secret: str,
    client_id: str = "",
    requested_scope: str = "",
) -> dict:
    """Exchange a Service Account key (`client_secret`) for a short-lived OAuth 2.0 Bearer token."""
    secret = (client_secret or "").strip()
    if not secret.startswith(KEY_PREFIX):
        raise DeveloperRefused("Invalid client credentials.")
    account = db.scalar(select(ServiceAccount).where(ServiceAccount.key_hash == _hash(secret)))
    if not account or account.revoked_at:
        raise DeveloperRefused("Invalid or revoked client credentials.")
    cid = (client_id or "").strip()
    if cid and cid not in (f"sa_{account.id}", str(account.id), account.key_hint, account.name):
        raise DeveloperRefused("client_id does not match client_secret.")
    allowed = [s for s in SCOPES if s in account.scopes.split(",")]
    if requested_scope.strip():
        req_list = [normalize_scope(tok) for tok in requested_scope.replace(",", " ").split() if tok.strip()]
        invalid = [s for s in req_list if s not in allowed]
        if invalid:
            raise DeveloperRefused(f"Requested scope not permitted for this service account: {invalid[0]}.")
        granted = [s for s in allowed if s in req_list]
    else:
        granted = allowed
    if not granted:
        raise DeveloperRefused("No valid scopes granted.")

    raw_token = TOKEN_PREFIX + secrets.token_urlsafe(36)
    now = _now()
    db.add(
        OAuthToken(
            token_hash=_hash(raw_token),
            service_account_id=account.id,
            scopes=",".join(granted),
            created_at=now,
            expires_at=now + timedelta(seconds=TOKEN_TTL_SECONDS),
        )
    )
    account.last_used_at = now
    db.commit()
    return {
        "access_token": raw_token,
        "token_type": "Bearer",
        "expires_in": TOKEN_TTL_SECONDS,
        "scope": " ".join(SCOPE_TO_KIRA.get(s, s) for s in granted),
        "scopes": granted,
        "client_id": f"sa_{account.id}",
    }


def _touch_account(db: Session, account: ServiceAccount) -> None:
    if not account.last_used_at or _now() - account.last_used_at > timedelta(minutes=1):
        account.last_used_at = _now()
        db.commit()


def authenticate_token(token: str) -> ServicePrincipal | None:
    """Resolve either a direct `kira_sa_...` Service Account key or an OAuth `kira_at_...` access token."""
    raw = (token or "").strip()
    if raw.startswith(KEY_PREFIX):
        with SessionLocal() as db:
            account = db.scalar(select(ServiceAccount).where(ServiceAccount.key_hash == _hash(raw)))
            if not account or account.revoked_at:
                return None
            _touch_account(db, account)
            return ServicePrincipal(
                account.id,
                f"{account.name} (service account)",
                frozenset(s for s in account.scopes.split(",") if s),
            )
    if raw.startswith(TOKEN_PREFIX):
        with SessionLocal() as db:
            tok = db.get(OAuthToken, _hash(raw))
            if not tok or tok.expires_at <= _now():
                return None
            account = db.get(ServiceAccount, tok.service_account_id)
            if not account or account.revoked_at:
                return None
            _touch_account(db, account)
            allowed = set(s for s in account.scopes.split(",") if s)
            granted = set(s for s in tok.scopes.split(",") if s) & allowed
            return ServicePrincipal(account.id, f"{account.name} (service account)", frozenset(granted))
    return None


def authenticate_bearer(request) -> ServicePrincipal | None:
    """Extract and validate an `Authorization: Bearer ...` credential for /v1/* and /mcp."""
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        return None
    return authenticate_token(header[7:].strip())


def principal_for(request) -> ServicePrincipal | None:
    """The service account a request's key belongs to on /api/graphql (never accepted on other /api/* paths)."""
    if request.method != "POST" or request.url.path != API_PATH:
        return None
    return authenticate_bearer(request)


def has_scope(user, scope: str) -> bool:
    """Whether a ServicePrincipal or signed-in browser user is allowed to perform an action requiring `scope`."""
    norm = normalize_scope(scope)
    if user is None:
        return False
    role = getattr(user, "role", "")
    if role == "service":
        return norm in getattr(user, "scopes", frozenset())
    if role == "readonly":
        return norm == "ledger_read"
    return role in ("admin", "member", "accountant", "associate", "manager")


def scope_needed(operation: str, field: str) -> str | None:
    """The scope a service account needs for a top-level GraphQL field; None means it is never allowed."""
    if operation == "query":
        return "ledger_read"
    if operation == "mutation":
        return MUTATIONS.get(field)
    return None
