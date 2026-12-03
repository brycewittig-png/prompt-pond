"""The AI roster â€” PromptPond's models.json equivalent, served from Mongo.

PATCH retints a model: the light color drives dots/bubbles/glow, the deep shade
is derived for gradient ends.
"""

import re

from fastapi import APIRouter, HTTPException
from pymongo import ReturnDocument

from lib.db import db
from models.hub import AIModel, ModelColorUpdate

router = APIRouter()

HEX_RE = re.compile(r"^#?[0-9a-fA-F]{6}$")


def _darken(hex_color: str, factor: float = 0.72) -> str:
    h = hex_color.lstrip("#")
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return f"#{int(r * factor):02x}{int(g * factor):02x}{int(b * factor):02x}"


@router.get("/models", response_model=list[AIModel])
async def list_models():
    docs = await db.ai_models.find().sort("order", 1).to_list(50)
    return [AIModel(**d) for d in docs]


@router.patch("/models/{slug}", response_model=AIModel)
async def update_model_color(slug: str, body: ModelColorUpdate):
    color = body.color.strip()
    if not HEX_RE.match(color):
        raise HTTPException(status_code=400, detail="Color must be a hex value like #1a2b3c")
    if not color.startswith("#"):
        color = f"#{color}"
    doc = await db.ai_models.find_one_and_update(
        {"slug": slug},
        {"$set": {"color": color, "color_deep": _darken(color)}},
        return_document=ReturnDocument.AFTER,
    )
    if not doc:
        raise HTTPException(status_code=404, detail=f"Unknown model: {slug}")
    return AIModel(**doc)

