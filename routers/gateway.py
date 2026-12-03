"""Gateway bridge â€” point PromptPond at a real MCP gateway and proxy tools to it.

The gateway speaks Streamable HTTP (JSON-RPC over POST). Each proxied call runs
a fresh initialize handshake, then forwards the requested method with the
session id. Unreachable gateways answer ok=false with the reason â€” honest status.
"""

import json
import os
from datetime import timezone
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, HTTPException

from lib.db import db
from models.hub import (
    GatewayConfigOut,
    GatewayConfigUpdate,
    GatewayRpcRequest,
    GatewayRpcResult,
    utcnow,
)

router = APIRouter()

DEFAULT_URL = os.environ.get("MCP_URL", "http://127.0.0.1:8083/mcp")
ACCEPT = {"Accept": "application/json, text/event-stream"}


async def configured_gateway_url() -> str:
    doc = await db.gateway_config.find_one({"key": "gateway"})
    if doc and doc.get("mcp_url"):
        return str(doc["mcp_url"])
    return DEFAULT_URL


def _validate_url(url: str) -> str:
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(status_code=400, detail="Enter a full http(s) URL for the MCP gateway")
    return url.strip()


@router.get("/gateway", response_model=GatewayConfigOut)
async def get_gateway():
    doc = await db.gateway_config.find_one({"key": "gateway"})
    updated = doc.get("updated_at") if doc else None
    if updated is not None and updated.tzinfo is None:
        updated = updated.replace(tzinfo=timezone.utc)  # motor returns naive UTC
    return GatewayConfigOut(mcp_url=(doc or {}).get("mcp_url") or DEFAULT_URL, updated_at=updated)


@router.put("/gateway", response_model=GatewayConfigOut)
async def set_gateway(req: GatewayConfigUpdate):
    url = _validate_url(req.mcp_url)
    now = utcnow()
    await db.gateway_config.update_one(
        {"key": "gateway"},
        {"$set": {"key": "gateway", "mcp_url": url, "updated_at": now}},
        upsert=True,
    )
    return GatewayConfigOut(mcp_url=url, updated_at=now)


def _parse_rpc(r: httpx.Response) -> dict:
    try:
        return r.json()
    except Exception:
        pass
    for line in reversed(r.text.splitlines()):  # SSE â€” take the last data payload
        if line.startswith("data:"):
            try:
                return json.loads(line[5:].strip())
            except Exception:
                continue
    raise HTTPException(status_code=502, detail="Gateway returned an unreadable response")


async def _initialize(hc: httpx.AsyncClient, url: str) -> str | None:
    init = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": {"name": "PromptPond", "version": "1.0"},
        },
    }
    r = await hc.post(url, json=init, headers=ACCEPT)
    if r.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"Gateway initialize failed with HTTP {r.status_code}")
    session_id = r.headers.get("mcp-session-id")
    headers = dict(ACCEPT)
    if session_id:
        headers["mcp-session-id"] = session_id
    try:
        await hc.post(url, json={"jsonrpc": "2.0", "method": "notifications/initialized"}, headers=headers)
    except Exception:
        pass  # notification is best-effort
    return session_id


@router.post("/gateway/rpc", response_model=GatewayRpcResult)
async def gateway_rpc(req: GatewayRpcRequest):
    if not (req.method == "ping" or req.method.startswith(("tools/", "prompts/", "resources/"))):
        raise HTTPException(status_code=400, detail=f"Method not allowed: {req.method}")

    url = await configured_gateway_url()
    try:
        async with httpx.AsyncClient(timeout=15) as hc:
            session_id = await _initialize(hc, url)
            headers = dict(ACCEPT)
            if session_id:
                headers["mcp-session-id"] = session_id
            payload = {"jsonrpc": "2.0", "id": 2, "method": req.method, "params": req.params or {}}
            r = await hc.post(url, json=payload, headers=headers)
    except HTTPException:
        raise
    except Exception as exc:
        return GatewayRpcResult(ok=False, detail=f"Gateway unreachable: {str(exc)[:150]}")

    if r.status_code >= 400:
        return GatewayRpcResult(ok=False, detail=f"Gateway returned HTTP {r.status_code}")
    body = _parse_rpc(r)
    if "error" in body:
        err = body["error"]
        return GatewayRpcResult(ok=False, detail=str(err.get("message", err))[:200])
    return GatewayRpcResult(ok=True, detail="ok", result=body.get("result"))


@router.get("/gateway/tools", response_model=GatewayRpcResult)
async def gateway_tools():
    return await gateway_rpc(GatewayRpcRequest(method="tools/list"))

