"""Live gateway tools for chat â€” a prompt-level tool loop over the MCP bridge.

Each AI sees the gateway's tool list and may answer with a single
`TOOL_CALL {"name": ..., "arguments": {...}}` line. The backend runs the call
through the bridge, feeds the result back, and repeats up to MAX_CALLS times.

With the safety switch on (require_tool_approval), EVERY tool call pauses:
the loop returns a pending call plus its resumable state, and the user's
Approve/Deny decision resumes it via resume_loop().
"""

import json
import logging
import re
from dataclasses import dataclass, field

from fastapi import HTTPException

from lib.ai import run_completion
from models.hub import GatewayRpcRequest, ToolCallRecord
from routers.gateway import gateway_rpc

logger = logging.getLogger(__name__)

MAX_CALLS = 3
TOOL_RE = re.compile(r"TOOL_CALL\s*(\{.*\})", re.DOTALL)
OUTPUT_CAP = 3000


@dataclass
class LoopState:
    provider_key: str
    model_name: str
    system: str
    convo: str
    tool_names: list[str]
    records: list[ToolCallRecord] = field(default_factory=list)


@dataclass
class LoopResult:
    text: str
    records: list[ToolCallRecord]
    pending: ToolCallRecord | None = None
    state: LoopState | None = None  # set only when pending


async def fetch_tools() -> list[dict]:
    """Gateway tools, or [] when the gateway is unreachable â€” chat still works without them."""
    try:
        res = await gateway_rpc(GatewayRpcRequest(method="tools/list"))
    except HTTPException:
        return []
    if not res.ok or not isinstance(res.result, dict):
        return []
    return [t for t in res.result.get("tools", []) if isinstance(t, dict) and t.get("name")]


def tools_prompt(tools: list[dict]) -> str:
    lines = [
        "You can use live tools from the user's MCP gateway. To call one, reply with ONLY this single line "
        "and nothing else:",
        'TOOL_CALL {"name": "<tool name>", "arguments": {...}}',
        f"You will get the result and can call again (max {MAX_CALLS} calls), then give your final answer "
        "as normal text. Only call a tool when it genuinely helps.",
        "Available tools:",
    ]
    for t in tools[:40]:
        schema = json.dumps(t.get("inputSchema", {}))[:300]
        lines.append(f"- {t['name']}: {(t.get('description') or '')[:160]} | input schema: {schema}")
    return "\n".join(lines)


def _tool_output(result: object) -> str:
    if isinstance(result, dict) and isinstance(result.get("content"), list):
        parts = [c.get("text", "") for c in result["content"] if isinstance(c, dict)]
        text = "\n".join(p for p in parts if p)
        if text:
            return text[:OUTPUT_CAP]
    return json.dumps(result)[:OUTPUT_CAP]


def _parse_call(text: str) -> tuple[str, dict] | None:
    m = TOOL_RE.search(text)
    if not m:
        return None
    try:
        call = json.loads(m.group(1))
        name = str(call.get("name", ""))
        args = call.get("arguments") or {}
        return name, args if isinstance(args, dict) else {}
    except Exception:
        return "", {}


async def _execute(name: str, args: dict, names: list[str]) -> ToolCallRecord:
    if name not in names:
        return ToolCallRecord(name=name or "?", arguments=args, ok=False, output="Unknown tool or bad TOOL_CALL JSON")
    try:
        res = await gateway_rpc(GatewayRpcRequest(method="tools/call", params={"name": name, "arguments": args}))
        return ToolCallRecord(
            name=name, arguments=args, ok=res.ok, output=_tool_output(res.result) if res.ok else res.detail
        )
    except HTTPException as exc:
        return ToolCallRecord(name=name, arguments=args, ok=False, output=str(exc.detail))


def _feedback(rec: ToolCallRecord, denied: bool = False) -> str:
    if denied:
        return (
            f"\n\n[You asked to call tool {rec.name} with {json.dumps(rec.arguments)[:300]}, but the user DENIED it.]\n"
            "Do not retry that call. Answer as best you can without it."
        )
    return (
        f"\n\n[You called tool {rec.name} with {json.dumps(rec.arguments)[:300]}]\n"
        f"[Tool {'result' if rec.ok else 'error'}]:\n{rec.output}\n\n"
        "Continue: call another tool if truly needed, otherwise give your final answer now."
    )


async def _loop(state: LoopState, require_approval: bool) -> LoopResult:
    for _ in range(MAX_CALLS + 2):
        text = await run_completion(state.provider_key, state.model_name, state.system, state.convo)
        call = _parse_call(text)
        if call is None or len(state.records) >= MAX_CALLS:
            return LoopResult(text=TOOL_RE.sub("", text).strip() or text, records=state.records)
        name, args = call
        if require_approval and name in state.tool_names:
            pending = ToolCallRecord(name=name, arguments=args, ok=False, output="")
            lead = TOOL_RE.sub("", text).strip()
            return LoopResult(text=lead, records=state.records, pending=pending, state=state)
        rec = await _execute(name, args, state.tool_names)
        state.records.append(rec)
        state.convo += _feedback(rec)
    return LoopResult(text="I ran out of tool calls before finishing.", records=state.records)


async def complete_with_tools(
    provider_key: str, model_name: str, system: str, prompt: str, tools: list[dict], require_approval: bool = False
) -> LoopResult:
    if not tools:
        text = await run_completion(provider_key, model_name, system, prompt)
        return LoopResult(text=text, records=[])
    state = LoopState(
        provider_key=provider_key,
        model_name=model_name,
        system=system + "\n\n" + tools_prompt(tools),
        convo=prompt,
        tool_names=[t["name"] for t in tools],
    )
    return await _loop(state, require_approval)


async def resume_loop(state: LoopState, pending: ToolCallRecord, approve: bool, require_approval: bool) -> LoopResult:
    if approve:
        rec = await _execute(pending.name, pending.arguments, state.tool_names)
        state.records.append(rec)
        state.convo += _feedback(rec)
    else:
        rec = ToolCallRecord(name=pending.name, arguments=pending.arguments, ok=False, output="Denied by you")
        state.records.append(rec)
        state.convo += _feedback(rec, denied=True)
    return await _loop(state, require_approval)


def state_to_doc(state: LoopState) -> dict:
    return {
        "provider_key": state.provider_key,
        "model_name": state.model_name,
        "system": state.system,
        "convo": state.convo,
        "tool_names": state.tool_names,
        "records": [r.model_dump() for r in state.records],
    }


def state_from_doc(doc: dict) -> LoopState:
    return LoopState(
        provider_key=doc["provider_key"],
        model_name=doc["model_name"],
        system=doc["system"],
        convo=doc["convo"],
        tool_names=list(doc.get("tool_names", [])),
        records=[ToolCallRecord(**r) for r in doc.get("records", [])],
    )

