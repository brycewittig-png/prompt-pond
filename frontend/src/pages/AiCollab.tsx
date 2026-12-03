import { useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { motion } from "motion/react";
import { Check, CornerDownRight, Download, Play, Square } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPost } from "@/lib/api";
import type { AIModel, CollabDetail, CollabSession, CollabTurn, CollabTurnResult } from "@/lib/types";
import BlendedHeader from "@/components/BlendedHeader";
import ModelPill from "@/components/ModelPill";
import NotionExportButton from "@/components/NotionExportButton";
import SlackPostButton from "@/components/SlackPostButton";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const STATUS_META: Record<
  CollabSession["status"],
  { label: string; classes: string }
> = {
  running: { label: "Collaborating", classes: "border-[#d2a64b]/30 bg-[#d2a64b]/10 text-[#e5c583]" },
  solved: { label: "Solved", classes: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" },
  stopped: { label: "Stopped", classes: "border-white/10 bg-white/5 text-neutral-400" },
  capped: { label: "Max turns", classes: "border-amber-500/30 bg-amber-500/10 text-amber-300" },
};

function fallbackModel(slug: string): AIModel {
  return {
    id: slug,
    slug,
    name: slug,
    provider: "",
    provider_key: "",
    model_name: "",
    color: "#d2a64b",
    color_deep: "#d2a64b",
    status: "ready",
    cooldown_until: null,
    persona: "",
    description: "",
    cost_tier: "standard",
    order: 99,
  };
}

function TurnCard({ turn, isSecond }: { turn: CollabTurn; isSecond: boolean }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", duration: 0.35 }}
      className={cn("flex gap-3", isSecond && "flex-row-reverse")}
      data-testid={`collab-turn-${turn.turn_number}`}
    >
      <span
        className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border bg-[#091120] font-mono text-xs"
        style={{ borderColor: turn.color, color: turn.color }}
      >
        {turn.model_name.slice(0, 1)}
      </span>
      <div
        className="max-w-[85%] rounded-2xl border border-white/10 bg-[#0c1830] px-4 py-3"
        style={
          isSecond
            ? { borderRight: `3px solid ${turn.color}` }
            : { borderLeft: `3px solid ${turn.color}` }
        }
      >
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] uppercase tracking-wider" style={{ color: turn.color }}>
            {turn.model_name}
          </span>
          <span className="font-mono text-[11px] text-neutral-600">turn {turn.turn_number}</span>
          <span
            data-testid={`collab-verdict-${turn.turn_number}`}
            className={cn(
              "rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest",
              turn.verdict === "solved"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-white/10 bg-white/5 text-neutral-500"
            )}
          >
            {turn.verdict === "solved" ? "solved" : "in progress"}
          </span>
        </div>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-200">{turn.content}</p>
      </div>
    </motion.div>
  );
}

function exportSolution(
  session: CollabSession,
  turns: CollabTurn[],
  ai1: AIModel,
  ai2: AIModel
) {
  const outcome =
    session.status === "solved"
      ? `Solved in ${session.turns_used} turns`
      : `${session.status} after ${session.turns_used} turns`;
  const lines: string[] = [
    "# PromptPond collaboration",
    "",
    `**Question:** ${session.question}`,
    `**AIs:** ${ai1.name} + ${ai2.name}`,
    `**Outcome:** ${outcome}`,
    "",
  ];
  for (const t of turns) {
    lines.push(
      `## Turn ${t.turn_number} â€” ${t.model_name} (${t.verdict === "solved" ? "solved" : "in progress"})`,
      "",
      t.content,
      ""
    );
  }
  const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `promptpond-collab-${session.id.slice(0, 8)}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function AiCollab() {
  const modelsQuery = useQuery({
    queryKey: ["models"],
    queryFn: () => apiGet<AIModel[]>("/models"),
    retry: false,
  });
  const models = modelsQuery.data ?? [];
  const bySlug = useMemo(() => new Map(models.map((m) => [m.slug, m])), [models]);

  const [ai1Slug, setAi1Slug] = useState("claude");
  const [ai2Slug, setAi2Slug] = useState("gpt");
  const [question, setQuestion] = useState("");
  const [maxTurns, setMaxTurns] = useState(6);
  const [session, setSession] = useState<CollabSession | null>(null);
  const [turns, setTurns] = useState<CollabTurn[]>([]);
  const [thinking, setThinking] = useState<{ name: string; color: string } | null>(null);
  const [loopRunning, setLoopRunning] = useState(false);
  const [parent, setParent] = useState<CollabSession | null>(null);
  const loopRef = useRef(false);
  const qc = useQueryClient();

  const historyQuery = useQuery({
    queryKey: ["collab-sessions"],
    queryFn: () => apiGet<CollabSession[]>("/collab"),
    retry: false,
  });

  const ai1 = bySlug.get(ai1Slug) ?? fallbackModel(ai1Slug);
  const ai2 = bySlug.get(ai2Slug) ?? fallbackModel(ai2Slug);

  const create = useMutation({
    mutationFn: () =>
      apiPost<CollabSession>("/collab", {
        question: question.trim(),
        ai1_slug: ai1Slug,
        ai2_slug: ai2Slug,
        max_turns: maxTurns,
        parent_id: parent?.id ?? null,
      }),
    onSuccess: (s) => {
      setSession(s);
      setTurns([]);
      setParent(null);
      qc.invalidateQueries({ queryKey: ["collab-sessions"] });
      void runLoop(s);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not start the session"),
  });

  async function openSession(id: string) {
    if (loopRef.current) return;
    try {
      const d = await apiGet<CollabDetail>(`/collab/${id}`);
      setSession(d.session);
      setTurns(d.turns);
      setAi1Slug(d.session.ai1_slug);
      setAi2Slug(d.session.ai2_slug);
      setParent(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      toast.error("Could not open that session");
    }
  }

  function continueFrom(s: CollabSession) {
    loopRef.current = false;
    setParent(s);
    setAi1Slug(s.ai1_slug);
    setAi2Slug(s.ai2_slug);
    setMaxTurns(s.max_turns);
    setQuestion(s.question);
    setSession(null);
    setTurns([]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  let main: ReactNode;

  async function runLoop(start: CollabSession) {
    loopRef.current = true;
    setLoopRunning(true);
    let current = start;
    try {
      while (current.status === "running" && loopRef.current) {
        const nextNum = current.turns_used + 1;
        const nextSlug = nextNum % 2 === 1 ? current.ai1_slug : current.ai2_slug;
        const nextModel = bySlug.get(nextSlug);
        setThinking({ name: nextModel?.name ?? nextSlug, color: nextModel?.color ?? "#0ea5e9" });
        const res = await apiPost<CollabTurnResult>(`/collab/${current.id}/turn`);
        setTurns((prev) => [...prev, res.turn]);
        // A manual stop may have landed while this turn was in flight â€” keep its status.
        setSession((prev) => (prev && prev.status !== "running" ? prev : res.session));
        current = res.session;
        setThinking(null);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "A turn failed");
    } finally {
      setThinking(null);
      loopRef.current = false;
      setLoopRunning(false);
      qc.invalidateQueries({ queryKey: ["collab-sessions"] });
    }
  }

  async function stop() {
    loopRef.current = false;
    if (!session) return;
    try {
      const s = await apiPost<CollabSession>(`/collab/${session.id}/stop`);
      setSession(s);
    } catch {
      /* the in-flight turn result settles the state */
    }
  }

  function reset() {
    loopRef.current = false;
    setSession(null);
    setTurns([]);
    setThinking(null);
    setQuestion("");
    setParent(null);
  }

  if (session) {
    const meta = STATUS_META[session.status];
    main = (
      <div className="space-y-6 py-10" data-testid="collab-active">
        <BlendedHeader ai1={ai1} ai2={ai2}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-widest" style={{ color: ai1.color }}>
                {ai1.name}
              </p>
              <p className="font-mono text-xs uppercase tracking-widest" style={{ color: ai2.color }}>
                + {ai2.name}
              </p>
            </div>
            <span
              data-testid="collab-status-badge"
              className={cn("flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-xs", meta.classes)}
            >
              {session.status === "running" && (
                <span
                  className="model-glow h-2 w-2 rounded-full"
                  style={{ backgroundColor: ai1.color, "--model-color": ai1.color } as CSSProperties}
                />
              )}
              {meta.label}
            </span>
          </div>
          <p className="mt-3 border-t border-white/10 pt-3 text-sm text-neutral-300" data-testid="collab-question-display">
            {session.question}
          </p>
        </BlendedHeader>

        <div className="flex flex-wrap items-center gap-3" data-testid="collab-progress">
          <div className="h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${Math.min(100, (session.turns_used / session.max_turns) * 100)}%`,
                backgroundImage: `linear-gradient(90deg, ${ai1.color}, ${ai2.color})`,
              }}
            />
          </div>
          <span className="font-mono text-xs text-neutral-400" data-testid="collab-turn-counter">
            Turn {session.turns_used}/{session.max_turns}
          </span>
          {session.status === "running" ? (
            <Button variant="destructive" size="sm" data-testid="collab-stop-button" onClick={() => void stop()}>
              <Square size={13} className="mr-1.5" />
              Stop
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                data-testid="collab-export-button"
                onClick={() => exportSolution(session, turns, ai1, ai2)}
              >
                <Download size={13} className="mr-1.5" />
                Export solution
              </Button>
              <Button
                variant="outline"
                size="sm"
                data-testid="collab-continue-button"
                onClick={() => continueFrom(session)}
                disabled={turns.length === 0}
              >
                <CornerDownRight size={13} className="mr-1.5" />
                Continue
              </Button>
              <NotionExportButton
                session={session}
                onExported={(at) => setSession((prev) => (prev ? { ...prev, notion_exported_at: at } : prev))}
              />
              <SlackPostButton
                session={session}
                onPosted={(at) => setSession((prev) => (prev ? { ...prev, slack_posted_at: at } : prev))}
              />
              <Button variant="outline" size="sm" data-testid="collab-new-session" onClick={reset}>
                New session
              </Button>
            </>
          )}
        </div>

        <div className="space-y-4">
          {turns.map((t) => (
            <TurnCard key={t.id} turn={t} isSecond={t.model_slug === session.ai2_slug} />
          ))}
          {thinking && (
            <div className="flex items-center gap-3" data-testid="collab-thinking">
              <span
                className="model-glow flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-[#091120] font-mono text-xs text-neutral-300"
                style={{ "--model-color": thinking.color } as CSSProperties}
              >
                {thinking.name.slice(0, 1)}
              </span>
              <span className="font-mono text-xs text-neutral-400">{thinking.name} is thinkingâ€¦</span>
            </div>
          )}
        </div>

        {session.status === "solved" && (
          <div
            data-testid="collab-solved-banner"
            className="rise-in flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3"
          >
            <Check size={18} className="shrink-0 text-emerald-300" />
            <p className="text-sm text-emerald-200">
              Solved in {session.turns_used} turns â€” the final answer is in the last message above.
            </p>
          </div>
        )}
        {session.status === "capped" && (
          <div
            data-testid="collab-capped-banner"
            className="rise-in rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3"
          >
            <p className="text-sm text-amber-200">
              Reached the {session.max_turns}-turn cap without a solved verdict. Ask a sharper question or raise
              the cap.
            </p>
          </div>
        )}
        {session.status === "stopped" && (
          <div
            data-testid="collab-stopped-banner"
            className="rise-in rounded-2xl border border-white/10 bg-white/5 px-4 py-3"
          >
            <p className="text-sm text-neutral-300">You stopped the loop after {session.turns_used} turns.</p>
          </div>
        )}
      </div>
    );
  } else {
    main = (
    <div className="py-10">
      <h1 className="font-heading text-3xl font-bold tracking-tight text-neutral-100 sm:text-4xl">
        AI-to-AI Talking
      </h1>
      <p className="mt-2 max-w-2xl text-neutral-400">
        Two AIs take turns on your question â€” critiquing, correcting, and building on each other â€” and only
        stop when the problem is solved, the turn cap is hit, or you press Stop.
      </p>

      {ai1 && ai2 && ai1Slug !== ai2Slug && (
        <div className="mt-6" data-testid="collab-blend-preview">
          <BlendedHeader ai1={ai1} ai2={ai2}>
            <p className="font-mono text-xs uppercase tracking-widest text-neutral-400">
              {ai1.name} + {ai2.name}
            </p>
            <p className="mt-1 text-sm text-neutral-300">
              Their colors blend while they collaborate.
            </p>
          </BlendedHeader>
        </div>
      )}

      {parent && (
        <div
          data-testid="collab-continue-banner"
          className="rise-in mt-6 flex flex-wrap items-start gap-3 rounded-2xl border border-[#d2a64b]/40 bg-[#d2a64b]/10 px-4 py-3"
        >
          <CornerDownRight size={16} className="mt-0.5 shrink-0 text-[#d2a64b]" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-[#e5c583]">
              Continuing from an earlier session â€” its final answer will be fed into this one.
            </p>
            <p className="mt-0.5 line-clamp-1 text-xs text-neutral-400">{parent.question}</p>
          </div>
          <Button variant="ghost" size="xs" data-testid="collab-continue-cancel" onClick={() => setParent(null)}>
            Cancel
          </Button>
        </div>
      )}

      <div className="mt-6 rounded-2xl border border-white/10 bg-card p-6" data-testid="collab-setup-card">
        <div className="space-y-5">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-neutral-400">
              AI 1 â€” opens the discussion
            </p>
            <div className="mt-2 flex flex-wrap gap-2" data-testid="collab-picker-ai1">
              {modelsQuery.isLoading ? (
                <span className="text-sm text-neutral-500">Loading rosterâ€¦</span>
              ) : (
                models
                  .filter((m) => m.slug !== ai2Slug)
                  .map((m) => (
                    <ModelPill
                      key={m.slug}
                      model={m}
                      testid={`collab-ai1-chip-${m.slug}`}
                      selected={m.slug === ai1Slug}
                      disabled={m.status !== "ready"}
                      onClick={() => setAi1Slug(m.slug)}
                    />
                  ))
              )}
            </div>
          </div>
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-neutral-400">
              AI 2 â€” critiques and builds
            </p>
            <div className="mt-2 flex flex-wrap gap-2" data-testid="collab-picker-ai2">
              {modelsQuery.isLoading ? (
                <span className="text-sm text-neutral-500">Loading rosterâ€¦</span>
              ) : (
                models
                  .filter((m) => m.slug !== ai1Slug)
                  .map((m) => (
                    <ModelPill
                      key={m.slug}
                      model={m}
                      testid={`collab-ai2-chip-${m.slug}`}
                      selected={m.slug === ai2Slug}
                      disabled={m.status !== "ready"}
                      onClick={() => setAi2Slug(m.slug)}
                    />
                  ))
              )}
            </div>
          </div>
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-neutral-400">The question</p>
            <Textarea
              data-testid="collab-question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Pose one clear problem â€” the more concrete the success condition, the more reliable the verdictâ€¦"
              className="mt-2 min-h-[120px] border-white/10 bg-[#091120]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Select value={String(maxTurns)} onValueChange={(v) => setMaxTurns(Number(v))}>
              <SelectTrigger data-testid="collab-max-turns" className="w-[160px] border-white/10 bg-[#091120]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[2, 4, 6, 8, 12].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} turns max
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              data-testid="collab-start-button"
              onClick={() => create.mutate()}
              disabled={!question.trim() || create.isPending || ai1Slug === ai2Slug}
            >
              <Play size={14} className="mr-1.5" />
              {create.isPending ? "Startingâ€¦" : "Start collaboration"}
            </Button>
            {ai1Slug === ai2Slug && (
              <span className="font-mono text-xs text-rose-300">Pick two different AIs</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
      <div className="min-w-0">{main}</div>
      <aside className="pb-10 lg:py-10" data-testid="collab-history-sidebar">
        <div className="lg:sticky lg:top-24">
          <p className="mb-3 font-mono text-xs uppercase tracking-widest text-neutral-400">Past sessions</p>
          {historyQuery.isError ? (
            <p className="text-sm text-neutral-500" data-testid="collab-history-error">
              History is unreachable right now.
            </p>
          ) : (historyQuery.data ?? []).length === 0 ? (
            <p className="text-sm text-neutral-500" data-testid="collab-history-empty">
              No sessions yet â€” your collaborations will appear here.
            </p>
          ) : (
            <ul className="chat-scroll max-h-[70vh] space-y-2 overflow-y-auto pr-1">
              {(historyQuery.data ?? []).map((s) => {
                const a = bySlug.get(s.ai1_slug) ?? fallbackModel(s.ai1_slug);
                const b = bySlug.get(s.ai2_slug) ?? fallbackModel(s.ai2_slug);
                const active = session?.id === s.id;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      data-testid={`collab-history-item-${s.id}`}
                      disabled={loopRunning}
                      onClick={() => void openSession(s.id)}
                      className={cn(
                        "w-full rounded-xl border px-3 py-2.5 text-left transition-colors",
                        active
                          ? "border-[#d2a64b]/50 bg-[#d2a64b]/10"
                          : "border-white/10 bg-card hover:border-white/25",
                        loopRunning && "cursor-not-allowed opacity-60"
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-1.5 w-8 rounded-full"
                          style={{ backgroundImage: `linear-gradient(90deg, ${a.color}, ${b.color})` }}
                        />
                        <span
                          className={cn(
                            "ml-auto rounded-full border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-widest",
                            STATUS_META[s.status].classes
                          )}
                        >
                          {STATUS_META[s.status].label}
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-sm text-neutral-300">{s.question}</p>
                      <p className="mt-1 font-mono text-[10px] text-neutral-600">
                        {format(new Date(s.created_at), "MMM d Â· HH:mm")} Â· {s.turns_used} turns
                        {s.parent_id ? " Â· continued" : ""}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}

