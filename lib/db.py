"""Shared Mongo handle â€” import `client`/`db` from here (server.py, routers, seed.py)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent.parent / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

logger = logging.getLogger(__name__)

# One entry per collection: every field a route filters, sorts, or dedupes on. Applied by ensure_indexes() at startup.
INDEXES: dict[str, list[IndexModel]] = {
    "status_checks": [IndexModel([("timestamp", DESCENDING)], name="timestamp_desc")],
    "ai_models": [
        IndexModel([("slug", ASCENDING)], name="slug", unique=True),
        IndexModel([("order", ASCENDING)], name="order_asc"),
    ],
    "chat_messages": [
        IndexModel([("deleted", ASCENDING), ("created_at", DESCENDING)], name="live_created_desc"),
    ],
    "collab_sessions": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("created_at", DESCENDING)], name="created_desc"),
    ],
    "collab_turns": [
        IndexModel([("session_id", ASCENDING), ("turn_number", ASCENDING)], name="session_turn"),
    ],
    "board_notes": [
        IndexModel([("created_at", DESCENDING)], name="created_desc"),
        IndexModel([("pinned", DESCENDING), ("created_at", DESCENDING)], name="pinned_created_desc"),
    ],
    "gateway_config": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "notion_config": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "ollama_config": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "app_settings": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "slack_config": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "tool_runs": [IndexModel([("message_id", ASCENDING), ("status", ASCENDING)], name="message_status")],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)

