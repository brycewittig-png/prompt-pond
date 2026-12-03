"""Notion export â€” append solved AI-to-AI answers to one running log page.

The user picks the log page in the app (from the pages they shared at connect
time); every export starts from a button click.
"""

import os
from datetime import datetime

from fastapi import APIRouter, HTTPException
from pymongo import ASCENDING

from lib.connectors import ConnectorError, call_provider
from lib.db import db
from models.hub import CollabSession, NotionConfig, NotionConfigUpdate, NotionExportResult, NotionPage, utcnow

router = APIRouter()

NOTION = "https://api.notion.com/v1"
HEADERS = {"Notion-Version": "2022-06-28", "Content-Type": "application/json"}
TEXT_CHUNK = 1900  # Notion caps a rich_text item at 2000 chars

CONNECTOR_MESSAGES = {
    "connection_expired": "Notion access expired â€” reconnect Notion in the chat.",
    "connection_not_found": "Notion is not connected â€” connect Notion in the chat.",
    "forbidden": "This Notion connection belongs to a different account.",
    "rate_limited": "Notion is busy â€” try again in a moment.",
}


def _connection_id() -> str:
    cid = os.environ.get("NOTION_CONNECTION_ID", "")
    if not cid:
        raise HTTPException(status_code=409, detail="Notion is not connected â€” connect Notion in the chat.")
    return cid


async def _notion(method: str, path: str, **kwargs):
    try:
        r = await call_provider(_connection_id(), method, f"{NOTION}{path}", headers=HEADERS, **kwargs)
    except ConnectorError as exc:
        raise HTTPException(
            status_code=409 if exc.code in CONNECTOR_MESSAGES else 502,
            detail=CONNECTOR_MESSAGES.get(exc.code, "Notion is unavailable right now â€” try again later."),
        )
    if r.status_code == 404:
        raise HTTPException(
            status_code=404,
            detail="That page isn't shared with PromptPond â€” reconnect Notion in the chat and select it.",
        )
    if r.status_code >= 400:
        try:
            msg = r.json().get("message", r.text)
        except Exception:
            msg = r.text
        raise HTTPException(status_code=502, detail=f"Notion error: {str(msg)[:200]}")
    return r.json()


def _page_title(page: dict) -> str:
    for prop in (page.get("properties") or {}).values():
        if prop.get("type") == "title":
            text = "".join(t.get("plain_text", "") for t in prop.get("title", []))
            if text:
                return text
    return "Untitled"


@router.get("/notion/pages", response_model=list[NotionPage])
async def list_pages():
    body = await _notion(
        "POST",
        "/search",
        json={"query": "", "filter": {"property": "object", "value": "page"}, "page_size": 50},
    )
    return [NotionPage(id=p["id"], title=_page_title(p), url=p.get("url", "")) for p in body.get("results", [])]


@router.get("/notion/config", response_model=NotionConfig)
async def get_config():
    doc = await db.notion_config.find_one({"key": "notion"})
    return NotionConfig(
        connected=bool(os.environ.get("NOTION_CONNECTION_ID")),
        log_page_id=(doc or {}).get("log_page_id"),
        log_page_title=(doc or {}).get("log_page_title"),
        log_page_url=(doc or {}).get("log_page_url"),
    )


@router.put("/notion/config", response_model=NotionConfig)
async def set_config(req: NotionConfigUpdate):
    page = await _notion("GET", f"/pages/{req.log_page_id}")  # confirms it's shared
    title, url = _page_title(page), page.get("url", "")
    await db.notion_config.update_one(
        {"key": "notion"},
        {"$set": {"key": "notion", "log_page_id": page["id"], "log_page_title": title, "log_page_url": url}},
        upsert=True,
    )
    return NotionConfig(connected=True, log_page_id=page["id"], log_page_title=title, log_page_url=url)


def _rich(text: str) -> list[dict]:
    return [{"type": "text", "text": {"content": text[i : i + TEXT_CHUNK]}} for i in range(0, len(text), TEXT_CHUNK)] or [
        {"type": "text", "text": {"content": ""}}
    ]


def _paragraphs(text: str) -> list[dict]:
    blocks = []
    for para in [p.strip() for p in text.split("\n\n") if p.strip()][:60]:
        blocks.append({"object": "block", "type": "paragraph", "paragraph": {"rich_text": _rich(para)}})
    return blocks


@router.post("/collab/{session_id}/notion", response_model=NotionExportResult)
async def export_to_notion(session_id: str):
    doc = await db.collab_sessions.find_one({"id": session_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Session not found")
    session = CollabSession(**doc)
    if session.status != "solved":
        raise HTTPException(status_code=409, detail="Only solved sessions can be sent to Notion")

    cfg = await db.notion_config.find_one({"key": "notion"})
    if not cfg or not cfg.get("log_page_id"):
        raise HTTPException(status_code=409, detail="Pick a Notion log page first")

    turns = await db.collab_turns.find({"session_id": session_id}).sort("turn_number", ASCENDING).to_list(200)
    if not turns:
        raise HTTPException(status_code=409, detail="This session has no turns to export")
    final = turns[-1]
    models = {m["slug"]: m["name"] for m in await db.ai_models.find().to_list(50)}
    pair = f"{models.get(session.ai1_slug, session.ai1_slug)} + {models.get(session.ai2_slug, session.ai2_slug)}"
    stamp = utcnow().strftime("%Y-%m-%d %H:%M UTC")

    children = [
        {"object": "block", "type": "heading_2", "heading_2": {"rich_text": _rich(session.question[:300])}},
        {
            "object": "block",
            "type": "paragraph",
            "paragraph": {
                "rich_text": [
                    {
                        "type": "text",
                        "text": {"content": f"Solved in {session.turns_used} turns by {pair} Â· final answer from {final['model_name']} Â· {stamp}"},
                        "annotations": {"italic": True, "color": "gray"},
                    }
                ]
            },
        },
        *_paragraphs(final["content"]),
        {"object": "block", "type": "divider", "divider": {}},
    ]
    await _notion("PATCH", f"/blocks/{cfg['log_page_id']}/children", json={"children": children[:100]})

    now = utcnow()
    await db.collab_sessions.update_one({"id": session_id}, {"$set": {"notion_exported_at": now}})
    return NotionExportResult(
        ok=True,
        page_title=cfg.get("log_page_title") or "Notion",
        page_url=cfg.get("log_page_url") or "",
        exported_at=now,
    )


async def sync_pin_to_notion(note: dict) -> tuple[datetime | None, str | None]:
    """Append a pinned board note to the Notion log (kept there as history, even after unpin).

    Never raises â€” a pin must succeed even when Notion is unreachable. Returns (synced_at, error).
    """
    if not os.environ.get("NOTION_CONNECTION_ID"):
        return None, "Notion is not connected"
    cfg = await db.notion_config.find_one({"key": "notion"})
    if not cfg or not cfg.get("log_page_id"):
        return None, "Pick a Notion log page to sync pins"
    stamp = utcnow().strftime("%Y-%m-%d %H:%M UTC")
    block = {
        "object": "block",
        "type": "callout",
        "callout": {
            "icon": {"type": "emoji", "emoji": "\U0001F4CC"},
            "color": "yellow_background",
            "rich_text": [
                {
                    "type": "text",
                    "text": {"content": f"Pinned instruction Â· {note.get('author', 'You')} Â· {stamp}\n"},
                    "annotations": {"bold": True},
                },
                *_rich(note.get("text", "")),
            ],
        },
    }
    try:
        await _notion("PATCH", f"/blocks/{cfg['log_page_id']}/children", json={"children": [block]})
    except HTTPException as exc:
        return None, str(exc.detail)
    now = utcnow()
    await db.board_notes.update_one({"id": note["id"]}, {"$set": {"notion_synced_at": now}})
    return now, None

