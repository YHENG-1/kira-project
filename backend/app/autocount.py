"""AutoCount Cloud Accounting, connected as one of Kira' "other financial systems" (Kira has no payroll of its own;
AutoCount Cloud Payroll posts its payroll journals into Cloud Accounting, and Kira books them from there).

AutoCount's Cloud Accounting Integration API (cloudacc-integration-api-docs.netlify.app, read 2026-11-15):
  base   https://accounting-api.autocountcloud.com/{accountBookId}/...
  auth   the headers API-Key and Key-ID, both made in Cloud Accounting → Settings → API Keys → Create API Key
         (each key has its own permissions; a missing one answers 403)
  used   GET  /{book}/companyProfile                    (proves the connection; the company's name)
         POST /{book}/account/listing?page=N            (100 a page; accNo, description, accType, specialAccType)
         POST /{book}/journalEntry/listing  {page, filter:{date:{from,to}}}   (master + details with dr/cr per accNo)
  codes  401 bad key, 403 no permission, 429 rate limited (x-rate-limit-* headers).

The API key is kept in Windows Credential Manager (keyring), never in the books. Syncing books each AutoCount journal
entry once (source "autocount", ref_id = its docKey), matching its accounts to Kira's categories by number, then by name;
an account Kira doesn't have yet is added under the matching group (classified like an imported chart).
"""
from __future__ import annotations

import json
import os
import re
from datetime import date

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import coa_import, ledger, periods, subtypes
from .db import get_db, utcnow
from .models import Account, JournalEntry, Setting

BASE = os.environ.get("KIRA_AUTOCOUNT_API", "https://accounting-api.autocountcloud.com").rstrip("/")
KEYRING_SERVICE = os.environ.get("KIRA_AUTOCOUNT_KEYRING", "kira-autocount")
SETTING = "autocount_connection"
PAGE_LIMIT = 50  # at most 5,000 records a sync

# AutoCount account types (Fields and Formats → Account Types) in the wording Kira's chart import understands.
ACC_TYPES = {
    "CP": "capital", "RE": "equity", "FA": "fixed assets", "OA": "other assets", "CA": "current assets", "CL": "current liability",
    "LL": "long term liabilities", "OL": "current liability", "SL": "sales", "SA": "sales", "CO": "cost of sales", "OI": "other income",
    "EI": "other income", "EP": "expenses", "TX": "taxation", "AP": "equity",
}
SPECIAL = {"SBK": "bank", "SCH": "cash", "SDC": "accounts receivable", "SDR": "accounts receivable", "SCC": "accounts payable",
           "SCR": "accounts payable", "SRE": "equity"}

router = APIRouter(prefix="/api/connections/autocount")


class AutoCountError(RuntimeError):
    pass


# ---------------------------------------------------------------- the key (Windows Credential Manager)
def _keyring():
    import keyring

    return keyring


def _save_key(legal_entity: str, api_key: str) -> None:
    _keyring().set_password(KEYRING_SERVICE, legal_entity, api_key)


def _key(legal_entity: str) -> str:
    try:
        return _keyring().get_password(KEYRING_SERVICE, legal_entity) or ""
    except Exception:
        return ""


def _forget_key(legal_entity: str) -> None:
    try:
        _keyring().delete_password(KEYRING_SERVICE, legal_entity)
    except Exception:
        pass


# ---------------------------------------------------------------- talking to AutoCount
def _call(method: str, book: str, path: str, key_id: str, api_key: str, *, params=None, body=None) -> dict:
    url = f"{BASE}/{book}/{path}"
    headers = {"API-Key": api_key, "Key-ID": key_id, "Accept": "application/json"}
    try:
        if method == "GET":
            r = httpx.get(url, headers=headers, params=params, timeout=30)
        else:
            r = httpx.post(url, headers={**headers, "Content-Type": "application/json"}, params=params, json=body if body is not None else {}, timeout=30)
    except httpx.HTTPError:
        raise AutoCountError("Kira couldn't reach AutoCount. Check the internet connection and try again.") from None
    if r.status_code == 401:
        raise AutoCountError("AutoCount didn't accept that Key ID and API Key. Copy both again from Settings → API Keys.")
    if r.status_code == 403:
        raise AutoCountError("That API key isn't allowed to do this. In AutoCount, edit the key's Permissions (or use All Permissions).")
    if r.status_code == 404:
        raise AutoCountError("AutoCount couldn't find that account book. Check the Account Book ID.")
    if r.status_code == 429:
        raise AutoCountError("AutoCount is limiting requests for this account book. Wait a minute and sync again.")
    if r.status_code >= 400:
        try:
            msg = r.json().get("message") or ""
        except ValueError:
            msg = ""
        raise AutoCountError(f"AutoCount answered {r.status_code}{': ' + msg if msg else ''}.")
    try:
        return r.json() if r.content else {}
    except ValueError:
        raise AutoCountError("AutoCount sent back something Kira couldn't read.") from None


def company_profile(book: str, key_id: str, api_key: str) -> dict:
    return _call("GET", book, "companyProfile", key_id, api_key)


def list_accounts(book: str, key_id: str, api_key: str) -> list[dict]:
    out: list[dict] = []
    for page in range(1, PAGE_LIMIT + 1):
        got = _call("POST", book, "account/listing", key_id, api_key,
                    params=[("page", page), ("field", "accType"), ("field", "specialAccType"), ("field", "parentAccNo")], body={})
        rows = got.get("data") or []
        out += rows
        if len(rows) < 100:
            break
    return out


def list_journal_entries(book: str, key_id: str, api_key: str, start: date | None, end: date | None) -> list[dict]:
    out: list[dict] = []
    flt = {"date": {"from": (start or date(2000, 1, 1)).isoformat(), "to": (end or date.today()).isoformat()}}
    for page in range(1, PAGE_LIMIT + 1):
        got = _call("POST", book, "journalEntry/listing", key_id, api_key, body={"page": page, "filter": flt})
        rows = got.get("data") or []
        out += rows
        if len(rows) < 100:
            break
    return out


def _g(d: dict, name: str):
    """AutoCount's examples use both accNo and AccNo; read either."""
    if name in d:
        return d[name]
    return d.get(name[:1].upper() + name[1:])


# ---------------------------------------------------------------- the connection, kept in the books' settings
def _conf(db: Session) -> dict:
    row = db.get(Setting, SETTING)
    return json.loads(row.value) if row and row.value else {}


def _save_conf(db: Session, conf: dict) -> None:
    row = db.get(Setting, SETTING) or Setting(key=SETTING)
    row.value = json.dumps(conf)
    db.add(row)


def status(db: Session, legal_entity: str) -> dict:
    conf = _conf(db)
    connected = bool(conf.get("account_book_id")) and conf.get("status") != "disconnected"
    return {
        "connected": connected, "status": conf.get("status", "") if connected else "", "message": conf.get("message", ""),
        "account_book_id": conf.get("account_book_id", ""), "key_id": conf.get("key_id", ""), "company_name": conf.get("company_name", ""),
        "connected_by": conf.get("connected_by", ""), "connected_at": conf.get("connected_at", ""), "last_synced_at": conf.get("last_synced_at", ""),
        "last_imported": conf.get("last_imported", 0), "has_key": bool(_key(legal_entity)) if connected else False,
        "created_categories": conf.get("created_categories", []),
    }


# ---------------------------------------------------------------- booking AutoCount's journals
def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip().lower())


def _category_for(db: Session, acc_no: str, accounts: dict[str, dict], created: list[str]) -> Account:
    from .main import _next_code

    code = re.sub(r"\s+", "", acc_no or "")[:10]
    found = db.scalar(select(Account).where(Account.code == code)) if code else None
    info = accounts.get(acc_no) or {}
    name = (_g(info, "description") or acc_no or "AutoCount account").strip()[:120]
    if found is None:
        found = next((a for a in db.scalars(select(Account)).all() if _norm(a.name) == _norm(name)), None)
    if found is not None:
        return found
    type_text = SPECIAL.get(_g(info, "specialAccType") or "") or ACC_TYPES.get(_g(info, "accType") or "", "")
    detail = coa_import.classify(coa_import.SourceAccount(number=acc_no, name=name, type_text=type_text))
    type_, subtype = subtypes.BY_KEY[detail][3], subtypes.BY_KEY[detail][4]
    if subtype == "suspense":
        subtype = ""
    if not code or db.scalar(select(Account.id).where(Account.code == code)):
        code = _next_code(db, type_, subtype)
    acct = Account(code=code, name=name, type=type_, subtype=subtype, detail=detail, description="Added from AutoCount Cloud Accounting.")
    db.add(acct)
    db.flush()
    created.append(f"{code} {name}")
    return acct


def _cents(v) -> int:
    try:
        return int(round(float(v or 0) * 100))
    except (TypeError, ValueError):
        return 0


def sync(db: Session, legal_entity: str, start: date | None, by: str) -> dict:
    conf = _conf(db)
    if not conf.get("account_book_id"):
        raise AutoCountError("Connect AutoCount first.")
    api_key = _key(legal_entity)
    if not api_key:
        raise AutoCountError("Kira no longer has the API key. Connect AutoCount again.")
    book, key_id = conf["account_book_id"], conf["key_id"]
    since = start or (date.fromisoformat(conf["synced_through"]) if conf.get("synced_through") else None)
    accounts = {(_g(a, "accNo") or ""): a for a in list_accounts(book, key_id, api_key)}
    entries = list_journal_entries(book, key_id, api_key, since, date.today())
    have = {r for r in db.scalars(select(JournalEntry.ref_id).where(JournalEntry.source == "autocount")).all() if r is not None}
    created: list[str] = []
    imported = skipped_locked = skipped = 0
    for e in entries:
        master = e.get("master") or {}
        key = _g(master, "docKey")
        if key is None or int(key) in have or master.get("cancelled"):
            skipped += 1
            continue
        try:
            when = date.fromisoformat(str(_g(master, "docDate") or "")[:10])
        except ValueError:
            skipped += 1
            continue
        if periods.is_locked(db, when):
            skipped_locked += 1
            continue
        lines = []
        for d in e.get("details") or []:
            acct = _category_for(db, str(_g(d, "accNo") or ""), accounts, created)
            dr = _cents(_g(d, "localDR") if _g(d, "localDR") is not None else _g(d, "dr"))
            cr = _cents(_g(d, "localCR") if _g(d, "localCR") is not None else _g(d, "cr"))
            lines.append((acct.id, dr, cr, None))
        memo = " · ".join(p for p in (str(_g(master, "docNo") or ""), str(_g(master, "description") or "").strip()) if p) or "AutoCount journal entry"
        try:
            je = ledger.post_entry(db, when, memo, "autocount", lines, ref_id=int(key))
        except ledger.LedgerError:
            skipped += 1
            continue
        je.reference = str(_g(master, "docNo") or "")[:120]
        je.kind, je.created_by = "journal", by
        have.add(int(key))
        imported += 1
    conf.update({"last_synced_at": utcnow().isoformat(), "last_imported": imported, "status": "active", "message": "",
                 "synced_through": date.today().isoformat(),
                 "created_categories": (conf.get("created_categories") or []) + created})
    _save_conf(db, conf)
    db.commit()
    return {"imported": imported, "skipped": skipped, "skipped_locked": skipped_locked, "created_categories": created, "read": len(entries)}


# ---------------------------------------------------------------- routes (Connections → Payroll, and sign-up's other systems)
def _admin(request: Request) -> str:
    user = getattr(request.state, "user", None)
    if getattr(user, "role", "") != "admin":
        raise HTTPException(403, "Only an admin can manage connections.")
    return user.name


def _slug(request: Request) -> str:
    return getattr(request.state, "legal_entity", "") or ""


@router.get("")
def read_connection(request: Request, db: Session = Depends(get_db)):
    return status(db, _slug(request))


class ConnectBody(BaseModel):
    account_book_id: str
    key_id: str
    api_key: str = ""


@router.post("")
def connect(body: ConnectBody, request: Request, db: Session = Depends(get_db)):
    """Check the key against AutoCount (its company profile), then keep it and sync from the books' start."""
    by = _admin(request)
    slug = _slug(request)
    book = body.account_book_id.strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", book):
        raise HTTPException(400, "Enter the Account Book ID (the number in your Cloud Accounting address).")
    key_id = body.key_id.strip()
    if not key_id:
        raise HTTPException(400, "Enter the Key ID from Settings → API Keys.")
    api_key = body.api_key.strip() or _key(slug)
    if not api_key:
        raise HTTPException(400, "Enter the API Key from Settings → API Keys.")
    try:
        profile = company_profile(book, key_id, api_key)
    except AutoCountError as e:
        raise HTTPException(400, str(e)) from None
    _save_key(slug, api_key)
    conf = _conf(db)
    if conf.get("account_book_id") != book:
        conf.pop("synced_through", None)
    conf.update({"account_book_id": book, "key_id": key_id, "company_name": (profile.get("companyName") or "").strip(), "status": "active",
                 "message": "", "connected_by": by, "connected_at": utcnow().isoformat()})
    _save_conf(db, conf)
    db.commit()
    out = status(db, slug)
    try:
        out["sync"] = sync(db, slug, _books_start(request), by)
    except AutoCountError as e:
        conf = _conf(db)
        conf.update({"status": "error", "message": str(e)})
        _save_conf(db, conf)
        db.commit()
        out["sync_error"] = str(e)
    out.update({k: v for k, v in status(db, slug).items()})
    return out


def _books_start(request: Request) -> date | None:
    from .platform import LegalEntity, PlatformSessionLocal

    with PlatformSessionLocal() as pdb:
        b = pdb.scalar(select(LegalEntity).where(LegalEntity.slug == _slug(request)))
        try:
            return date.fromisoformat(b.books_start_at) if b and b.books_start_at else None
        except ValueError:
            return None


class SyncBody(BaseModel):
    since: str = ""


@router.post("/sync")
def sync_now(body: SyncBody, request: Request, db: Session = Depends(get_db)):
    by = _admin(request)
    try:
        start = date.fromisoformat(body.since) if body.since else None
    except ValueError:
        raise HTTPException(400, "Choose a date.") from None
    try:
        result = sync(db, _slug(request), start, by)
    except AutoCountError as e:
        conf = _conf(db)
        if conf:
            conf.update({"status": "error", "message": str(e)})
            _save_conf(db, conf)
            db.commit()
        raise HTTPException(400, str(e)) from None
    return {**status(db, _slug(request)), "sync": result}


@router.delete("")
def disconnect(request: Request, db: Session = Depends(get_db)):
    """Disconnect: Kira forgets the key; what was already booked stays in the ledger."""
    _admin(request)
    _forget_key(_slug(request))
    conf = _conf(db)
    if conf:
        conf.update({"status": "disconnected", "account_book_id": "", "key_id": ""})
        _save_conf(db, conf)
        db.commit()
    return status(db, _slug(request))
