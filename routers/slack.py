"""Slack Answers â€” post a solved AI-to-AI answer to a channel the user picks.

Uses the Emergent Slack bot via the connector token. Every post starts from a
button click; the last-used channel is remembered for convenience.
"""

import os

from fastapi import APIRouter, HTTPException
from pymongo import ASCENDING

from lib.connectors import ConnectorError, call_provider
from lib.db import db
from models.hub import CollabSession, SlackChannel, SlackConfig, SlackPostRequest, SlackPostResult, utcnow

router = APIRouter()

SLACK = "https://slack.com/api"
TEXT_CAP = 2800  # keep well under Slack's per-section limits

CONNECTOR_MESSAGES = {
    "connection_expired": "Slack access expired â€” reconnect Slack in the chat.",
    "connection_not_found": "Slack is not connected â€” connect Slack in the chat.",
    "forbidden": "This Slack connection belongs to a different account.",
    "rate_limited": "Slack is busy â€” try again in a moment.",
}
SLACK_ERRORS = {
    "missing_scope": "PromptPond lacks that Slack permission â€” reconnect Slack in the chat to allow it.",
    "not_in_channel": "The Emergent bot isn't in that private channel â€” add the Emergent app to it in Slack.",
    "channel_not_found": "That channel wasn't found â€” for a private channel, add the Emergent app to it in Slack.",
    "is_archived": "That channel is archived.",
}


def _connection_id() -> str:
    cid = os.environ.get("SLACK_CONNECTION_ID", "")
    if not cid:
        raise HTTPException(status_code=409, detail="Slack is not connected â€” connect Slack in the chat.")
    return cid


async def _slack(method: str, path: str, **kwargs) -> dict:
    try:
        r = await call_provider(_connection_id(), method, f"{SLACK}{path}", **kwargs)
    except ConnectorError as exc:
        raise HTTPException(
            status_code=409 if exc.code in CONNECTOR_MESSAGES else 502,
            detail=CONNECTOR_MESSAGES.get(exc.code, "Slack is unavailable right now â€” try again later."),
        )
    try:
        body = r.json()
    except Exception:
        raise HTTPException(status_code=502, detail=f"Slack returned HTTP {r.status_code}")
    if not body.get("ok"):  # Slack answers 200 with ok:false
        err = body.get("error", "unknown_error")
        raise HTTPException(status_code=502, detail=SLACK_ERRORS.get(err, f"Slack error: {err}"))
    return body


@router.get("/slack/config", response_model=SlackConfig)
async def get_config():
    doc = await db.slack_config.find_one({"key": "slack"}) or {}
    return SlackConfig(
        connected=bool(os.environ.get("SLACK_CONNECTION_ID")),
        last_channel_id=doc.get("last_channel_id"),
        last_channel_name=doc.get("last_channel_name"),
    )


@router.get("/slack/channels", response_model=list[SlackChannel])
async def list_channels():
    channels: list[SlackChannel] = []
    cursor = ""
    for _ in range(5):  # up to 1000 channels
        params = {"types": "public_channel,private_channel", "limit": 200, "exclude_archived": "true"}
        if cursor:
            params["cursor"] = cursor
        body = await _slack("GET", "/conversations.list", params=params)
        for c in body.get("channels", []):
            channels.append(
                SlackChannel(id=c["id"], name=c.get("name", c["id"]), is_private=bool(c.get("is_private")))
            )
        cursor = (body.get("response_metadata") or {}).get("next_cursor", "")
        if not cursor:
            break
    return sorted(channels, key=lambda c: c.name)


def _message_blocks(session: CollabSession, final: dict, pair: str) -> list[dict]:
    answer = final["content"]
    if len(answer) > TEXT_CAP:
        answer = answer[:TEXT_CAP] + "â€¦"
    return [
        {"type": "header", "text": {"type": "plain_text", "text": "Solved in PromptPond", "emoji": True}},
        {"type": "section", "text": {"type": "mrkdwn", "text": f"*Question:* {session.question[:500]}"}},
        {"type": "section", "text": {"type": "mrkdwn", "text": answer}},
        {
            "type": "context",
            "elements": [
                {
                    "type": "mrkdwn",
                    "text": f"Solved in {session.turns_used} turns by {pair} Â· final answer from {final['model_name']}",
                }
            ],
        },
    ]


@router.post("/collab/{session_id}/slack", response_model=SlackPostResult)
async def post_to_slack(session_id: str, req: SlackPostRequest):
    doc = await db.collab_sessions.find_one({"id": session_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Session not found")
    session = CollabSession(**doc)
    if session.status != "solved":
        raise HTTPException(status_code=409, detail="Only solved sessions can be posted to Slack")
    if not req.channel_id.strip():
        raise HTTPException(status_code=400, detail="Pick a Slack channel")

    turns = await db.collab_turns.find({"session_id": session_id}).sort("turn_number", ASCENDING).to_list(200)
    if not turns:
        raise HTTPException(status_code=409, detail="This session has no turns to post")
    final = turns[-1]
    models = {m["slug"]: m["name"] for m in await db.ai_models.find().to_list(50)}
    pair = f"{models.get(session.ai1_slug, session.ai1_slug)} + {models.get(session.ai2_slug, session.ai2_slug)}"

    body = await _slack(
        "POST",
        "/chat.postMessage",
        json={
            "channel": req.channel_id,
            "text": f"Solved in PromptPond: {session.question[:200]}",  # notification fallback
            "blocks": _message_blocks(session, final, pair),
            "unfurl_links": False,
        },
    )
    now = utcnow()
    await db.collab_sessions.update_one({"id": session_id}, {"$set": {"slack_posted_at": now}})
    await db.slack_config.update_one(
        {"key": "slack"},
        {"$set": {"key": "slack", "last_channel_id": req.channel_id, "last_channel_name": req.channel_name}},
        upsert=True,
    )
    return SlackPostResult(ok=True, channel_id=body.get("channel", req.channel_id), ts=body.get("ts", ""), posted_at=now)

