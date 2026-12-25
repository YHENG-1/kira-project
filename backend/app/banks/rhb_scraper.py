"""Playwright browser automation for RHB Online Banking (your own account only).

Copied from Desktop/AD/rhb-aggregator (aggregator/scraper.py) so Kira runs it without that folder; the only
changes are the imports, the debug-dump folder (debug mode only) and a hidden window for Kira's tests.

Design (adapted from rhb_capture.py):
  * A visible browser window - you can always see what is happening.
  * Learn mode records WHICH fields/buttons you use (never what you type).
  * Run mode fills username/password from Windows Credential Manager, then waits for you to
    approve the login in RHB Secure Plus. Two-factor approval is never bypassed.
  * Transaction tables are read from <table> elements and ARIA grids in every frame,
    following Next / Load more pagination.
"""

import json
import re
import time
from datetime import datetime

from . import rhb_config as config
from .rhb_normalize import json_to_tables, parse_date, split_header

NEXT_LABELS = ("Next", "Next page", "Seterusnya", "›", "»", ">")
MORE_LABELS = ("Load more", "Show more", "View more", "Lihat lagi")
LOGOUT_LABELS = ("Logout", "Log Out", "Log out", "Log Keluar", "Sign Out", "Sign out")

EXTRACT_JS = r"""
() => {
  const txt = c => (c.innerText || '').replace(/\s+/g, ' ').trim();
  const out = [];
  document.querySelectorAll('table').forEach(t => {
    out.push(Array.from(t.querySelectorAll('tr'))
      .map(tr => Array.from(tr.querySelectorAll('th,td')).map(txt))
      .filter(r => r.some(c => c)));
  });
  document.querySelectorAll('[role=table],[role=grid]').forEach(t => {
    if (t.tagName === 'TABLE') return;
    out.push(Array.from(t.querySelectorAll('[role=row]'))
      .map(r => Array.from(r.querySelectorAll('[role=columnheader],[role=cell],[role=gridcell],[role=rowheader]')).map(txt))
      .filter(r => r.some(c => c)));
  });
  // Universal fallback for modern React/Angular SPAs (handles hashed classes & date-grouped cards)
  const dateRe = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:[\s,]+\d{2,4})?)\b/i;
  const amtRe = /([+\-−]?\s*(?:RM|MYR)\s*[\d,]+\.\d{2}|[+\-−]?\s*[\d,]+\.\d{2}\s*(?:DR|CR)|^[+\-−]\s*[\d,]+\.\d{2}$)/i;
  const rows = [];
  let currentGroupDate = '';
  const seenNodes = new Set();

  const allBlocks = Array.from(document.body ? document.body.querySelectorAll('tr, li, article, section, div') : []);
  for (const el of allBlocks) {
    if (seenNodes.has(el) || el.closest('table,[role=table],[role=grid]')) continue;
    const rawLines = (el.innerText || '').split(/\n+/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (rawLines.length === 1 && dateRe.test(rawLines[0]) && rawLines[0].length <= 32) {
      currentGroupDate = rawLines[0].match(dateRe)[0];
      continue;
    }
    if (rawLines.length < 2 || rawLines.length > 8) continue;
    // Skip wrapper containers whose child already has the same number of lines or multiple amounts
    const amtMatches = rawLines.filter(s => amtRe.test(s) && /\d+\.\d{2}/.test(s));
    if (amtMatches.length === 0 || amtMatches.length > 2) continue;
    const hasSmallerMatch = Array.from(el.children).some(ch => {
      const chLines = (ch.innerText || '').split(/\n+/).map(s => s.trim()).filter(Boolean);
      return chLines.length >= 2 && chLines.some(s => amtRe.test(s) && /\d+\.\d{2}/.test(s));
    });
    if (hasSmallerMatch) continue;

    const dLineIdx = rawLines.findIndex(s => dateRe.test(s));
    const aLineIdx = rawLines.findLastIndex(s => amtRe.test(s) && /\d+\.\d{2}/.test(s));
    const dateVal = dLineIdx !== -1 ? rawLines[dLineIdx].match(dateRe)[0] : currentGroupDate;
    if (!dateVal || aLineIdx === -1) continue;
    const descParts = rawLines.filter((s, i) => i !== dLineIdx && i !== aLineIdx && !(amtRe.test(s) && /\d+\.\d{2}/.test(s)));
    const desc = descParts.join(' - ').trim();
    if (!desc || /account\s*no|available\s*balance|current\s*balance|savings\s*pro/i.test(desc)) continue;
    rows.push([dateVal, desc, rawLines[aLineIdx]]);
    el.querySelectorAll('*').forEach(n => seenNodes.add(n));
  }
  if (rows.length >= 1) {
    out.push([['Date', 'Description', 'Amount'], ...rows]);
  }
  return out;
}
"""

# Records clicks, dropdown choices and WHICH input field is focused - never typed characters.
RECORDER_JS = r"""
(() => {
  if (window.__aggRecorder) return;
  window.__aggRecorder = true;
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const cssPath = el => {
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 5) {
      let tag = cur.tagName.toLowerCase();
      if (cur.id && !/\d{4,}/.test(cur.id)) {
        parts.unshift(tag + '#' + CSS.escape(cur.id));
        break;
      }
      const parent = cur.parentElement;
      if (parent) {
        const sibs = Array.from(parent.children).filter(c => c.tagName === cur.tagName);
        if (sibs.length > 1) tag += `:nth-of-type(${sibs.indexOf(cur) + 1})`;
      }
      parts.unshift(tag);
      cur = parent;
    }
    return parts.join(' > ');
  };
  const pickClickable = target => {
    let el = target.closest(
      'a,button,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=row],' +
      'input[type=submit],input[type=button],input[type=image],[onclick],[tabindex]'
    );
    if (el) return el;
    let cur = target;
    while (cur && cur !== document.body) {
      const txt = clean(cur.innerText || cur.textContent);
      if (txt && txt.length <= 120) return cur;
      cur = cur.parentElement;
    }
    return target;
  };
  const describe = el => ({
    tag: (el.tagName || '').toLowerCase(),
    id: el.id || '',
    name: el.getAttribute?.('name') || '',
    placeholder: el.getAttribute?.('placeholder') || '',
    text: ['SELECT', 'INPUT', 'TEXTAREA'].includes(el.tagName)
          ? '' : clean(el.innerText || el.textContent).slice(0, 80),
    aria: el.getAttribute?.('aria-label') || '',
    title: el.getAttribute?.('title') || '',
    selector: cssPath(el),
  });
  const send = data => {
    try { (window.aggRecord || window.top?.aggRecord)?.(data); } catch (_) {}
  };
  const isTextField = el => el && el.matches && el.matches(
    'input:not([type]),input[type=text],input[type=email],input[type=tel],input[type=password]');
  window.addEventListener('focusin', e => {
    const el = e.target;
    if (isTextField(el)) send(Object.assign({kind: 'field', field: el.type === 'password' ? 'password' : 'username'}, describe(el)));
  }, true);
  window.addEventListener('click', e => {
    const raw = e.target?.nodeType === 3 ? e.target.parentElement : e.target;
    if (!raw || !raw.matches) return;
    if (raw.matches('input:not([type=submit]):not([type=button]):not([type=image]),textarea,select')) return;
    const el = pickClickable(raw);
    send(Object.assign({kind: 'click'}, describe(el)));
  }, true);
  window.addEventListener('change', e => {
    const el = e.target;
    if (el && el.tagName === 'SELECT') send(Object.assign({kind: 'select', value: el.value}, describe(el)));
  }, true);
})();
"""

_MONEY = re.compile(r"(RM|MYR)?\s*-?[\d,]+\.\d{2}\s*(DR|CR)?", re.I)


class Cancelled(Exception):
    pass


def _quote(s):
    return s.replace("\\", "\\\\").replace('"', '\\"')


def label_of(step):
    if step["kind"] == "field":
        return step["field"] + " field"
    return (step.get("text") or step.get("aria") or step.get("title")
            or step.get("name") or step.get("id") or step.get("selector") or "?")


def clean_steps(steps):
    """Drop unidentifiable steps, browser UI prompts, and repeated focus on the same field."""
    out = []
    for s in steps:
        if (s.get("tag") or "").startswith("fluent-"):
            continue
        if s["kind"] != "field" and not any(s.get(k) for k in ("text", "id", "name", "aria", "title", "placeholder", "selector")):
            continue
        if s["kind"] == "field" and out and out[-1]["kind"] == "field" and out[-1]["field"] == s["field"]:
            continue
        out.append(s)
    return out


class Collector:
    """Accumulates table rows across pages, ignoring rows already seen."""

    def __init__(self):
        self.header, self.rows, self._seen = None, [], set()

    def add(self, tables):
        added = 0
        for t in tables:
            header, data = split_header(t)
            if header is None:
                continue
            self.header = self.header or header
            for r in data:
                key = tuple(r)
                if key not in self._seen and r != header:
                    self._seen.add(key)
                    self.rows.append(r)
                    added += 1
        return added


class Scraper:
    def __init__(self, log, cancel_event):
        self.log = log
        self.cancel = cancel_event
        self.recorded = []
        self.json_tables = []
        self.is_last_page = False
        self.recording = False
        self._closed = False
        self._dump_n = 0
        self._dump_dir = None

    # ── lifecycle ──────────────────────────────────────────────
    def __enter__(self):
        from playwright.sync_api import sync_playwright

        self._pw = sync_playwright().start()
        self.browser = None
        if config.BROWSER_CHANNEL:
            try:
                self.browser = self._pw.chromium.launch(headless=config.HEADLESS, channel=config.BROWSER_CHANNEL)
            except Exception:
                self.log(f"Browser '{config.BROWSER_CHANNEL}' not available - using Playwright Chromium.")
        if self.browser is None:
            try:
                self.browser = self._pw.chromium.launch(headless=config.HEADLESS)
            except Exception as e:
                self._pw.stop()
                raise RuntimeError(
                    "Playwright Chromium is not installed. Run:  python -m playwright install chromium"
                ) from e
        self.browser.on("disconnected", lambda *_: setattr(self, "_closed", True))

        self.context = self.browser.new_context(no_viewport=True, bypass_csp=True)   # fresh, temporary profile
        self.context.expose_binding("aggRecord", self._on_record)
        self.context.add_init_script(RECORDER_JS)
        self.context.on("page", self._on_new_page)
        self.context.on("response", self._on_response)
        # Kira: the bank's responses are written to disk only in debug mode (the aggregator always kept them).
        if config.debug_mode():
            self._dump_dir = config.DEBUG_DIR / datetime.now().strftime("%Y%m%d_%H%M%S")
            self._dump_dir.mkdir(parents=True, exist_ok=True)
            self.log(f"Debug mode: JSON responses saved to {self._dump_dir}")

        self.page = self.context.new_page()
        self.log("Opening RHB Online Banking…")
        self.page.goto(config.LOGIN_URL)
        return self

    def __exit__(self, *exc):
        try:
            if not self._closed:
                self.browser.close()
        except Exception:
            pass
        finally:
            self._pw.stop()

    @property
    def alive(self):
        return not self._closed

    def _on_new_page(self, page):
        self.page = page   # follow popups / new tabs the bank opens
        page.on("close", lambda *_: self._fallback_page())

    def _fallback_page(self):
        pages = [p for p in self.context.pages if not p.is_closed()]
        if pages:
            self.page = pages[-1]

    def _on_record(self, source, data):
        if self.recording:
            self.recorded.append(data)
            lbl = label_of(data)
            if lbl and lbl != "?":
                self.log(f"  · recorded {data.get('kind', 'step')}: {lbl[:50]}")

    def _on_response(self, response):
        try:
            ctype = (response.headers.get("content-type") or "").lower()
            if "json" not in ctype:
                return
            body = response.json()
            extracted = json_to_tables(body)
            if extracted:
                self.json_tables.extend(extracted)
                pag = (body.get("data") or {}).get("pagination") if isinstance(body, dict) else None
                if isinstance(pag, dict) and "isLastPage" in pag:
                    self.is_last_page = bool(pag["isLastPage"])
            if self._dump_dir and "rhbgroup" in response.url:
                self._dump_n += 1
                path = self._dump_dir / f"{self._dump_n:04d}.json"
                path.write_text(json.dumps({"url": response.url, "body": body}, indent=2, ensure_ascii=False), "utf-8")
        except Exception:
            pass

    def check(self):
        if self.cancel.is_set():
            raise Cancelled()
        if self._closed:
            raise RuntimeError("The browser window was closed before the job finished.")

    def _pump(self, ms=200):
        """Yield to Playwright's event loop so browser bindings and network events fire in real time."""
        try:
            if not self._closed and self.page and not self.page.is_closed():
                self.page.wait_for_timeout(ms)
                return
        except Exception:
            pass
        time.sleep(ms / 1000.0)

    def sleep(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            self.check()
            self._pump(200)

    # ── recording ──────────────────────────────────────────────
    def _ensure_recorder(self):
        for frame in self.page.frames:
            try:
                frame.evaluate(RECORDER_JS)
            except Exception:
                pass

    def start_recording(self):
        self._pump(100)
        self.recorded.clear()
        self.json_tables.clear()
        self.is_last_page = False
        self._ensure_recorder()
        self.recording = True

    def take_recorded(self):
        self._pump(150)
        steps = clean_steps(self.recorded)
        self.recorded.clear()
        return steps

    # ── locating elements ──────────────────────────────────────
    def _candidates(self, frame, step):
        if step.get("id") and not re.search(r"\d{4,}", step["id"]):   # skip auto-generated ids
            yield frame.locator('[id="%s"]' % _quote(step["id"]))
        if step.get("name"):
            yield frame.locator('[name="%s"]' % _quote(step["name"]))
        if step.get("aria"):
            yield frame.locator('[aria-label="%s"]' % _quote(step["aria"]))
        if step.get("placeholder"):
            yield frame.locator('[placeholder="%s"]' % _quote(step["placeholder"]))
        text = step.get("text")
        if text:
            yield frame.get_by_text(text, exact=True)
            # Labels often contain balances that change between visits ("Savings 1234  RM 1,050.20").
            stable = re.sub(r"\s+", " ", _MONEY.sub(" ", text)).strip()
            if stable and stable != text:
                yield frame.get_by_text(stable[:60], exact=False)
            elif len(text) > 40:
                yield frame.get_by_text(text[:40], exact=False)
        if step.get("title"):
            yield frame.locator('[title="%s"]' % _quote(step["title"]))
        if step.get("kind") == "field" and step.get("field") == "password":
            yield frame.locator("input[type=password]")
        if step.get("selector") and not any(step.get(k) for k in ("id", "name", "aria", "placeholder", "text", "title")):
            yield frame.locator(step["selector"])

    def find_all_visible(self, step):
        matches = []
        for frame in self.page.frames:
            for loc in self._candidates(frame, step):
                try:
                    n = min(loc.count(), 10)
                    # Check last-to-first so topmost modals/dialogs win over background elements
                    for idx in range(n - 1, -1, -1):
                        item = loc.nth(idx)
                        if item.is_visible():
                            matches.append(item)
                except Exception:
                    continue
        return matches

    def find(self, step):
        matches = self.find_all_visible(step)
        return matches[0] if matches else None

    def click_step(self, step):
        matches = self.find_all_visible(step)
        for item in matches:
            try:
                item.click(timeout=2500)
                return True
            except Exception:
                continue
        if matches:
            try:
                matches[0].click(force=True, timeout=2500)
                return True
            except Exception:
                try:
                    matches[0].dispatch_event("click")
                    return True
                except Exception:
                    pass
        return False

    def wait_for(self, step, seconds):
        deadline = time.time() + seconds
        while time.time() < deadline:
            self.check()
            el = self.find(step)
            if el:
                return el
            self._pump(400)
        return None

    def settle(self):
        try:
            self.page.wait_for_load_state("networkidle", timeout=15000)
        except Exception:
            pass
        self.sleep(1)

    def click_label(self, labels):
        for label in labels:
            for frame in self.page.frames:
                for loc in (frame.get_by_role("link", name=label, exact=True),
                            frame.get_by_role("button", name=label, exact=True),
                            frame.locator('[aria-label="%s"]' % _quote(label))):
                    try:
                        if loc.count() and loc.first.is_visible() and loc.first.is_enabled():
                            if loc.first.get_attribute("aria-disabled") == "true":
                                continue
                            loc.first.click()
                            return True
                    except Exception:
                        continue
        return False

    # ── actions ────────────────────────────────────────────────
    def auto_login(self, login_steps, creds):
        user, pwd = creds
        first_field = next((i for i, s in enumerate(login_steps) if s["kind"] == "field"), 0)
        for i, step in enumerate(login_steps):
            optional_pre_click = i < first_field and step["kind"] == "click"
            el = self.wait_for(step, 3 if optional_pre_click else config.STEP_WAIT_SECONDS)
            if not el:
                if optional_pre_click:
                    continue
                raise RuntimeError(f"Login step '{label_of(step)}' not found. Re-teach the route on the Connect page.")
            self.log(f"  · login step: {label_of(step)}")
            if step["kind"] == "field":
                el.fill(user if step["field"] == "username" else pwd)
                self._pump(300)
            elif step["kind"] == "select":
                el.select_option(step["value"])
            else:
                if not self.click_step(step):
                    raise RuntimeError(f"Could not click login step '{label_of(step)}'.")
                self.settle()

    def run_steps(self, steps, first_timeout):
        for i, step in enumerate(steps):
            el = self.wait_for(step, first_timeout if i == 0 else 8)
            if not el:
                if i > 0:
                    self.log(f"  Skipping optional sub-step '{label_of(step)}'.")
                    continue
                return i, label_of(step)
            self.log(f"  · opening: {label_of(step)[:50]}")
            if step["kind"] == "select":
                el.select_option(step["value"])
            elif step["kind"] == "click":
                self.click_step(step)
            self.settle()
        return None, None

    def capture(self):
        found = list(self.json_tables)
        for frame in self.page.frames:
            try:
                found += frame.evaluate(EXTRACT_JS)
            except Exception:
                continue
        return [t for t in found if split_header(t)[0] is not None]

    def scroll_for_more(self):
        """Scroll through individual transaction rows into view and check the bottom transaction's date."""
        scroll_js = r"""
        () => {
          const dateRe = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:[\s,]+\d{2,4})?)\b/i;
          const amtRe = /([+\-−]?\s*(?:RM|MYR)\s*[\d,]+\.\d{2}|[+\-−]?\s*[\d,]+\.\d{2}\s*(?:DR|CR)|[+\-−]\s*[\d,]+\.\d{2})/i;

          // 1. Find individual rendered transaction rows / date headers on screen
          const txnEls = [];
          const datesFound = [];
          document.querySelectorAll('tr, li, article, [role=row], div').forEach(el => {
            if (el.children.length > 12) return;
            const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
            if (!txt || txt.length > 260) return;
            const dm = txt.match(dateRe);
            if (dm && (amtRe.test(txt) || txt.length <= 36)) {
              const r = el.getBoundingClientRect();
              if (r.height > 8 && r.width > 50) {
                txnEls.push(el);
                datesFound.push(dm[0]);
              }
            }
          });

          // 2. Scroll the last few individual transaction rows into view one by one
          let hoverX = Math.round(window.innerWidth * 0.5);
          let hoverY = Math.round(window.innerHeight * 0.65);
          if (txnEls.length > 0) {
            const tail = txnEls.slice(-4);
            for (const item of tail) {
              try { item.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch (e) {}
            }
            const last = txnEls[txnEls.length - 1];
            try { last.scrollIntoView({ behavior: 'instant', block: 'end' }); } catch (e) {}
            const rect = last.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              hoverX = Math.max(50, Math.min(window.innerWidth - 50, Math.round(rect.left + rect.width / 2)));
              hoverY = Math.max(50, Math.min(window.innerHeight - 50, Math.round(rect.top + rect.height / 2)));
            }
            // Walk up from the last transaction element to scroll its exact scroll container
            let p = last.parentElement;
            while (p) {
              if (p.scrollHeight > p.clientHeight + 10) {
                p.scrollTop = Math.max(0, p.scrollHeight - p.clientHeight - 250);
                p.dispatchEvent(new Event('scroll', { bubbles: true }));
                p.scrollTop = p.scrollHeight;
                p.dispatchEvent(new Event('scroll', { bubbles: true }));
              }
              p = p.parentElement;
            }
          }

          // 3. Also scroll any other scrollable container on the page
          const targets = [document.scrollingElement || document.documentElement || document.body];
          document.querySelectorAll('div, main, section, ul, tbody').forEach(el => {
            if (el.scrollHeight > el.clientHeight + 20) {
              const st = getComputedStyle(el);
              if (['auto', 'scroll', 'overlay'].includes(st.overflowY) || el.scrollTop > 0) {
                targets.push(el);
              }
            }
          });
          for (const el of targets) {
            if (!el) continue;
            el.scrollTop = el.scrollHeight;
            el.dispatchEvent(new Event('scroll', { bubbles: true }));
          }
          window.scrollTo(0, document.body.scrollHeight);
          return {
            x: hoverX,
            y: hoverY,
            lastDomDate: datesFound.length ? datesFound[datesFound.length - 1] : null,
            domTxnCount: txnEls.length
          };
        }
        """
        for attempt in range(5):
            self.check()
            info = None
            for frame in self.page.frames:
                try:
                    res = frame.evaluate(scroll_js)
                    if res and (not info or res.get("domTxnCount", 0) > info.get("domTxnCount", 0)):
                        info = res
                except Exception:
                    continue
            try:
                hx = (info or {}).get("x") or 600
                hy = (info or {}).get("y") or 500
                self.page.mouse.move(hx, hy)
                self.page.mouse.wheel(0, -250)
                self._pump(100)
                for _ in range(3):
                    self.page.mouse.wheel(0, 900)
                    self._pump(120)
                self.page.keyboard.press("PageDown")
                self.page.keyboard.press("End")
            except Exception:
                pass
            for _ in range(4):
                self.check()
                if self.json_tables:
                    self._pump(700)   # let React render the new rows into the DOM before the next scroll
                    return True
                self._pump(250)
        return False

    def _oldest_date(self, rows):
        dates = [d for r in rows for d in (parse_date(r[0]) if r else None,) if d]
        return min(dates) if dates else None

    def read_all_pages(self, since_date=None):
        col = Collector()
        deadline = time.time() + config.TABLE_WAIT_SECONDS
        while not self.capture() and time.time() < deadline:   # let the table render
            self.sleep(0.5)
        self.sleep(1.5)
        empty_streak = 0
        for n in range(1, config.MAX_PAGES + 1):
            self.check()
            prev_len = len(col.rows)
            added = col.add(self.capture())
            self.json_tables.clear()
            new_rows = col.rows[prev_len:]
            # Inspect each individual newly-scrolled transaction's date
            for r in new_rows:
                d = parse_date(r[0]) if r else None
                desc = (r[1] if len(r) > 1 else "")[:38]
                amt = r[2] if len(r) > 2 else ""
                if d:
                    self.log(f"    · txn {d} | {desc} | {amt}")
            oldest = self._oldest_date(col.rows)
            self.log(f"  batch {n}: {added} new row(s), {len(col.rows)} total"
                     + (f" (oldest date so far: {oldest})" if oldest else ""))
            if since_date and oldest and oldest < since_date:
                self.log(f"  Reached transaction older than {since_date} (oldest: {oldest}) — stopping scroll.")
                break
            if self.is_last_page:
                self.log("  Reached end of transaction history.")
                break
            if added == 0:
                empty_streak += 1
                if empty_streak >= 3:
                    break
            else:
                empty_streak = 0
            if self.click_label(NEXT_LABELS) or self.click_label(MORE_LABELS):
                self.settle()
            elif not self.scroll_for_more() and empty_streak >= 2:
                break
        if not col.rows and self._dump_dir:
            try:
                txt = self.page.inner_text("body")
                (self._dump_dir / "empty_page_body.txt").write_text(txt, encoding="utf-8")
            except Exception:
                pass
        return col.header, col.rows

    def logout(self):
        try:
            if self.alive and self.click_label(LOGOUT_LABELS):
                self.log("Logged out of RHB.")
                self.settle()
                return True
        except Exception:
            pass
        self.log("Logout button not found - closing the browser ends the session.")
        return False
