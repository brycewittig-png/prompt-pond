"""App-wide settings (single document, key "settings")."""

from fastapi import APIRouter

from lib.db import db
from models.hub import AppSettings

router = APIRouter()


async def load_settings() -> AppSettings:
    doc = await db.app_settings.find_one({"key": "settings"}) or {}
    return AppSettings(require_tool_approval=bool(doc.get("require_tool_approval", False)))


@router.get("/settings", response_model=AppSettings)
async def get_settings():
    return await load_settings()


@router.put("/settings", response_model=AppSettings)
async def put_settings(req: AppSettings):
    await db.app_settings.update_one(
        {"key": "settings"}, {"$set": {"key": "settings", **req.model_dump()}}, upsert=True
    )
    return req

