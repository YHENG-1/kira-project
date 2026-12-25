"""LLM, Dense Embeddings, Vision OCR, and Native Tool-Calling provider (Gemini, OpenAI, or Ollama).

Set one of:
  GEMINI_API_KEY  (optional GEMINI_MODEL, default gemini-3.8-flash; GEMINI_EMBED_MODEL, default gemini-embedding-2)
                  or a key saved in Windows Credential Manager (service "kira-ai", name "gemini_api_key"),
                  which is how the live server gets it; KIRA_AI_KEYRING=off ignores the saved key (tests)
  OPENAI_API_KEY  (optional OPENAI_MODEL, default gpt-4o-mini; OPENAI_EMBED_MODEL, default text-embedding-3-small)
  OLLAMA_HOST     (optional OLLAMA_MODEL, default qwen2.5:7b; OLLAMA_EMBED_MODEL, default nomic-embed-text)

Without a key every AI feature runs on Kira's local ML models (dense SVD vectors, scikit-learn classifier,
entity resolution graph, deterministic agentic tool planner, and statistical anomaly detectors).
"""
from __future__ import annotations

import base64
import json
import os
import urllib.request
from typing import Any, Callable

# gemini-2.5-flash and text-embedding-004 were retired for new keys (Nov 2026).
GEMINI_MODEL = "gemini-3.8-flash"
GEMINI_EMBED_MODEL = "gemini-embedding-2"


def _load_saved_key() -> None:
    """The Gemini key lives in Windows Credential Manager (like the RHB login), never in the project's files."""
    service = os.getenv("KIRA_AI_KEYRING", "kira-ai")
    if os.getenv("GEMINI_API_KEY") or service == "off":
        return
    try:
        import keyring

        key = keyring.get_password(service, "gemini_api_key")
    except Exception:
        key = None
    if key:
        os.environ["GEMINI_API_KEY"] = key


_load_saved_key()


def embed_model_name() -> str | None:
    p = provider()
    if p == "gemini":
        return "gemini:" + os.getenv("GEMINI_EMBED_MODEL", GEMINI_EMBED_MODEL)
    if p == "openai":
        return "openai:" + os.getenv("OPENAI_EMBED_MODEL", "text-embedding-3-small")
    if p == "ollama":
        return "ollama:" + os.getenv("OLLAMA_EMBED_MODEL", "nomic-embed-text")
    return None


def provider() -> str | None:
    if os.getenv("GEMINI_API_KEY"):
        return "gemini"
    if os.getenv("OPENAI_API_KEY"):
        return "openai"
    if os.getenv("OLLAMA_HOST"):
        return "ollama"
    return None


def model_name() -> str | None:
    p = provider()
    if p == "gemini":
        return os.getenv("GEMINI_MODEL", GEMINI_MODEL)
    if p == "openai":
        return os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    if p == "ollama":
        return os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
    return None


def _post(url: str, body: dict, headers: dict, timeout: float) -> dict:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode())


def _ollama_base() -> str:
    return os.getenv("OLLAMA_HOST", "http://127.0.0.1:11434").rstrip("/")


def complete(prompt: str, system: str = "", json_mode: bool = False, timeout: float = 25) -> str | None:
    p = provider()
    try:
        if p == "gemini":
            model = os.getenv("GEMINI_MODEL", GEMINI_MODEL)
            body: dict[str, Any] = {"contents": [{"role": "user", "parts": [{"text": prompt}]}]}
            if system:
                body["systemInstruction"] = {"parts": [{"text": system}]}
            if json_mode:
                body["generationConfig"] = {"responseMimeType": "application/json"}
            data = _post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                body,
                {"x-goog-api-key": os.environ["GEMINI_API_KEY"]},
                timeout,
            )
            return "".join(part.get("text", "") for part in data["candidates"][0]["content"]["parts"])
        if p == "openai":
            body = {
                "model": os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
                "messages": ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}],
            }
            if json_mode:
                body["response_format"] = {"type": "json_object"}
            data = _post(
                "https://api.openai.com/v1/chat/completions",
                body,
                {"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"},
                timeout,
            )
            return data["choices"][0]["message"]["content"]
        if p == "ollama":
            body = {
                "model": os.getenv("OLLAMA_MODEL", "qwen2.5:7b"),
                "messages": ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}],
                "stream": False,
            }
            if json_mode:
                body["format"] = "json"
            data = _post(f"{_ollama_base()}/api/chat", body, {}, timeout)
            return (data.get("message") or {}).get("content")
    except Exception as e:  # network / quota / parsing - degrade gracefully
        print(f"[llm] {p} call failed: {e}")
    return None


def _parse_json(out: str | None) -> dict | None:
    if not out:
        return None
    try:
        cleaned = out.strip()
        if cleaned.startswith("```json"):
            cleaned = cleaned[7:]
        elif cleaned.startswith("```"):
            cleaned = cleaned[3:]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
        return json.loads(cleaned.strip())
    except ValueError:
        return None


def complete_json(prompt: str, system: str = "") -> dict | None:
    return _parse_json(complete(prompt, system, json_mode=True))


def complete_with_images(prompt: str, images: list[bytes], system: str = "", timeout: float = 120) -> dict | None:
    """Ask a multimodal vision model about PNG/JPG images and return structured JSON, or None on fallback."""
    p = provider()
    encoded = [base64.b64encode(image).decode() for image in images]
    try:
        if p == "gemini":
            model = os.getenv("GEMINI_MODEL", GEMINI_MODEL)
            parts = [{"inlineData": {"mimeType": "image/png", "data": image}} for image in encoded]
            body: dict[str, Any] = {
                "contents": [{"role": "user", "parts": [*parts, {"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0},
            }
            if system:
                body["systemInstruction"] = {"parts": [{"text": system}]}
            data = _post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                body,
                {"x-goog-api-key": os.environ["GEMINI_API_KEY"]},
                timeout,
            )
            return _parse_json("".join(part.get("text", "") for part in data["candidates"][0]["content"]["parts"]))
        if p == "openai":
            content = [{"type": "text", "text": prompt}] + [
                {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{image}", "detail": "high"}}
                for image in encoded
            ]
            body = {
                "model": os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
                "messages": ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": content}],
                "response_format": {"type": "json_object"},
                "temperature": 0,
            }
            data = _post(
                "https://api.openai.com/v1/chat/completions",
                body,
                {"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"},
                timeout,
            )
            return _parse_json(data["choices"][0]["message"]["content"])
        if p == "ollama":
            body = {
                "model": os.getenv("OLLAMA_VISION_MODEL", os.getenv("OLLAMA_MODEL", "llama3.2-vision")),
                "messages": ([{"role": "system", "content": system}] if system else [])
                + [{"role": "user", "content": prompt, "images": encoded}],
                "format": "json",
                "stream": False,
            }
            data = _post(f"{_ollama_base()}/api/chat", body, {}, timeout)
            return _parse_json((data.get("message") or {}).get("content"))
    except Exception as e:
        print(f"[llm] {p} image call failed: {type(e).__name__}")
    return None


def embed_texts(texts: list[str], timeout: float = 20) -> tuple[list[list[float]], str] | None:
    """Compute dense neural embeddings for a batch of texts using the active provider, or None if offline."""
    if not texts:
        return None
    p = provider()
    if not p:
        return None
    try:
        if p == "gemini":
            model = os.getenv("GEMINI_EMBED_MODEL", GEMINI_EMBED_MODEL)
            reqs = [{"model": f"models/{model}", "content": {"parts": [{"text": t[:1000]}]}} for t in texts]
            data = _post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:batchEmbedContents",
                {"requests": reqs},
                {"x-goog-api-key": os.environ["GEMINI_API_KEY"]},
                timeout,
            )
            vecs = [e["values"] for e in data.get("embeddings", []) if e.get("values")]
            if len(vecs) == len(texts):
                return vecs, f"gemini:{model}"
        if p == "openai":
            model = os.getenv("OPENAI_EMBED_MODEL", "text-embedding-3-small")
            data = _post(
                "https://api.openai.com/v1/embeddings",
                {"model": model, "input": [t[:1000] for t in texts]},
                {"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"},
                timeout,
            )
            rows = sorted(data.get("data", []), key=lambda item: item.get("index", 0))
            vecs = [r["embedding"] for r in rows if r.get("embedding")]
            if len(vecs) == len(texts):
                return vecs, f"openai:{model}"
        if p == "ollama":
            model = os.getenv("OLLAMA_EMBED_MODEL", "nomic-embed-text")
            data = _post(f"{_ollama_base()}/api/embed", {"model": model, "input": [t[:1000] for t in texts]}, {}, timeout)
            vecs = data.get("embeddings") or []
            if len(vecs) == len(texts):
                return vecs, f"ollama:{model}"
    except Exception as e:
        print(f"[llm] {p} embeddings failed: {type(e).__name__}")
    return None


def _clean_gemini_schema(schema: dict) -> dict:
    """Strip JSON-Schema keywords Gemini's functionDeclarations reject (additionalProperties, default)."""
    if not isinstance(schema, dict):
        return schema
    out: dict[str, Any] = {}
    for k, v in schema.items():
        if k in ("additionalProperties", "default", "minimum", "maximum"):
            continue
        if k == "properties" and isinstance(v, dict):
            out[k] = {pk: _clean_gemini_schema(pv) for pk, pv in v.items()}
        elif k == "items" and isinstance(v, dict):
            out[k] = _clean_gemini_schema(v)
        else:
            out[k] = v
    return out


def complete_with_tools(
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]],
    tool_executor: Callable[[str, dict[str, Any]], tuple[str, Any]],
    *,
    system: str = "",
    max_steps: int = 6,
    timeout: float = 30,
) -> dict[str, Any] | None:
    """Multi-turn native tool-calling loop for Ask Kira (Gemini functionDeclarations / OpenAI tools / Ollama).

    `tool_executor(name, args)` returns `(human_step_label, result_dict)`.
    Returns `{"text": str, "steps": list[str], "tool_results": list[dict], "provider": str}` or None.
    """
    p = provider()
    if not p:
        return None
    steps: list[str] = []
    tool_results: list[dict[str, Any]] = []

    try:
        if p == "gemini":
            model = os.getenv("GEMINI_MODEL", GEMINI_MODEL)
            decls = [
                {
                    "name": t["name"],
                    "description": t["description"],
                    "parameters": _clean_gemini_schema(t["parameters"]),
                }
                for t in tools
            ]
            contents: list[dict[str, Any]] = []
            for m in messages:
                role = "model" if m.get("role") == "assistant" else "user"
                contents.append({"role": role, "parts": [{"text": str(m.get("content") or "")}]})

            for _ in range(max_steps):
                body: dict[str, Any] = {"contents": contents, "tools": [{"functionDeclarations": decls}]}
                if system:
                    body["systemInstruction"] = {"parts": [{"text": system}]}
                data = _post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    body,
                    {"x-goog-api-key": os.environ["GEMINI_API_KEY"]},
                    timeout,
                )
                cand = (data.get("candidates") or [{}])[0]
                parts = (cand.get("content") or {}).get("parts") or []
                fcalls = [pt["functionCall"] for pt in parts if "functionCall" in pt]
                if not fcalls:
                    text = "".join(pt.get("text", "") for pt in parts).strip()
                    return {"text": text, "steps": steps, "tool_results": tool_results, "provider": f"gemini:{model}"}
                contents.append({"role": "model", "parts": parts})
                resp_parts = []
                for fc in fcalls:
                    tname = fc.get("name", "")
                    targs = fc.get("args") if isinstance(fc.get("args"), dict) else {}
                    label, result = tool_executor(tname, targs)
                    steps.append(label)
                    tool_results.append({"tool": tname, "args": targs, "result": result})
                    resp_parts.append({"functionResponse": {"name": tname, "response": {"result": result}}})
                contents.append({"role": "user", "parts": resp_parts})

        if p in ("openai", "ollama"):
            model = os.getenv("OPENAI_MODEL", "gpt-4o-mini") if p == "openai" else os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
            oai_tools = [
                {
                    "type": "function",
                    "function": {"name": t["name"], "description": t["description"], "parameters": t["parameters"]},
                }
                for t in tools
            ]
            convo: list[dict[str, Any]] = ([{"role": "system", "content": system}] if system else []) + [
                {"role": m.get("role", "user"), "content": str(m.get("content") or "")} for m in messages
            ]
            url = "https://api.openai.com/v1/chat/completions" if p == "openai" else f"{_ollama_base()}/v1/chat/completions"
            headers = {"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"} if p == "openai" else {}

            for _ in range(max_steps):
                data = _post(url, {"model": model, "messages": convo, "tools": oai_tools}, headers, timeout)
                msg = data["choices"][0]["message"]
                calls = msg.get("tool_calls") or []
                if not calls:
                    return {"text": (msg.get("content") or "").strip(), "steps": steps, "tool_results": tool_results, "provider": f"{p}:{model}"}
                convo.append(msg)
                for tc in calls:
                    fn = tc.get("function") or {}
                    tname = fn.get("name", "")
                    raw_args = fn.get("arguments")
                    if isinstance(raw_args, str):
                        try:
                            targs = json.loads(raw_args)
                        except ValueError:
                            targs = {}
                    else:
                        targs = raw_args if isinstance(raw_args, dict) else {}
                    label, result = tool_executor(tname, targs)
                    steps.append(label)
                    tool_results.append({"tool": tname, "args": targs, "result": result})
                    convo.append({
                        "role": "tool",
                        "tool_call_id": tc.get("id", tname),
                        "content": json.dumps(result, default=str)[:12000],
                    })
    except Exception as e:
        print(f"[llm] {p} tool-calling failed: {e}")
    return None
