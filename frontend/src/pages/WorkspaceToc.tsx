import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Bot, LayoutDashboard, MessageSquare } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { SystemStatus } from "@/lib/types";

const SECTIONS = [
  {
    index: "01",
    title: "Dashboard",
    badge: "Status & Memory",
    description:
      "Model roster health, MCP gateway status, and the shared AI Board â€” everything the pond knows.",
    to: "/app/dashboard",
    icon: LayoutDashboard,
    accent: "#d2a64b",
    testid: "toc-card-dashboard",
  },
  {
    index: "02",
    title: "AI Chat Box",
    badge: "Generous Canvas",
    description:
      "A tall, uncluttered chat space. Talk to one AI or let several answer in turn â€” every AI in its own color.",
    to: "/app/chat",
    icon: MessageSquare,
    accent: "#6c9fd1",
    testid: "toc-card-chat",
  },
  {
    index: "03",
    title: "AI-to-AI Talking",
    badge: "Solve-Until-Done",
    description:
      "Two AIs take turns critiquing and building on each other until the problem is actually solved â€” with a stop button and a turn cap.",
    to: "/app/collab",
    icon: Bot,
    accent: "#f59e0b",
    testid: "toc-card-collab",
  },
];

export default function WorkspaceToc() {
  const { data: status } = useQuery({
    queryKey: ["system-status"],
    queryFn: () => apiGet<SystemStatus>("/system/status"),
    retry: false,
  });

  return (
    <div className="py-10 sm:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-3xl font-bold tracking-tight text-neutral-100 sm:text-4xl">
            Workspace
          </h1>
          <p className="mt-2 text-neutral-400">
            Pick a section â€” each link leads to exactly one tool.
          </p>
        </div>
        {status && (
          <span
            data-testid="toc-ready-chip"
            className="rounded-full border border-white/10 bg-white/5 px-3 py-1 font-mono text-xs text-neutral-400"
          >
            {status.models_ready} of {status.models_total} models ready
          </span>
        )}
      </div>

      <div className="mt-8 grid gap-4 lg:grid-cols-3">
        {SECTIONS.map((s) => (
          <Link
            key={s.to}
            to={s.to}
            data-testid={s.testid}
            className="group relative overflow-hidden rounded-2xl border border-white/10 bg-card p-6 transition-all duration-200 ease-out hover:-translate-y-1 hover:border-white/25 hover:shadow-[0_12px_40px_rgba(0,0,0,0.4)]"
          >
            <span
              className="absolute inset-y-0 left-0 w-[3px] opacity-50 transition-opacity duration-200 group-hover:opacity-100"
              style={{ backgroundColor: s.accent }}
            />
            <div className="flex items-start justify-between">
              <span
                className="flex h-11 w-11 items-center justify-center rounded-xl"
                style={{ backgroundColor: `${s.accent}22`, color: s.accent }}
              >
                <s.icon size={20} />
              </span>
              <span className="font-mono text-xs text-neutral-600">{s.index}</span>
            </div>
            <h2 className="mt-5 font-heading text-xl font-semibold text-neutral-100">{s.title}</h2>
            <span
              className="mt-2 inline-block rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest"
              style={{ color: s.accent, borderColor: `${s.accent}55`, backgroundColor: `${s.accent}14` }}
            >
              {s.badge}
            </span>
            <p className="mt-3 text-sm leading-relaxed text-neutral-400">{s.description}</p>
            <span className="mt-5 inline-flex items-center gap-1.5 text-sm text-neutral-300 transition-colors group-hover:text-neutral-100">
              Open
              <ArrowRight
                size={15}
                className="transition-transform duration-200 group-hover:translate-x-1"
              />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

