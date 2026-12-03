"""Ollama on the user's PC, reached through a public tunnel link they set up.

Config lives in Mongo `ollama_config` (key "ollama"). Calls are free â€” no
Emergent credits â€” and go straight to {base_url}/api/chat.
"""

import httpx

from lib.db import db

TIMEOUT = httpx.Timeout(120, connect=10)
# ngrok/cloudflared often front Ollama; this header skips ngrok's browser interstitial.
HEADERS = {"ngrok-skip-browser-warning": "1"}


def normalize_base(url: str) -> str:
    url = url.strip().rstrip("/")
    if url.endswith("/api"):
        url = url[:-4]
    return url


async def get_config() -> dict | None:
    doc = await db.ollama_config.find_one({"key": "ollama"})
    if doc and doc.get("enabled") and doc.get("base_url"):
        return doc
    return None


async def list_models(base_url: str) -> list[str]:
    async with httpx.AsyncClient(timeout=httpx.Timeout(15, connect=8)) as hc:
        r = await hc.get(f"{normalize_base(base_url)}/api/tags", headers=HEADERS)
    r.raise_for_status()
    return [m["name"] for m in r.json().get("models", []) if m.get("name")]


async def ollama_completion(model_name: str, system: str, prompt: str, max_chars: int = 4000) -> str:
    cfg = await get_config()
    if not cfg:
        raise RuntimeError("Ollama is not connected â€” add your tunnel link on the Dashboard")
    payload = {
        "model": model_name or cfg.get("model"),
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
        "stream": False,
    }
    async with httpx.AsyncClient(timeout=TIMEOUT) as hc:
        r = await hc.post(f"{cfg['base_url']}/api/chat", json=payload, headers=HEADERS)
    if r.status_code >= 400:
        raise RuntimeError(f"Ollama answered HTTP {r.status_code}: {r.text[:120]}")
    return (r.json().get("message", {}).get("content") or "").strip()[:max_chars]

