"""Free Local Mode â€” connect the pond to the Ollama on the user's PC via a tunnel."""

from fastapi import APIRouter, HTTPException
from urllib.parse import urlparse

from lib.db import db
from lib.ollama import list_models, normalize_base
from models.hub import OllamaConfig, OllamaConfigUpdate, OllamaProbe, OllamaProbeResult, utcnow

router = APIRouter()

OFFLINE_DESC = "Local Ollama on your PC â€” add your tunnel link on the Dashboard to bring it online. Free: no credits."


def _valid_base(url: str) -> str:
    base = normalize_base(url)
    p = urlparse(base)
    if p.scheme not in ("http", "https") or not p.netloc:
        raise HTTPException(status_code=400, detail="Enter the full tunnel link, e.g. https://abc123.ngrok-free.app")
    return base


async def _probe(base: str) -> OllamaProbeResult:
    try:
        models = await list_models(base)
    except Exception as exc:
        return OllamaProbeResult(ok=False, detail=f"Could not reach Ollama at that link: {str(exc)[:150]}", models=[])
    if not models:
        return OllamaProbeResult(ok=True, detail="Ollama answered but has no models â€” run `ollama pull llama3.2:3b`.", models=[])
    return OllamaProbeResult(ok=True, detail=f"Found {len(models)} models", models=models)


@router.get("/ollama/config", response_model=OllamaConfig)
async def get_ollama():
    doc = await db.ollama_config.find_one({"key": "ollama"}) or {}
    return OllamaConfig(
        enabled=bool(doc.get("enabled")),
        base_url=doc.get("base_url", ""),
        model=doc.get("model", ""),
    )


@router.post("/ollama/probe", response_model=OllamaProbeResult)
async def probe_ollama(req: OllamaProbe):
    return await _probe(_valid_base(req.base_url))


@router.put("/ollama/config", response_model=OllamaConfig)
async def set_ollama(req: OllamaConfigUpdate):
    base = _valid_base(req.base_url)
    probe = await _probe(base)
    if not probe.ok:
        raise HTTPException(status_code=502, detail=probe.detail)
    if req.model not in probe.models:
        raise HTTPException(status_code=400, detail=f"Model {req.model} isn't on that Ollama. Pick one from the list.")
    await db.ollama_config.update_one(
        {"key": "ollama"},
        {"$set": {"key": "ollama", "enabled": True, "base_url": base, "model": req.model, "updated_at": utcnow()}},
        upsert=True,
    )
    await db.ai_models.update_one(
        {"slug": "ollama"},
        {
            "$set": {
                "status": "ready",
                "name": f"Ollama {req.model}",
                "model_name": req.model,
                "provider": "Your PC (tunnel)",
                "cost_tier": "free",
                "persona": "You are a local model running on the user's own PC. Be concise and practical.",
                "description": "Runs on your own PC through your tunnel. Free: no Emergent credits used.",
            }
        },
    )
    return OllamaConfig(enabled=True, base_url=base, model=req.model)


@router.post("/ollama/disconnect", response_model=OllamaConfig)
async def disconnect_ollama():
    await db.ollama_config.update_one({"key": "ollama"}, {"$set": {"enabled": False}})
    await db.ai_models.update_one(
        {"slug": "ollama"}, {"$set": {"status": "offline", "description": OFFLINE_DESC, "provider": "Your PC (tunnel)", "cost_tier": "free"}}
    )
    doc = await db.ollama_config.find_one({"key": "ollama"}) or {}
    return OllamaConfig(enabled=False, base_url=doc.get("base_url", ""), model=doc.get("model", ""))

