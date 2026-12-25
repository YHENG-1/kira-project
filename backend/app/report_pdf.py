"""Kira' Download Report PDF: the report as people see it (cover, Executive Summary graphs, statements), printed by
headless Chrome from Kira's own report page. Chrome signs in with a session made for this one print, for the person
asking, that lasts three minutes and is deleted afterwards."""
from __future__ import annotations

import secrets
from datetime import timedelta

from sqlalchemy import delete

from . import platform
from .auth import COOKIE, _token_hash

PAGE_WIDTH, PAGE_HEIGHT = "816px", "1056px"  # Kira' 816px report page, US Letter proportions
TIMEOUT_MS = 90_000


def render(origin: str, slug: str, package_id: str, identity_id: int) -> bytes:
    from playwright.sync_api import sync_playwright

    token = secrets.token_urlsafe(32)
    hashed = _token_hash(token)
    with platform.PlatformSessionLocal() as pdb:
        pdb.add(platform.PlatformSession(token_hash=hashed, identity_id=identity_id, legal_entity=slug,
                                         expires_at=platform._now() + timedelta(minutes=3)))
        pdb.commit()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            try:
                ctx = browser.new_context(viewport={"width": 1400, "height": 1000})  # the app at a desktop width; printed at 816
                ctx.add_cookies([{"name": COOKIE, "value": token, "url": origin}])
                page = ctx.new_page()
                page.goto(f"{origin}/@{slug}/report/{package_id}?pdf=1", wait_until="networkidle", timeout=TIMEOUT_MS)
                page.wait_for_selector(".rb-shell[data-ready]", timeout=TIMEOUT_MS)
                # Print the report alone: its pages become the document, at the page's own width.
                page.evaluate("""() => { const shell = document.querySelector('.rb-shell'); document.body.replaceChildren(shell);
                  document.documentElement.style.cssText = 'width:816px;min-width:0;background:#e8ecf4';
                  document.body.style.cssText = 'width:816px;min-width:0;margin:0;background:#e8ecf4;overflow:visible'; }""")
                page.emulate_media(media="print")
                return page.pdf(width=PAGE_WIDTH, height=PAGE_HEIGHT, print_background=True,
                                margin={"top": "0", "right": "0", "bottom": "0", "left": "0"})
            finally:
                browser.close()
    finally:
        with platform.PlatformSessionLocal() as pdb:
            pdb.execute(delete(platform.PlatformSession).where(platform.PlatformSession.token_hash == hashed))
            pdb.commit()
