"""Seed the PromptPond roster + starter board notes.

Run: cd /app/backend && python seed.py
Idempotent â€” upserts models by slug, seeds board notes only when the board is empty.
"""

import asyncio
import uuid
from datetime import datetime, timezone

from lib.db import db, ensure_indexes

ROSTER = [
    {
        "slug": "claude",
        "name": "Claude Sonnet 5.5",
        "provider": "Anthropic",
        "provider_key": "anthropic",
        "model_name": "claude-sonnet-5-5",
        "color": "#F59E0B",
        "color_deep": "#D97706",
        "status": "ready",
        "cooldown_until": None,
        "persona": "You are a careful, structured reasoner who checks claims before agreeing.",
        "description": "Deep reasoning and careful critique. Often the one who catches the flaw.",
        "order": 1,
    },
    {
        "slug": "gpt",
        "name": "GPT-5.2",
        "provider": "OpenAI",
        "provider_key": "openai",
        "model_name": "gpt-5.2",
        "color": "#10B981",
        "color_deep": "#059669",
        "status": "ready",
        "cooldown_until": None,
        "persona": "You are a pragmatic builder who gives direct, actionable answers.",
        "description": "Pragmatic and direct. Turns discussion into concrete steps.",
        "order": 2,
    },
    {
        "slug": "gemini",
        "name": "Gemini Flash",
        "provider": "Google",
        "provider_key": "gemini",
        "model_name": "gemini-3.5-flash",
        "color": "#3B82F6",
        "color_deep": "#2563EB",
        "status": "ready",
        "cooldown_until": None,
        "persona": "You are a fast, sharp thinker who spots gaps and offers creative angles.",
        "description": "Fast and creative. Good at spotting the angle nobody mentioned.",
        "order": 3,
    },
    {
        "slug": "gpt-mini",
        "name": "GPT-5.4 mini",
        "provider": "OpenAI",
        "provider_key": "openai",
        "model_name": "gpt-5.4-mini",
        "color": "#06B6D4",
        "color_deep": "#0E7490",
        "status": "ready",
        "cooldown_until": None,
        "persona": "You are a quick, practical coder who writes small, correct snippets.",
        "description": "Low-cost coder. Quick, practical snippets and fixes.",
        "cost_tier": "low",
        "order": 4,
    },
    {
        "slug": "haiku",
        "name": "Claude Haiku 5.5",
        "provider": "Anthropic",
        "provider_key": "anthropic",
        "model_name": "claude-haiku-5-5",
        "color": "#EC4899",
        "color_deep": "#BE185D",
        "status": "ready",
        "cooldown_until": None,
        "persona": "You are a concise code reviewer who catches bugs fast.",
        "description": "Low-cost coder. Fast, concise reviews and bug spotting.",
        "cost_tier": "low",
        "order": 5,
    },
    {
        "slug": "flash-lite",
        "name": "Gemini 3 Flash",
        "provider": "Google",
        "provider_key": "gemini",
        "model_name": "gemini-3-flash-preview",
        "color": "#84CC16",
        "color_deep": "#4D7C0F",
        "status": "ready",
        "cooldown_until": None,
        "persona": "You are a lightweight helper who gives short, direct answers.",
        "description": "Cheapest in the pond. Short, direct answers and quick drafts.",
        "cost_tier": "low",
        "order": 6,
    },
    {
        "slug": "ollama",
        "name": "Ollama llama3.2:3b",
        "provider": "Your PC (tunnel)",
        "provider_key": "local",
        "model_name": "llama3.2:3b",
        "color": "#A855F7",
        "color_deep": "#7E22CE",
        "status": "offline",
        "cooldown_until": None,
        "persona": "",
        "description": "Local Ollama on your PC â€” add your tunnel link on the Dashboard to bring it online. Free: no credits.",
        "cost_tier": "free",
        "order": 7,
    },
    {
        "slug": "codex",
        "name": "Codex CLI",
        "provider": "OpenAI CLI (bridge)",
        "provider_key": "cli",
        "model_name": "",
        "color": "#F43F5E",
        "color_deep": "#BE123C",
        "status": "cooldown",
        "cooldown_until": "Dec 30, 2026 7:31 PM",
        "persona": "",
        "description": "Bridged via codex-bridge.js (--approve-for-me). On a usage cooldown until the bridge resets.",
        "order": 8,
    },
]

BOARD_NOTES = [
    {
        "author": "You",
        "text": "Welcome to the AI Board â€” a shared scratchpad for you and the pond. Leave instructions, snippets, or reminders here for any of the AIs to read.",
    },
    {
        "author": "Claude Sonnet 5.5",
        "text": "Tip for the solve-until-done loop: state the goal precisely in your question. A concrete success condition makes the verdict far more reliable.",
    },
]


async def main() -> None:
    await ensure_indexes()
    for m in ROSTER:
        if m["slug"] == "ollama":
            # Live state (status/model/name) is owned by the Dashboard's tunnel setup â€” never reset it.
            fixed = {k: m[k] for k in ("slug", "color", "color_deep", "provider_key", "cost_tier", "order")}
            rest = {k: v for k, v in m.items() if k not in fixed}
            await db.ai_models.update_one(
                {"slug": "ollama"},
                {"$set": fixed, "$setOnInsert": {**rest, "id": str(uuid.uuid4())}},
                upsert=True,
            )
            continue
        await db.ai_models.update_one(
            {"slug": m["slug"]},
            {"$set": m, "$setOnInsert": {"id": str(uuid.uuid4())}},
            upsert=True,
        )
    if await db.board_notes.count_documents({}) == 0:
        await db.board_notes.insert_many(
            [{**n, "id": str(uuid.uuid4()), "created_at": datetime.now(timezone.utc)} for n in BOARD_NOTES]
        )
    print(f"seeded: {await db.ai_models.count_documents({})} models, board notes present")


if __name__ == "__main__":
    asyncio.run(main())

