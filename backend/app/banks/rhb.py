"""The RHB Bank connection: sign-in kept in Windows Credential Manager, the learned route, and the background
job that opens RHB Online Banking, waits for your Secure Plus approval, reads each account's transactions and
books the new ones into Kira. Adapted from Desktop/AD/rhb-aggregator (credentials.py, routes.py, sync.py).

Two-factor approval is never bypassed: every sign-in waits for you to approve it on your phone.
"""
from __future__ import annotations

import json
import shutil
import threading
import time
import traceback
from collections import deque
from datetime import date, datetime

from sqlalchemy import select

from ..db import utcnow
from . import rhb_config as config
from .rhb_normalize import assign_hashes, normalise_rows

INSTITUTION = "rhb"
NAME = "RHB Bank"
DOMAIN = "rhbgroup.com"
ACCOUNT_TYPES = ("savings", "current", "credit_card")
_USER, _PASS = "username", "password"


class Refused(ValueError):
    """Something the person can fix; the message is safe to show."""


# ---------------------------------------------------------------- credentials (Windows Credential Manager)
def _keyring():
    import keyring
    return keyring


def save_credentials(username: str, password: str) -> None:
    username, password = (username or "").strip(), password or ""
    if not username or not password:
        raise Refused("Enter your RHB User Name and Password.")
    if len(username) > 120 or len(password) > 200:
        raise Refused("That User Name or Password is too long.")
    k = _keyring()
    k.set_password(config.KEYRING_SERVICE, _USER, username)
    k.set_password(config.KEYRING_SERVICE, _PASS, password)


def get_credentials() -> tuple[str, str] | None:
    try:
        k = _keyring()
        user, pwd = k.get_password(config.KEYRING_SERVICE, _USER), k.get_password(config.KEYRING_SERVICE, _PASS)
    except Exception:
        return None
    return (user, pwd) if user and pwd else None


def has_credentials() -> bool:
    return get_credentials() is not None


def username_hint() -> str:
    creds = get_credentials()
    if not creds:
        return ""
    user = creds[0]
    return user[:2] + "*" * max(len(user) - 2, 3)


def clear_credentials() -> None:
    try:
        k = _keyring()
    except Exception:
        return
    for key in (_USER, _PASS):
        try:
            k.delete_password(config.KEYRING_SERVICE, key)
        except Exception:
            pass


# ---------------------------------------------------------------- the learned route (which fields and buttons to use)
def load_routes() -> dict | None:
    """Kira's route, else a copy of the one already taught in the RHB aggregator."""
    if not config.ROUTES_FILE.exists() and config.AGGREGATOR_ROUTES.exists():
        config.data_dir()
        shutil.copyfile(config.AGGREGATOR_ROUTES, config.ROUTES_FILE)
    if not config.ROUTES_FILE.exists():
        return None
    with open(config.ROUTES_FILE, encoding="utf-8") as f:
        return json.load(f)


def save_routes(routes: dict) -> dict:
    config.data_dir()
    routes = dict(routes, learned_at=datetime.now().isoformat(timespec="seconds"))
    with open(config.ROUTES_FILE, "w", encoding="utf-8") as f:
        json.dump(routes, f, indent=2, ensure_ascii=False)
    return routes


def route_accounts() -> list[dict]:
    r = load_routes() or {}
    return [{"name": a["name"], "type": a["type"]} for a in r.get("accounts", [])]


# ---------------------------------------------------------------- booking into Kira
def _feed_account(db, conn, name: str, acc_type: str):
    """The Kira bank (or credit card) category an RHB account's transactions are booked to; made on first use."""
    from ..main import _next_code
    from ..models import Account

    accounts = json.loads(conn.accounts or "[]")
    known = next((a for a in accounts if a["name"] == name), None)
    if known and known.get("account_id"):
        acct = db.get(Account, known["account_id"])
        if acct is not None:
            return acct
    type_, subtype = ("liability", "credit_card") if acc_type == "credit_card" else ("asset", "bank")
    label = f"RHB {name}"[:120]
    acct = db.scalar(select(Account).where(Account.name == label))
    if acct is None:
        acct = Account(code=_next_code(db, type_, subtype), name=label, type=type_, subtype=subtype,
                       description="Bank feed from RHB Bank")
        db.add(acct)
        db.flush()
    accounts = [a for a in accounts if a["name"] != name] + [{"name": name, "type": acc_type, "account_id": acct.id}]
    conn.accounts = json.dumps(accounts)
    return acct


def import_records(db, conn, name: str, acc_type: str, records: list[dict], by: str = NAME) -> dict:
    """Book an RHB account's rows: new ones only, never in a locked month. Returns counts."""
    from ..ai import categorizer
    from ..models import BankFeedItem
    from ..periods import locked_months, month_key

    acct = _feed_account(db, conn, name, acc_type)
    locked = locked_months(db)
    seen = set(db.scalars(select(BankFeedItem.hash)))
    new = skipped_locked = 0
    for rec in assign_hashes(name, [dict(r) for r in records]):
        if not rec.get("date") or rec["hash"] in seen:
            continue
        when = date.fromisoformat(rec["date"])
        if month_key(when) in locked:
            skipped_locked += 1
            continue
        cents = int(round(float(rec["amount"]) * 100))
        if cents == 0:
            continue
        txn = categorizer.ingest(
            db, when, rec["description"][:300] or "RHB transaction", cents, acct.id, auto_match=True,
            activity=[{"kind": "imported", "by": by, "at": utcnow().isoformat(), "text": f"Imported from {NAME}"}],
        )
        db.flush()
        db.add(BankFeedItem(connection_id=conn.id, hash=rec["hash"], transaction_id=txn.id))
        seen.add(rec["hash"])
        new += 1
    return {"account": name, "account_id": acct.id, "account_name": acct.name, "captured": len(records), "new": new, "skipped_locked": skipped_locked}


# ---------------------------------------------------------------- the background job
def _friendly(e: Exception) -> str:
    msg = str(e)
    if "Executable doesn't exist" in msg or "playwright install" in msg:
        return "The browser Kira signs in with is missing. Run: python -m playwright install chromium"
    if "has been closed" in msg or "Target closed" in msg:
        return "The RHB window was closed before the connection finished."
    return msg.splitlines()[0] if msg else e.__class__.__name__


class Job:
    """One connection job at a time, on its own thread (Playwright's sync API stays on one thread)."""

    def __init__(self):
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self.cancel_event = threading.Event()
        self._signals = {n: threading.Event() for n in ("login_done", "account", "finish")}
        self._pending_account: dict | None = None
        self._reset()

    def _reset(self):
        self.kind = None
        self.connection_id = None
        self.state = "idle"  # idle | running | done | error | cancelled
        self.phase = ""  # opening | signing_in | waiting_approval | waiting_login | waiting_account | capturing | finished
        self.message = ""
        self.lines: deque[str] = deque(maxlen=200)
        self.started_at = None
        self.finished_at = None
        self.results: list[dict] = []

    @property
    def busy(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def snapshot(self) -> dict:
        with self._lock:
            return {
                "kind": self.kind or "", "connection_id": self.connection_id, "state": self.state, "phase": self.phase,
                "message": self.message, "log": list(self.lines), "started_at": self.started_at or "",
                "finished_at": self.finished_at or "", "results": list(self.results), "busy": self.busy,
                "needs_teaching": load_routes() is None,
            }

    def log(self, msg: str) -> None:
        with self._lock:
            self.lines.append(f"[{time.strftime('%H:%M:%S')}] {msg}")

    def _phase(self, phase: str, message: str = "") -> None:
        with self._lock:
            self.phase, self.message = phase, message
        if message:
            self.log(message)

    def start(self, kind: str, connection_id: int, by: str, since: date | None = None) -> None:
        with self._lock:
            if self.busy:
                raise Refused("RHB Bank is already connecting. Wait for it to finish.")
            self._reset()
            self.kind, self.connection_id, self.state, self.phase = kind, connection_id, "running", "opening"
            self.started_at = utcnow().isoformat()
            self.cancel_event.clear()
            for e in self._signals.values():
                e.clear()
            # The thread works on the books of the business that started it.
            from ..db import current_legal_entity

            self.legal_entity = current_legal_entity.get()
            self._thread = threading.Thread(target=self._run_for_legal_entity, args=(self.legal_entity, connection_id, by, since), daemon=True)
            self._thread.start()

    def signal(self, name: str, payload: dict | None = None) -> None:
        if not self.busy or name not in self._signals:
            raise Refused("Nothing is waiting for that.")
        if name == "account":
            payload = payload or {}
            if not (payload.get("name") or "").strip():
                raise Refused("Name the account first.")
            if payload.get("type") not in ACCOUNT_TYPES:
                raise Refused("Choose Savings, Current or Credit Card.")
            self._pending_account = {"name": payload["name"].strip()[:80], "type": payload["type"]}
        self._signals[name].set()

    def cancel(self) -> None:
        if self.busy:
            self.cancel_event.set()

    def wait(self, timeout: float = 30) -> None:
        """Tests: let the job finish."""
        if self._thread:
            self._thread.join(timeout)

    # -------------------------------------------------------------- the work
    def _run_for_legal_entity(self, legal_entity: str, connection_id: int, by: str, since: date | None) -> None:
        from ..db import use_legal_entity

        with use_legal_entity(legal_entity):
            self._run(connection_id, by, since)

    def _run(self, connection_id: int, by: str, since: date | None) -> None:
        from ..db import SessionLocal
        from ..models import BankConnection
        from .rhb_scraper import Cancelled

        status, message = "error", ""
        try:
            routes = load_routes()
            message = self._teach(connection_id, by, since) if routes is None else self._sync(routes, connection_id, by, since)
            status = "done"
        except Cancelled:
            status, message = "cancelled", "Cancelled."
            self.log(message)
        except Exception as e:  # every failure is shown on the Connections page
            message = _friendly(e)
            self.log("ERROR: " + message)
            if config.debug_mode():
                self.log(traceback.format_exc())
        finally:
            with SessionLocal() as db:
                conn = db.get(BankConnection, connection_id)
                if conn is not None:
                    new = sum(r["new"] for r in self.results)
                    events = json.loads(conn.activity or "[]")
                    if status == "done":
                        conn.status, conn.message = "active", ""
                        conn.last_synced_at, conn.last_imported = utcnow(), new
                        events.append({"kind": "synced", "by": by, "at": utcnow().isoformat(), "text": f"Synced: {new} new transaction{'s' if new != 1 else ''}"})
                    elif status == "cancelled":
                        conn.status = "active" if conn.last_synced_at else "error"
                        conn.message = "" if conn.last_synced_at else "The first sign-in was cancelled."
                    else:
                        conn.status, conn.message = "error", message
                        events.append({"kind": "error", "by": by, "at": utcnow().isoformat(), "text": message})
                    conn.activity = json.dumps(events[-50:])
                    db.commit()
            with self._lock:
                self.state, self.message, self.phase = status, message, "finished"
                self.finished_at = utcnow().isoformat()

    def _book(self, connection_id: int, name: str, acc_type: str, header, rows, by: str, since: date | None) -> None:
        from ..db import SessionLocal
        from ..models import BankConnection

        if not header:
            self.log(f"  No transaction table found for {name}.")
            self.results.append({"account": name, "captured": 0, "new": 0, "skipped_locked": 0})
            return
        records = normalise_rows(header, rows, acc_type)
        if since:
            records = [r for r in records if not r["date"] or r["date"] >= since.isoformat()]
        with SessionLocal() as db:
            conn = db.get(BankConnection, connection_id)
            out = import_records(db, conn, name, acc_type, records, by)
            db.commit()
        self.results.append(out)
        self.log(f"  {name}: {out['captured']} transaction(s) read, {out['new']} new" + (f", {out['skipped_locked']} in locked months" if out["skipped_locked"] else "") + ".")

    def _capture(self, s, connection_id: int, name: str, acc_type: str, by: str, since: date | None) -> None:
        self._phase("capturing", f"Reading transactions for {name}…")
        recording = s.recording
        s.recording = False
        header, rows = s.read_all_pages(since_date=since.isoformat() if since else None)
        s.recording = recording
        self._book(connection_id, name, acc_type, header, rows, by, since)

    def _sync(self, routes: dict, connection_id: int, by: str, since: date | None) -> str:
        from .rhb_scraper import Scraper, label_of

        creds = get_credentials()
        if not creds:
            raise Refused("Your RHB sign-in isn't saved. Update the credentials and try again.")
        if not routes.get("accounts"):
            raise Refused("No RHB accounts have been taught yet.")
        with Scraper(self.log, self.cancel_event) as s:
            self._phase("signing_in", "Signing in to RHB Online Banking…")
            s.auto_login(routes.get("login", []), creds)
            self._phase("waiting_approval", "Approve the sign-in in your RHB Secure Plus app.")
            for i, acc in enumerate(routes["accounts"]):
                s.json_tables.clear()
                s.is_last_page = False
                timeout = config.APPROVAL_WAIT_SECONDS if i == 0 else config.STEP_WAIT_SECONDS
                failed_at, label = s.run_steps(acc["steps"], timeout)
                if failed_at is not None:
                    if i == 0 and failed_at == 0:
                        raise Refused("The sign-in wasn't approved in time, so nothing was read. Try again and approve it in RHB Secure Plus.")
                    raise Refused(f"Couldn't find '{label}' for {acc['name']}. RHB may have changed its pages.")
                self._capture(s, connection_id, acc["name"], acc["type"], by, since)
            s.logout()
        new = sum(r["new"] for r in self.results)
        return f"Synced {new} new transaction{'s' if new != 1 else ''}."

    def _wait_signal(self, s, *names: str) -> str:
        while True:
            s.check()
            for n in names:
                if self._signals[n].is_set():
                    self._signals[n].clear()
                    return n
            s.sleep(0.25)

    def _teach(self, connection_id: int, by: str, since: date | None) -> str:
        """No route yet: you sign in yourself in the RHB window, then open each account's history and save it here."""
        from .rhb_scraper import Scraper, label_of

        accounts = []
        with Scraper(self.log, self.cancel_event) as s:
            s.start_recording()
            self._phase("waiting_login", "Sign in to RHB in the window that opened and approve it in Secure Plus. When you see your accounts, click “I'm signed in”.")
            self._wait_signal(s, "login_done")
            login_steps = s.take_recorded()
            while True:
                self._phase("waiting_account", "In the RHB window, open one account's transaction history, then name it here and click “Save Account”. Click “Finish” when every account is saved.")
                which = self._wait_signal(s, "account", "finish")
                if which == "finish":
                    break
                info = self._pending_account or {}
                steps = s.take_recorded()
                if not steps and not s.capture():
                    self.log("No transaction table yet. Open the account's transaction history in the RHB window first.")
                    continue
                accounts.append({"name": info["name"], "type": info["type"], "steps": steps})
                self._capture(s, connection_id, info["name"], info["type"], by, since)
                s.start_recording()
            if not accounts:
                raise Refused("No accounts were saved, so nothing was connected.")
            save_routes({"login_url": config.LOGIN_URL, "login": login_steps, "accounts": accounts})
            self.log(f"Saved the route for {len(accounts)} account(s): " + ", ".join(a["name"] for a in accounts))
            s.logout()
        new = sum(r["new"] for r in self.results)
        return f"Connected {len(accounts)} account{'s' if len(accounts) != 1 else ''}, {new} new transaction{'s' if new != 1 else ''}."


JOB = Job()
