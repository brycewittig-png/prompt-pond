// Hand-written mirrors of the Pydantic models in backend/models/hub.py.
// Nothing infers across the Python boundary â€” keep these in sync in the same edit.

export interface AIModel {
  id: string;
  slug: string;
  name: string;
  provider: string;
  provider_key: string;
  model_name: string;
  color: string;
  color_deep: string;
  status: "ready" | "offline" | "cooldown";
  cooldown_until: string | null;
  persona: string;
  description: string;
  cost_tier: "standard" | "low" | "free";
  order: number;
}

export interface ToolCallRecord {
  name: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  output: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  model_slug: string | null;
  model_name: string | null;
  color: string | null;
  mode: "solo" | "group";
  tool_calls: ToolCallRecord[];
  pending_tool: ToolCallRecord | null;
  deleted: boolean;
  created_at: string;
}

export interface ChatRequest {
  content: string;
  mode: "solo" | "group";
  model_slug?: string | null;
  group_slugs?: string[];
  use_tools?: boolean;
}

export interface ChatReply {
  messages: ChatMessage[];
}

export interface CollabSession {
  id: string;
  question: string;
  ai1_slug: string;
  ai2_slug: string;
  max_turns: number;
  status: "running" | "solved" | "stopped" | "capped";
  turns_used: number;
  parent_id: string | null;
  seed_answer: string | null;
  notion_exported_at: string | null;
  slack_posted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CollabCreate {
  question: string;
  ai1_slug: string;
  ai2_slug: string;
  max_turns: number;
  parent_id?: string | null;
}

export interface CollabTurn {
  id: string;
  session_id: string;
  turn_number: number;
  model_slug: string;
  model_name: string;
  color: string;
  content: string;
  verdict: "solved" | "in_progress";
  created_at: string;
}

export interface CollabTurnResult {
  session: CollabSession;
  turn: CollabTurn;
}

export interface CollabDetail {
  session: CollabSession;
  turns: CollabTurn[];
}

export interface BoardNote {
  id: string;
  author: string;
  text: string;
  pinned: boolean;
  notion_synced_at: string | null;
  notion_sync_error: string | null;
  created_at: string;
}

export interface GatewayStatus {
  url: string;
  online: boolean;
  latency_ms: number | null;
  detail: string;
}

export interface SystemStatus {
  mcp_gateway: GatewayStatus;
  mongo_online: boolean;
  models_ready: number;
  models_total: number;
  server_time: string;
}

export interface GatewayConfig {
  mcp_url: string;
  updated_at: string | null;
}

export interface GatewayRpcResult {
  ok: boolean;
  detail: string;
  result: unknown;
}

export interface NotionPage {
  id: string;
  title: string;
  url: string;
}

export interface NotionConfig {
  connected: boolean;
  log_page_id: string | null;
  log_page_title: string | null;
  log_page_url: string | null;
}

export interface NotionExportResult {
  ok: boolean;
  page_title: string;
  page_url: string;
  exported_at: string;
}

export interface ToolDecision {
  approve: boolean;
}

export interface AppSettings {
  require_tool_approval: boolean;
}

export interface OllamaConfig {
  enabled: boolean;
  base_url: string;
  model: string;
}

export interface OllamaProbeResult {
  ok: boolean;
  detail: string;
  models: string[];
}

export interface SlackChannel {
  id: string;
  name: string;
  is_private: boolean;
}

export interface SlackConfig {
  connected: boolean;
  last_channel_id: string | null;
  last_channel_name: string | null;
}

export interface SlackPostRequest {
  channel_id: string;
  channel_name: string;
}

export interface SlackPostResult {
  ok: boolean;
  channel_id: string;
  ts: string;
  posted_at: string;
}

