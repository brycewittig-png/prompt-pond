"""The AI Board â€” a shared scratchpad (the ai-board.md equivalent).

Pinned notes sort first and are injected into every AI's context as standing
instructions (see lib/board_context.py). Each time a note becomes pinned it is
also appended to the Notion log page (history â€” unpinning leaves it there).
"""

from fastapi import APIRouter, HTTPException
from pymongo import DESCENDING

from lib.db import db
from models.hub import BoardCreate, BoardNote, BoardPatch
from routers.notion import sync_pin_to_notion

router = APIRouter()


@router.get("/board", response_model=list[BoardNote])
async def list_notes():
    docs = (
        await db.board_notes.find()
        .sort([("pinned", DESCENDING), ("created_at", DESCENDING)])
        .to_list(50)
    )
    return [BoardNote(**d) for d in docs]


@router.post("/board", response_model=BoardNote)
async def add_note(req: BoardCreate):
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Note is empty")
    note = BoardNote(author=req.author.strip() or "You", text=text, pinned=req.pinned)
    await db.board_notes.insert_one(note.model_dump(exclude={"notion_sync_error"}))
    if note.pinned:
        note.notion_synced_at, note.notion_sync_error = await sync_pin_to_notion(note.model_dump())
    return note


@router.patch("/board/{note_id}", response_model=BoardNote)
async def patch_note(note_id: str, req: BoardPatch):
    before = await db.board_notes.find_one({"id": note_id})
    if not before:
        raise HTTPException(status_code=404, detail="Note not found")
    await db.board_notes.update_one({"id": note_id}, {"$set": {"pinned": req.pinned}})
    note = BoardNote(**{**before, "pinned": req.pinned})
    if req.pinned and not before.get("pinned"):  # only a fresh pin is copied to Notion
        note.notion_synced_at, note.notion_sync_error = await sync_pin_to_notion(note.model_dump())
    return note


@router.delete("/board/{note_id}")
async def delete_note(note_id: str):
    res = await db.board_notes.delete_one({"id": note_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Note not found")
    return {"deleted": True}

