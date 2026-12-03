"""PromptPond domain models â€” the Pydantic side of the typed-fetch boundary."""

import uuid
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, Field


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


class AIModel(BaseModel):
    id: str = Field(default_factory=new_id)
    slug: str
    name: str
    provider: str
    provider_key: str  # openai | anthropic | gemini | local | cli
    model_name: str = ""  # provider-side model id; empty when not callable
    color: str  # light accent hex â€” dots, bubbles, glow
    color_deep: str  # deep hex â€” gradient ends
    status: str = "ready"  # ready | offline | cooldown
    cooldown_until: str | None = None
    persona: str = ""
    description: str = ""
    cost_tier: str = "standard"  # standard | low | free
    order: int = 99


class ToolCallRecord(BaseModel):
    name: str
    arguments: dict = Field(default_factory=dict)
    ok: bool = True
    output: str = ""


class ChatMessage(BaseModel):
    id: str = Field(default_factory=new_id)
    role: str  # user | assistant
    content: str
    model_slug: str | None = None
    model_name: str | None = None
    color: str | None = None
    mode: str = "solo"  # solo | group
    tool_calls: list[ToolCallRecord] = Field(default_factory=list)
    pending_tool: ToolCallRecord | None = None  # set while a tool call waits for Approve/Deny
    deleted: bool = False  # soft delete â€” "clear transcript" flags, never hard-deletes
    created_at: datetime = Field(default_factory=utcnow)


class ChatRequest(BaseModel):
    content: str
    mode: str = "solo"
    model_slug: str | None = None
    group_slugs: list[str] = Field(default_factory=list)
    use_tools: bool = False


class ChatReply(BaseModel):
    messages: list[ChatMessage]


class CollabSession(BaseModel):
    id: str = Field(default_factory=new_id)
    question: str
    ai1_slug: str
    ai2_slug: str
    max_turns: int = 6
    status: str = "running"  # running | solved | stopped | capped
    turns_used: int = 0
    parent_id: str | None = None  # set when continued from an earlier session
    seed_answer: str | None = None  # that session's final answer, fed into the new one
    notion_exported_at: datetime | None = None
    slack_posted_at: datetime | None = None
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class CollabCreate(BaseModel):
    question: str
    ai1_slug: str
    ai2_slug: str
    max_turns: int = Field(default=6, ge=2, le=12)
    parent_id: str | None = None


class CollabTurn(BaseModel):
    id: str = Field(default_factory=new_id)
    session_id: str
    turn_number: int
    model_slug: str
    model_name: str
    color: str
    content: str
    verdict: str = "in_progress"  # solved | in_progress
    created_at: datetime = Field(default_factory=utcnow)


class CollabTurnResult(BaseModel):
    session: CollabSession
    turn: CollabTurn


class CollabDetail(BaseModel):
    session: CollabSession
    turns: list[CollabTurn]


class BoardNote(BaseModel):
    id: str = Field(default_factory=new_id)
    author: str = "You"
    text: str
    pinned: bool = False  # pinned notes are injected into every AI's context
    notion_synced_at: datetime | None = None  # last time this pin was copied to the Notion log
    notion_sync_error: str | None = None  # response-only: why a pin could not reach Notion
    created_at: datetime = Field(default_factory=utcnow)


class BoardCreate(BaseModel):
    author: str = "You"
    text: str
    pinned: bool = False


class GatewayStatus(BaseModel):
    url: str
    online: bool
    latency_ms: int | None = None
    detail: str = ""


class SystemStatus(BaseModel):
    mcp_gateway: GatewayStatus
    mongo_online: bool
    models_ready: int
    models_total: int
    server_time: datetime = Field(default_factory=utcnow)


class ModelColorUpdate(BaseModel):
    color: str


class BoardPatch(BaseModel):
    pinned: bool


class GatewayConfigOut(BaseModel):
    mcp_url: str
    updated_at: datetime | None = None


class GatewayConfigUpdate(BaseModel):
    mcp_url: str


class GatewayRpcRequest(BaseModel):
    method: str
    params: dict | None = None


class GatewayRpcResult(BaseModel):
    ok: bool
    detail: str = ""
    result: Any = None


class NotionPage(BaseModel):
    id: str
    title: str
    url: str = ""


class NotionConfig(BaseModel):
    connected: bool
    log_page_id: str | None = None
    log_page_title: str | None = None
    log_page_url: str | None = None


class NotionConfigUpdate(BaseModel):
    log_page_id: str


class NotionExportResult(BaseModel):
    ok: bool
    page_title: str
    page_url: str = ""
    exported_at: datetime


class ToolDecision(BaseModel):
    approve: bool


class AppSettings(BaseModel):
    require_tool_approval: bool = False


class OllamaConfig(BaseModel):
    enabled: bool
    base_url: str = ""
    model: str = ""


class OllamaProbe(BaseModel):
    base_url: str


class OllamaProbeResult(BaseModel):
    ok: bool
    detail: str
    models: list[str] = Field(default_factory=list)


class OllamaConfigUpdate(BaseModel):
    base_url: str
    model: str


class SlackChannel(BaseModel):
    id: str
    name: str
    is_private: bool = False


class SlackConfig(BaseModel):
    connected: bool
    last_channel_id: str | None = None
    last_channel_name: str | None = None


class SlackPostRequest(BaseModel):
    channel_id: str
    channel_name: str = ""


class SlackPostResult(BaseModel):
    ok: bool
    channel_id: str
    ts: str = ""
    posted_at: datetime

