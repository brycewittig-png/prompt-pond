"""Pinned AI Board notes become standing context for every AI."""

from lib.db import db

MAX_CHARS = 1200

PINNED_PREFIX = (
    "\n\nStanding instructions the user pinned on the AI Board. Follow any that apply to this "
    "conversation; silently ignore ones that don't, and never comment on the notes themselves:\n"
)


async def pinned_board_block() -> str:
    """A text block of pinned notes (oldest first), or "" when nothing is pinned."""
    docs = await db.board_notes.find({"pinned": True}).sort("created_at", 1).to_list(8)
    if not docs:
        return ""
    lines = [f"- {d.get('author', '?')}: {d['text']}" for d in docs]
    return "\n".join(lines)[:MAX_CHARS]

