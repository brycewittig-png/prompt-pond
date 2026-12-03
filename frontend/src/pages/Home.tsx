import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { ArrowRight, Bot, MessageSquare, Sparkles, Waves } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { AIModel } from "@/lib/types";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const PILLARS = [
  {
    icon: MessageSquare,
    accent: "#6c9fd1",
    title: "A chat box with room to think",
    copy: "A tall, uncluttered canvas that fills the screen. Talk to one AI, or let several answer in turn.",
  },
  {
    icon: Sparkles,
    accent: "#d2a64b",
    title: "Every AI wears its own color",
    copy: "Each model glows in its own hue while speaking â€” and when two collaborate, their colors blend.",
  },
  {
    icon: Bot,
    accent: "#f59e0b",
    title: "They argue until it's solved",
    copy: "Two AIs critique and build on each other, turn after turn, until the problem is actually done.",
  },
];

export default function Home() {
  const { data: models } = useQuery({
    queryKey: ["models"],
    queryFn: () => apiGet<AIModel[]>("/models"),
    retry: false,
  });
  const roster = models ?? [];

  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-2" data-testid="landing-brand">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d2a64b]/15 text-[#d2a64b]">
            <Waves size={17} />
          </span>
          <span className="font-heading text-lg font-semibold tracking-tight text-neutral-100">
            PromptPond
          </span>
        </div>
        <Link to="/app" data-testid="landing-open-workspace-button" className={buttonVariants({ size: "sm" })}>
          Open workspace
        </Link>
      </header>

      <section className="pond-hero border-b border-white/5">
        <div className="mx-auto w-full max-w-6xl px-4 pb-20 pt-16 sm:px-6 sm:pb-24 sm:pt-24">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="max-w-3xl"
          >
            <span
              data-testid="landing-gateway-badge"
              className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 font-mono text-xs uppercase tracking-widest text-neutral-400"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Local Â· MCP gateway :8083
            </span>
            <h1 className="mt-6 font-heading text-4xl font-bold tracking-tight text-neutral-100 sm:text-5xl lg:text-6xl">
              The calm pond where
              <br />
              your AIs swim together.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-neutral-400 sm:text-lg">
              PromptPond is your local multi-AI hub â€” chat with the models you've wired up, watch each
              one glow in its own color, and let two of them argue a problem down until it's solved.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/app" data-testid="landing-enter-cta" className={buttonVariants({ size: "lg" })}>
                Enter the workspace
                <ArrowRight size={16} className="ml-2" />
              </Link>
              <Link
                to="/app/dashboard"
                data-testid="landing-dashboard-cta"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Browse the dashboard
              </Link>
            </div>
          </motion.div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
        <div className="grid gap-4 md:grid-cols-3">
          {PILLARS.map((p) => (
            <div
              key={p.title}
              className="rounded-2xl border border-white/10 bg-card p-6 transition-transform duration-200 ease-out hover:-translate-y-1"
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: `${p.accent}22`, color: p.accent }}
              >
                <p.icon size={18} />
              </span>
              <h3 className="mt-4 font-heading text-lg font-semibold text-neutral-100">{p.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-neutral-400">{p.copy}</p>
            </div>
          ))}
        </div>
      </section>

      {roster.length > 0 && (
        <section className="mx-auto w-full max-w-6xl px-4 pb-20 sm:px-6">
          <p className="font-mono text-xs uppercase tracking-widest text-neutral-500">
            In the pond right now
          </p>
          <div className="mt-4 flex flex-wrap gap-2" data-testid="landing-roster-strip">
            {roster.map((m) => (
              <span
                key={m.slug}
                data-testid={`landing-roster-${m.slug}`}
                className={cn(
                  "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                  m.status === "ready"
                    ? "border-white/10 bg-white/5 text-neutral-200"
                    : "border-white/5 bg-transparent text-neutral-500"
                )}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: m.color,
                    opacity: m.status === "ready" ? 1 : 0.35,
                    boxShadow: m.status === "ready" ? `0 0 8px ${m.color}88` : "none",
                  }}
                />
                {m.name}
                {m.status !== "ready" && (
                  <span className="font-mono text-[10px] uppercase tracking-wide">{m.status}</span>
                )}
              </span>
            ))}
          </div>
        </section>
      )}

      <footer className="border-t border-white/5 py-8">
        <p className="text-center font-mono text-xs text-neutral-600">
          PromptPond Â· local first Â· FastAPI + React + MCP gateway
        </p>
      </footer>
    </div>
  );
}

