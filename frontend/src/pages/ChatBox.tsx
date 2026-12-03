import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { motion } from "motion/react";
import { Pin, Send, ShieldCheck, Trash2, Wrench } from "lucide-react";
import { toast } from "sonner";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import type {
  AIModel,
  AppSettings,
  BoardNote,
  ChatMessage,
  ChatReply,
  ChatRequest,
  ToolCallRecord,
} from "@/lib/types";
import ModelPill from "@/components/ModelPill";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

function ToolCallChips({ calls }: { calls: ToolCallRecord[] }) {
  if (calls.length === 0) return null;
  return (
    <div className="mb-2 space-y-1.5" data-testid="chat-tool-calls">
      {calls.map((c, i) => (
        <details
          key={i}
          className="rounded-lg border border-white/10 bg-[#091120] px-2.5 py-1.5"
          data-testid="chat-tool-call"
        >
          <summary className="cursor-pointer font-mono text-[11px] text-neutral-400">
            <Wrench size={11} className="mr-1 inline" />
            {c.name}
            <span className={c.ok ? "ml-2 text-emerald-300" : "ml-2 text-rose-300"}>{c.ok ? "ok" : "failed"}</span>
          </summary>
          <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-neutral-500">
            {JSON.stringify(c.arguments)}
            {"\nâ†’ "}
            {c.output}
          </pre>
        </details>
      ))}
    </div>
  );
}

function Bubble({
  message,
  onPin,
  pinning,
  onDecide,
  deciding,
}: {
  message: ChatMessage;
  onPin: (m: ChatMessage) => void;
  pinning: boolean;
  onDecide: (id: string, approve: boolean) => void;
  deciding: boolean;
}) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end" data-testid="chat-user-message">
        <div className="max-w-[80%] rounded-2xl border border-white/10 bg-secondary px-4 py-3">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-100">{message.content}</p>
        </div>
      </div>
    );
  }
  const color = message.color ?? "#d2a64b";
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", duration: 0.4 }}
      className="flex gap-3"
      data-testid="chat-ai-message"
    >
      <span
        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-[#091120] font-mono text-xs"
        style={{ borderColor: color, color }}
      >
        {(message.model_name ?? "?").slice(0, 1)}
      </span>
      <div
        className="max-w-[85%] rounded-2xl border border-white/10 bg-[#0c1830] px-4 py-3"
        style={{ borderLeft: `3px solid ${color}` }}
      >
        <div
          className="mb-1 flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider"
          style={{ color }}
        >
          <span>{message.model_name}</span>
          <span className="text-neutral-600">{format(new Date(message.created_at), "HH:mm")}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto text-neutral-500 hover:text-[#d2a64b]"
            data-testid={`chat-pin-${message.id}`}
            aria-label="Pin to AI Board"
            title="Pin to the AI Board as a standing instruction"
            disabled={pinning}
            onClick={() => onPin(message)}
          >
            <Pin size={12} />
          </Button>
        </div>
        <ToolCallChips calls={message.tool_calls ?? []} />
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-200">{message.content}</p>
        {message.pending_tool && (
          <div
            data-testid="chat-pending-tool"
            className="mt-3 rounded-xl border border-[#d2a64b]/40 bg-[#d2a64b]/10 px-3 py-2.5"
          >
            <p className="flex items-center gap-1.5 text-xs text-[#e5c583]">
              <ShieldCheck size={13} />
              Wants to run <span className="font-mono">{message.pending_tool.name}</span>
            </p>
            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-neutral-400">
              {JSON.stringify(message.pending_tool.arguments, null, 1)}
            </pre>
            <div className="mt-2 flex gap-2">
              <Button
                size="xs"
                data-testid={`chat-tool-approve-${message.id}`}
                disabled={deciding}
                onClick={() => onDecide(message.id, true)}
              >
                {deciding ? "Workingâ€¦" : "Approve"}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                data-testid={`chat-tool-deny-${message.id}`}
                disabled={deciding}
                onClick={() => onDecide(message.id, false)}
              >
                Deny
              </Button>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function ThinkingBubble({ model }: { model: AIModel }) {
  return (
    <div className="flex items-center gap-3" data-testid={`chat-thinking-${model.slug}`}>
      <span
        className="model-glow flex h-8 w-8 items-center justify-center rounded-full border bg-[#091120] font-mono text-xs"
        style={{ borderColor: model.color, color: model.color, "--model-color": model.color } as CSSProperties}
      >
        {model.name.slice(0, 1)}
      </span>
      <span className="font-mono text-xs text-neutral-400">{model.name} is thinkingâ€¦</span>
    </div>
  );
}

export default function ChatBox() {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"solo" | "group">("solo");
  const [soloSlug, setSoloSlug] = useState("claude");
  const [groupSlugs, setGroupSlugs] = useState<string[]>(["claude", "gpt"]);
  const [input, setInput] = useState("");
  const [useTools, setUseTools] = useState(false);
  const [pendingTargets, setPendingTargets] = useState<string[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const modelsQuery = useQuery({
    queryKey: ["models"],
    queryFn: () => apiGet<AIModel[]>("/models"),
    retry: false,
  });
  const historyQuery = useQuery({
    queryKey: ["chat-history"],
    queryFn: () => apiGet<ChatMessage[]>("/chat/history"),
    retry: false,
  });

  const models = modelsQuery.data ?? [];
  const bySlug = useMemo(() => new Map(models.map((m) => [m.slug, m])), [models]);
  const messages = historyQuery.data ?? [];

  const activeTargets =
    mode === "solo"
      ? [soloSlug]
      : groupSlugs.filter((s) => bySlug.get(s)?.status === "ready");

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, pendingTargets.length]);

  const send = useMutation({
    mutationFn: (payload: ChatRequest) => apiPost<ChatReply>("/chat", payload),
    onSuccess: () => {
      setInput("");
      setPendingTargets([]);
      qc.invalidateQueries({ queryKey: ["chat-history"] });
    },
    onError: () => {
      setPendingTargets([]);
      toast.error("The pond could not answer â€” check the dashboard status.");
    },
  });

  const clear = useMutation({
    mutationFn: () => apiDelete<{ cleared: boolean }>("/chat/history"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["chat-history"] });
      toast.success("Transcript cleared");
    },
    onError: () => toast.error("Could not clear the transcript"),
  });

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiGet<AppSettings>("/settings"),
    retry: false,
  });
  const askFirst = settingsQuery.data?.require_tool_approval ?? false;
  const saveSettings = useMutation({
    mutationFn: (next: AppSettings) => apiPut<AppSettings>("/settings", next),
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      toast.success(s.require_tool_approval ? "Every tool will ask before running" : "Tools run on their own");
    },
    onError: () => toast.error("Could not change the safety switch"),
  });

  const decide = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) =>
      apiPost<ChatMessage>(`/chat/messages/${id}/tool-decision`, { approve }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chat-history"] }),
    onError: () => {
      toast.error("That tool decision did not go through");
      qc.invalidateQueries({ queryKey: ["chat-history"] });
    },
  });

  const pin = useMutation({
    mutationFn: (m: ChatMessage) =>
      apiPost<BoardNote>("/board", {
        author: m.model_name ?? "AI",
        text: m.content,
        pinned: true,
      }),
    onSuccess: (note) => {
      qc.invalidateQueries({ queryKey: ["board"] });
      toast.success(
        note.notion_synced_at
          ? "Pinned â€” every AI will follow it, and it's saved to your Notion log"
          : "Pinned to the AI Board â€” every AI will follow it"
      );
    },
    onError: () => toast.error("Could not pin that reply"),
  });

  function doSend() {
    const content = input.trim();
    if (!content || send.isPending) return;
    setPendingTargets(activeTargets);
    send.mutate({
      content,
      mode,
      model_slug: mode === "solo" ? soloSlug : null,
      group_slugs: mode === "group" ? groupSlugs : [],
      use_tools: useTools,
    });
  }

  function toggleGroup(slug: string) {
    setGroupSlugs((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      if (prev.length >= 3) {
        toast.error("Up to 3 AIs can answer in turn");
        return prev;
      }
      return [...prev, slug];
    });
  }

  const soloModel = bySlug.get(soloSlug);
  const blendReady = activeTargets
    .map((s) => bySlug.get(s))
    .filter((m): m is AIModel => Boolean(m));

  return (
    <div className="flex h-[calc(100svh-4rem)] flex-col" data-testid="chat-page">
      <div className="flex flex-col gap-3 border-b border-white/10 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            data-testid="chat-mode-solo"
            variant={mode === "solo" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setMode("solo")}
          >
            Solo
          </Button>
          <Button
            data-testid="chat-mode-group"
            variant={mode === "group" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setMode("group")}
          >
            Group
          </Button>
          <span className="font-mono text-xs text-neutral-600">
            {mode === "solo" ? "one AI answers â€” switch anytime" : "up to 3 AIs answer in turn"}
          </span>
          <label
            className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-neutral-300"
            data-testid="chat-tools-toggle-label"
          >
            <Checkbox
              data-testid="chat-tools-toggle"
              checked={useTools}
              onCheckedChange={(v) => setUseTools(Boolean(v))}
            />
            <Wrench size={13} className="text-[#d2a64b]" />
            Gateway tools
          </label>
          <label
            className="flex cursor-pointer items-center gap-2 text-sm text-neutral-300"
            data-testid="chat-approval-toggle-label"
            title="When on, every gateway tool waits for your Approve or Deny"
          >
            <Checkbox
              data-testid="chat-approval-toggle"
              checked={askFirst}
              disabled={saveSettings.isPending}
              onCheckedChange={(v) => saveSettings.mutate({ require_tool_approval: Boolean(v) })}
            />
            <ShieldCheck size={13} className={askFirst ? "text-emerald-300" : "text-neutral-500"} />
            Ask before tools
          </label>
        </div>

        {modelsQuery.isError ? (
          <p className="text-sm text-neutral-500" data-testid="chat-roster-error">
            The model roster is unreachable right now.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2" data-testid="chat-model-picker">
            {models.map((m) => (
              <ModelPill
                key={m.slug}
                model={m}
                testid={`chat-model-chip-${m.slug}`}
                selected={mode === "solo" ? m.slug === soloSlug : groupSlugs.includes(m.slug)}
                disabled={m.status !== "ready"}
                onClick={() => (mode === "solo" ? setSoloSlug(m.slug) : toggleGroup(m.slug))}
              />
            ))}
          </div>
        )}

        {mode === "group" && blendReady.length >= 2 && (
          <div className="flex items-center gap-3" data-testid="chat-blend-indicator">
            <span
              className="animated-blend h-1.5 flex-1 rounded-full"
              style={{
                backgroundImage: `linear-gradient(135deg, ${blendReady[0].color}, ${
                  blendReady[blendReady.length - 1].color
                }, ${blendReady[0].color})`,
              }}
            />
            <span className="font-mono text-xs text-neutral-500">
              {blendReady.length} AIs answer in turn â€” their colors blend while they speak
            </span>
          </div>
        )}
      </div>

      <div ref={scrollRef} className="chat-scroll flex-1 space-y-4 overflow-y-auto py-6" data-testid="chat-message-list">
        {messages.length === 0 && pendingTargets.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
            <p className="font-heading text-lg text-neutral-300">The pond is quiet.</p>
            <p className="max-w-sm text-sm text-neutral-500">
              {mode === "solo"
                ? `Say something below â€” ${soloModel?.name ?? "your AI"} answers in its own color.`
                : "Say something below â€” every AI you picked answers in turn, each in its own color."}
            </p>
          </div>
        )}
        {historyQuery.isError && (
          <p className="text-center text-sm text-neutral-500" data-testid="chat-history-error">
            The transcript is unreachable right now, but you can still send a message.
          </p>
        )}
        {messages.map((m) => (
          <Bubble
            key={m.id}
            message={m}
            onPin={(msg) => pin.mutate(msg)}
            pinning={pin.isPending}
            onDecide={(id, approve) => decide.mutate({ id, approve })}
            deciding={decide.isPending && decide.variables?.id === m.id}
          />
        ))}
        {pendingTargets
          .map((slug) => bySlug.get(slug))
          .filter((m): m is AIModel => Boolean(m))
          .map((m) => (
            <ThinkingBubble key={`pending-${m.slug}`} model={m} />
          ))}
      </div>

      <div className="border-t border-white/10 bg-[#091120]/60 py-4">
        <Textarea
          data-testid="chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              doSend();
            }
          }}
          placeholder={
            mode === "solo"
              ? `Message ${soloModel?.name ?? "your AI"}â€¦`
              : `Message the pond (${activeTargets.length} ${activeTargets.length === 1 ? "AI" : "AIs"} answer in turn)â€¦`
          }
          className="min-h-[120px] resize-none border-white/10 bg-[#091120] text-sm leading-relaxed"
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-xs text-neutral-600">Enter to send Â· Shift+Enter for a new line</p>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              data-testid="chat-clear-button"
              onClick={() => clear.mutate()}
              disabled={clear.isPending || messages.length === 0}
            >
              <Trash2 size={14} className="mr-1.5" />
              Clear
            </Button>
            <Button
              size="sm"
              data-testid="chat-send-button"
              onClick={doSend}
              disabled={!input.trim() || send.isPending}
              style={
                mode === "solo" && soloModel
                  ? { backgroundColor: soloModel.color, color: "#0a0a0a" }
                  : undefined
              }
            >
              <Send size={14} className="mr-1.5" />
              {send.isPending ? "Thinkingâ€¦" : "Send"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

