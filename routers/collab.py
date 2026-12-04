"""AI-to-AI talking - the solve-until-done collaboration loop.

The loop lives on the frontend: it calls POST /collab/{id}/turn repeatedly.
Each turn alternates speakers, critiques the previous message, and ends with a
parsed verdict; the session closes on SOLVED, the turn cap, or a manual stop.
"""

import logging
import re

from fastapi import APIRouter, HTTPException
from pymongo import ASCENDING, DESCENDING

from lib.ai import run_completion, status_phrase
from lib.board_context import PINNED_PREFIX, pinned_board_block
from lib.db import db
from models.hub import (
    CollabCreate,
    CollabDetail,
    CollabSession,
    CollabTurn,
    CollabTurnResult,
    utcnow,
)

router = APIRouter()
logger = logging.getLogger(__name__)

VERDICT_RE = re.compile(r"VERDICT:\s*(SOLVED|IN_PROGRESS)", re.IGNORECASE)

COLLAB_SYSTEM = (
    "You are {name}, one of two AIs in PromptPond's solve-until-done collaboration. {persona} "
    "Work with the other AI: critique, correct, or extend the previous message and push toward "
    "one final correct answer. Keep each turn under 220 words. "
    "End every turn with exactly one final line: 'VERDICT: SOLVED' if the question now has a "
    "complete, correct answer, otherwise 'VERDICT: IN_PROGRESS'."
)


def _parse_verdict(text: str) -> tuple[str, str]:
    """Returns (display_text, verdict); the verdict line is stripped from the display."""
    verdict = "in_progress"
    matches = VERDICT_RE.findall(text)
    if matches:
        verdict = matches[-1].lower()
    display = VERDICT_RE.sub("", text).strip()
    display = re.sub(r"\n{3,}", "\n\n", display).strip()
    return display, verdict


@router.post("/collab", response_model=CollabSession)
async def create_session(req: CollabCreate):
    question = req.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question is empty")
    if req.ai1_slug == req.ai2_slug:
        raise HTTPException(status_code=400, detail="Pick two different AIs")

    model_docs = await db.ai_models.find().to_list(50)
    by_slug = {m["slug"]: m for m in model_docs}
    for slug in (req.ai1_slug, req.ai2_slug):
        m = by_slug.get(slug)
        if not m:
            raise HTTPException(status_code=404, detail=f"Unknown model: {slug}")
        if m.get("status") != "ready":
            raise HTTPException(status_code=400, detail=f"{m['name']} is {status_phrase(m)} right now")

    session = CollabSession(
        question=question,
        ai1_slug=req.ai1_slug,
        ai2_slug=req.ai2_slug,
        max_turns=req.max_turns,
    )
    if req.parent_id:
        parent = await db.collab_sessions.find_one({"id": req.parent_id})
        if not parent:
            raise HTTPException(status_code=404, detail="Parent session not found")
        last = await db.collab_turns.find({"session_id": req.parent_id}).sort("turn_number", DESCENDING).to_list(1)
        session.parent_id = req.parent_id
        session.seed_answer = last[0]["content"][:3000] if last else None
    await db.collab_sessions.insert_one(session.model_dump())
    return session


@router.get("/collab", response_model=list[CollabSession])
async def list_sessions():
    docs = await db.collab_sessions.find().sort("created_at", DESCENDING).to_list(20)
    return [CollabSession(**d) for d in docs]


@router.get("/collab/{session_id}", response_model=CollabDetail)
async def get_session(session_id: str):
    doc = await db.collab_sessions.find_one({"id": session_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Session not found")
    turns = await db.collab_turns.find({"session_id": session_id}).sort("turn_number", ASCENDING).to_list(200)
    return CollabDetail(session=CollabSession(**doc), turns=[CollabTurn(**t) for t in turns])


@router.post("/collab/{session_id}/turn", response_model=CollabTurnResult)
async def post_turn(session_id: str):
    doc = await db.collab_sessions.find_one({"id": session_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Session not found")
    session = CollabSession(**doc)
    if session.status != "running":
        raise HTTPException(status_code=409, detail=f"Session is {session.status}")

    turns_docs = await db.collab_turns.find({"session_id": session_id}).sort("turn_number", ASCENDING).to_list(200)
    turn_number = len(turns_docs) + 1
    if turn_number > session.max_turns:
        session.status = "capped"
        session.updated_at = utcnow()
        await db.collab_sessions.update_one(
            {"id": session_id}, {"$set": {"status": "capped", "updated_at": session.updated_at}}
        )
        raise HTTPException(status_code=409, detail="Reached the max-turn cap")

    speaker_slug = session.ai1_slug if turn_number % 2 == 1 else session.ai2_slug
    other_slug = session.ai2_slug if turn_number % 2 == 1 else session.ai1_slug

    model_docs = await db.ai_models.find().to_list(50)
    by_slug = {m["slug"]: m for m in model_docs}
    speaker = by_slug.get(speaker_slug)
    other = by_slug.get(other_slug)
    if not speaker or not other or speaker.get("status") != "ready":
        raise HTTPException(status_code=409, detail=f"{speaker_slug} is not available")

    lines = [f"Question from the user: {session.question}", ""]
    if session.seed_answer:
        lines.extend(
            [
                "This continues an earlier collaboration. Its final answer was:",
                session.seed_answer,
                "Build on that answer for the question above - keep what is right, fix or extend the rest.",
                "",
            ]
        )
    lines.append("Transcript so far:")
    if turns_docs:
        for t in turns_docs:
            lines.append(f"[turn {t['turn_number']}] {t['model_name']}: {t['content']}")
        lines.append("")
        lines.append(
            f"Your turn ({turn_number}/{session.max_turns}). Respond to {other['name']}'s latest message: "
            "correct mistakes, fill gaps, or improve the answer."
        )
    else:
        lines.append("(no turns yet - you open the discussion; the other AI will critique you next.)")
        lines.append("")
    lines.append(
        "If the solution is now complete and correct, lead with the final answer and end with "
        "'VERDICT: SOLVED'. If more work is needed, end with 'VERDICT: IN_PROGRESS'."
    )

    system = COLLAB_SYSTEM.format(name=speaker["name"], persona=speaker.get("persona", ""))
    pinned_block = await pinned_board_block()
    if pinned_block:
        system += PINNED_PREFIX + pinned_block
    try:
        text = await run_completion(speaker["provider_key"], speaker["model_name"], system, "\n".join(lines))
    except Exception as exc:
        logger.warning("collab turn failed for %s: %s", speaker_slug, exc)
        raise HTTPException(status_code=502, detail=f"{speaker['name']} failed to respond: {str(exc)[:150]}")

    display, verdict = _parse_verdict(text)
    turn = CollabTurn(
        session_id=session_id,
        turn_number=turn_number,
        model_slug=speaker_slug,
        model_name=speaker["name"],
        color=speaker["color"],
        content=display,
        verdict=verdict,
    )
    await db.collab_turns.insert_one(turn.model_dump())

    if verdict == "solved":
        session.status = "solved"
    elif turn_number >= session.max_turns:
        session.status = "capped"
    session.turns_used = turn_number
    session.updated_at = utcnow()
    # Status changes only land while the session is still running - a concurrent
    # manual stop must not be overwritten by an in-flight turn completing.
    status_set = {"turns_used": session.turns_used, "updated_at": session.updated_at}
    if session.status != "running":
        status_set["status"] = session.status
    await db.collab_sessions.update_one({"id": session_id, "status": "running"}, {"$set": status_set})
    return CollabTurnResult(session=session, turn=turn)


@router.post("/collab/{session_id}/stop", response_model=CollabSession)
async def stop_session(session_id: str):
    doc = await db.collab_sessions.find_one({"id": session_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Session not found")
    session = CollabSession(**doc)
    if session.status == "running":
        session.status = "stopped"
        session.updated_at = utcnow()
        await db.collab_sessions.update_one(
            {"id": session_id}, {"$set": {"status": "stopped", "updated_at": session.updated_at}}
        )
    return session

