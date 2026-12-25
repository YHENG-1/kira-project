"""Bukku (Malaysian cloud accounting) — Kira's "Migrate from" source, in the place Kira has QuickBooks.

Bukku's public API (developers.bukku.my, read 2026-11-15): servers https://api.bukku.my and, for test accounts,
https://api.staging.bukku.dev; every request carries `Authorization: Bearer <access token>` (Bukku → Control Panel →
Integrations → API Access → Save) and `Company-Subdomain: <the company's Bukku subdomain>`; 600 requests a minute.
GET /accounts lists the chart of accounts with each account's current balance. The token is kept in Windows Credential
Manager (one entry per Kira business), never in a database.
"""
from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request

from .coa_import import SourceAccount

SERVERS = {"production": "https://api.bukku.my", "staging": "https://api.staging.bukku.dev"}
KEYRING_SERVICE = os.getenv("KIRA_BUKKU_KEYRING", "kira-bukku")
SUBDOMAIN = re.compile(r"^[a-z0-9][a-z0-9\-]{0,62}$")


class BukkuError(RuntimeError):
    pass


def _keyring():
    import keyring

    return keyring


def save_token(legal_entity: str, subdomain: str, token: str) -> None:
    _keyring().set_password(KEYRING_SERVICE, f"{legal_entity}:{subdomain}", token)


def token_for(legal_entity: str, subdomain: str) -> str:
    try:
        return _keyring().get_password(KEYRING_SERVICE, f"{legal_entity}:{subdomain}") or ""
    except Exception:
        return ""


def forget_token(legal_entity: str, subdomain: str) -> None:
    try:
        _keyring().delete_password(KEYRING_SERVICE, f"{legal_entity}:{subdomain}")
    except Exception:
        pass


def clean_subdomain(text: str) -> str:
    """Accept 'mycompany', 'mycompany.bukku.my' or 'https://mycompany.bukku.my/...'."""
    s = (text or "").strip().lower()
    s = re.sub(r"^https?://", "", s).split("/")[0]
    s = s.split(".")[0]
    if not SUBDOMAIN.match(s):
        raise BukkuError("Enter your Bukku subdomain, e.g. mycompany for mycompany.bukku.my.")
    return s


def _get(server: str, path: str, subdomain: str, token: str, params: dict | None = None) -> dict:
    base = os.getenv("KIRA_BUKKU_URL") or SERVERS.get(server, SERVERS["production"])
    query = ("?" + "&".join(f"{k}={urllib.request.quote(str(v))}" for k, v in params.items())) if params else ""
    req = urllib.request.Request(base + path + query, headers={
        "Authorization": f"Bearer {token}", "Company-Subdomain": subdomain, "Accept": "application/json", "User-Agent": "Kira",
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return json.loads(res.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise BukkuError("Bukku didn't accept that access token for this company. Check the subdomain and the token in Bukku → Control Panel → Integrations.") from None
        if e.code == 429:
            raise BukkuError("Bukku is busy (too many requests). Try again in a minute.") from None
        raise BukkuError(f"Bukku answered {e.code}. Please try again.") from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise BukkuError("We couldn’t reach Bukku. Check your internet connection and try again.") from e


def _flatten(items: list[dict], parent: dict | None = None) -> list[dict]:
    out = []
    for a in items or []:
        out.append({**a, "_parent": parent})
        out.extend(_flatten(a.get("children") or [], a))
    return out


def list_accounts(server: str, subdomain: str, token: str) -> list[SourceAccount]:
    """Bukku's chart of accounts (archived accounts left out), as accounts for the import preview."""
    data = _get(server, "/accounts", subdomain, token, {"is_archived": "false"})
    raw = data.get("accounts")
    if not isinstance(raw, list):
        raise BukkuError("Bukku sent back something Kira didn't expect. Please try again.")
    seen, out = set(), []
    for a in _flatten(raw):
        if a.get("id") in seen or a.get("is_archieved") or a.get("is_archived"):
            continue
        seen.add(a.get("id"))
        parent = a.get("_parent") or {}
        parent_ref = str(parent.get("code") or parent.get("name") or "") if parent else ""
        if not parent_ref and a.get("parent_id"):
            match = next((p for p in _flatten(raw) if p.get("id") == a["parent_id"]), None)
            parent_ref = str((match or {}).get("code") or (match or {}).get("name") or "")
        out.append(SourceAccount(
            number=str(a.get("code") or ""), name=str(a.get("name") or "").strip(), type_text=str(a.get("type") or ""),
            detail_text=str(a.get("system_type") or ""), description=str(a.get("description") or ""), parent=parent_ref,
            balance=float(a["balance"]) if isinstance(a.get("balance"), (int, float)) else None,
            extra={"bukku_id": a.get("id"), "currency": a.get("currency_code") or ""},
        ))
    return out
