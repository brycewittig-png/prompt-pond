"""System health â€” honest probes for the dashboard status bar."""

import time
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter

from lib.db import client, db
from models.hub import GatewayStatus, SystemStatus
from routers.gateway import configured_gateway_url

router = APIRouter()


async def _probe_gateway() -> GatewayStatus:
    url = await configured_gateway_url()
    start = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=2.5) as hc:
            res = await hc.post(url, json={"jsonrpc": "2.0", "method": "ping", "id": 1})
        latency = int((time.monotonic() - start) * 1000)
        return GatewayStatus(
            url=url, online=True, latency_ms=latency, detail=f"transport answered HTTP {res.status_code}"
        )
    except Exception as exc:
        return GatewayStatus(url=url, online=False, latency_ms=None, detail=str(exc)[:200])


@router.get("/system/status", response_model=SystemStatus)
async def system_status():
    mongo_online = False
    try:
        await client.admin.command("ping")
        mongo_online = True
    except Exception:
        mongo_online = False

    models = await db.ai_models.find().to_list(50)
    ready = sum(1 for m in models if m.get("status") == "ready")
    return SystemStatus(
        mcp_gateway=await _probe_gateway(),
        mongo_online=mongo_online,
        models_ready=ready,
        models_total=len(models),
        server_time=datetime.now(timezone.utc),
    )

