"""Standalone stdio MCP launcher for Kira (works with Claude Desktop, Cursor, Antigravity, etc.).

Forwards newline-delimited MCP JSON-RPC 2.0 frames on stdin/stdout to Kira's Streamable HTTP MCP
endpoint (`/mcp`), automatically preserving `Mcp-Session-Id`.

Environment variables:
  KIRA_URL       Base URL of Kira (default: http://127.0.0.1:8000)
  KIRA_API_KEY   Service Account key (kira_sa_...) or OAuth Bearer token (kira_at_...)
  KIRA_BUSINESS  Optional legal entity slug (X-Kira-Legal-Entity header)
"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request


def main() -> None:
    base = os.getenv("KIRA_URL", "http://127.0.0.1:8000").rstrip("/")
    endpoint = f"{base}/mcp" if not base.endswith("/mcp") else base
    api_key = os.getenv("KIRA_API_KEY", "").strip()
    business = os.getenv("KIRA_BUSINESS", "").strip()
    session_id = ""

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        if business:
            headers["X-Kira-Legal-Entity"] = business
        if session_id:
            headers["Mcp-Session-Id"] = session_id

        req = urllib.request.Request(endpoint, data=line.encode("utf-8"), headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                sid = resp.headers.get("Mcp-Session-Id")
                if sid:
                    session_id = sid
                body = resp.read().decode("utf-8").strip()
                if body:
                    sys.stdout.write(body + "\n")
                    sys.stdout.flush()
        except urllib.error.HTTPError as err:
            err_body = err.read().decode("utf-8", "replace").strip()
            if err_body.startswith("{"):
                sys.stdout.write(err_body + "\n")
            else:
                sys.stdout.write(
                    json.dumps({"jsonrpc": "2.0", "id": None, "error": {"code": -32000, "message": f"HTTP {err.code}: {err_body}"}}) + "\n"
                )
            sys.stdout.flush()
        except Exception as exc:
            sys.stdout.write(
                json.dumps({"jsonrpc": "2.0", "id": None, "error": {"code": -32000, "message": str(exc)}}) + "\n"
            )
            sys.stdout.flush()


if __name__ == "__main__":
    main()
