"""The AI chat box - solo (one AI) or group (selected AIs answer in turn)."""

import logging

from fastapi import APIRouter, HTTPException
from pymongo import DESCENDING

from lib.ai import DEFAULT_SYSTEM, status_phrase
from lib.board_context import PINNED_PREFIX, pinned_board_block
from lib.chat_tools import complete_with_tools, fetch_tools, resume_loop, state_from_doc, state_to_doc
from lib.db import db
from models.hub import ChatMessage, ChatReply, ChatRequest, ToolCallRecord, ToolDecision, utcnow
from routers.settings import load_settings

router = APIRouter()
logger = logging.getLogger(__name__)

HISTORY_LIMIT = 14
GROUP_CAP = 3


def _transcript_lines(docs: list[dict]) -> list[str]:
    lines = []
    for d in docs:
        if d["role"] == "user":
            lines.append(f"User: {d['content']}")
        else:
            lines.append(f"{d.get('model_name') or 'AI'}: {d['content']}")
    return lines


LIVE_FILTER = {"deleted": {"$ne": True}}


@router.post("/chat", response_model=ChatReply)
async def post_chat(req: ChatRequest):
    content = req.content.strip()
    if not content:
        raise HTTPException(status_code=400, detail="Message content is empty")
    mode = req.mode if req.mode in ("solo", "group") else "solo"

    model_docs = await db.ai_models.find().to_list(50)
    by_slug = {m["slug"]: m for m in model_docs}

    if mode == "group":
        wanted = [s for s in req.group_slugs if s in by_slug]
        targets = [s for s in wanted if by_slug[s].get("status") == "ready"][:GROUP_CAP]
        if not targets:
            raise HTTPException(status_code=400, detail="None of the selected AIs are available")
    else:
        slug = req.model_slug or "claude"
        m = by_slug.get(slug)
        if not m:
            raise HTTPException(status_code=404, detail=f"Unknown model: {slug}")
        if m.get("status") != "ready":
            raise HTTPException(status_code=400, detail=f"{m['name']} is {status_phrase(m)} right now")
        targets = [slug]

    recent = await db.chat_messages.find(LIVE_FILTER).sort("created_at", DESCENDING).to_list(HISTORY_LIMIT)
    recent = list(reversed(recent))

    user_msg = ChatMessage(role="user", content=content, mode=mode)
    await db.chat_messages.insert_one(user_msg.model_dump())
    saved = [user_msg]
    transcript = recent + [user_msg.model_dump()]

    pinned_block = await pinned_board_block()
    tools = await fetch_tools() if req.use_tools else []
    require_approval = (await load_settings()).require_tool_approval

    for slug in targets:
        m = by_slug[slug]
        system = DEFAULT_SYSTEM.format(name=m["name"], persona=m.get("persona", ""))
        if pinned_block:
            system += PINNED_PREFIX + pinned_block
        prompt_lines = ["Conversation so far:"]
        prompt_lines.extend(_transcript_lines(transcript))
        if len(saved) > 1:
            prompt_lines.append("")
            prompt_lines.append(
                "Your fellow AIs already replied above. Add something new: "
                "build on or respectfully challenge what they said."
            )
        prompt_lines.append("")
        prompt_lines.append(f"Write your reply as {m['name']} now. Reply with your message only.")
        tool_records = []
        result = None
        try:
            result = await complete_with_tools(
                m["provider_key"], m["model_name"], system, "\n".join(prompt_lines), tools, require_approval
            )
            text, tool_records = result.text, result.records
        except Exception as exc:
            logger.warning("chat completion failed for %s: %s", slug, exc)
            text = f"[unavailable] {m['name']} could not respond just now ({str(exc)[:120]})."
        pending = result.pending if result else None
        reply = ChatMessage(
            role="assistant",
            content=text or (f"I'd like to run {pending.name} - approve it below." if pending else ""),
            model_slug=slug,
            model_name=m["name"],
            color=m["color"],
            mode=mode,
            tool_calls=tool_records,
            pending_tool=pending,
        )
        await db.chat_messages.insert_one(reply.model_dump())
        if pending and result and result.state:
            await db.tool_runs.insert_one(
                {
                    "message_id": reply.id,
                    "status": "pending",
                    "lead_text": text,
                    "pending": pending.model_dump(),
                    "state": state_to_doc(result.state),
                    "created_at": utcnow(),
                }
            )
        saved.append(reply)
        transcript.append(reply.model_dump())  # later AIs in the group see this reply

    return ChatReply(messages=saved)


@router.post("/chat/messages/{message_id}/tool-decision", response_model=ChatMessage)
async def decide_tool(message_id: str, req: ToolDecision):
    """Approve or deny a paused tool call; the AI's loop resumes from where it stopped."""
    run = await db.tool_runs.find_one_and_update(
        {"message_id": message_id, "status": "pending"},
        {"$set": {"status": "running"}},
    )
    if not run:
        raise HTTPException(status_code=409, detail="No tool call is waiting on that message")
    msg_doc = await db.chat_messages.find_one({"id": message_id})
    if not msg_doc:
        raise HTTPException(status_code=404, detail="Message not found")

    require_approval = (await load_settings()).require_tool_approval
    state = state_from_doc(run["state"])
    pending = ToolCallRecord(**run["pending"])
    try:
        result = await resume_loop(state, pending, req.approve, require_approval)
    except Exception as exc:
        logger.warning("tool resume failed for %s: %s", message_id, exc)
        await db.tool_runs.update_one({"_id": run["_id"]}, {"$set": {"status": "pending"}})
        raise HTTPException(status_code=502, detail=f"The AI could not continue: {str(exc)[:150]}")

    lead = (run.get("lead_text") or "").strip()
    text = result.text or (f"I'd like to run {result.pending.name} - approve it below." if result.pending else "")
    content = f"{lead}\n\n{text}".strip() if lead and lead != text else text
    update = {
        "content": content,
        "tool_calls": [r.model_dump() for r in result.records],
        "pending_tool": result.pending.model_dump() if result.pending else None,
    }
    await db.chat_messages.update_one({"id": message_id}, {"$set": update})
    if result.pending and result.state:
        await db.tool_runs.update_one(
            {"_id": run["_id"]},
            {"$set": {"status": "pending", "lead_text": content, "pending": result.pending.model_dump(), "state": state_to_doc(result.state)}},
        )
    else:
        await db.tool_runs.update_one({"_id": run["_id"]}, {"$set": {"status": "done", "finished_at": utcnow()}})
    return ChatMessage(**{**msg_doc, **update})


@router.get("/chat/history", response_model=list[ChatMessage])
async def get_chat_history(limit: int = 100):
    limit = max(1, min(limit, 300))
    docs = await db.chat_messages.find(LIVE_FILTER).sort("created_at", DESCENDING).to_list(limit)
    docs = list(reversed(docs))
    return [ChatMessage(**d) for d in docs]


@router.delete("/chat/history")
async def clear_chat_history():
    """Explicit user action: soft-delete the transcript, nothing is hard-deleted."""
    await db.chat_messages.update_many({}, {"$set": {"deleted": True}})
    return {"cleared": True}

