import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Waves } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { SystemStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const LINKS = [
  { to: "/app", label: "Overview", testid: "nav-link-overview" },
  { to: "/app/dashboard", label: "Dashboard", testid: "nav-link-dashboard" },
  { to: "/app/chat", label: "AI Chat Box", testid: "nav-link-chat" },
  { to: "/app/collab", label: "AI-to-AI", testid: "nav-link-collab" },
];

export default function Navbar() {
  const { pathname } = useLocation();
  const { data: status } = useQuery({
    queryKey: ["system-status"],
    queryFn: () => apiGet<SystemStatus>("/system/status"),
    refetchInterval: 30000,
    retry: false,
  });
  const gw = status?.mcp_gateway;

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#090d14]/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:gap-6 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center gap-2" data-testid="nav-brand">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d2a64b]/15 text-[#d2a64b]">
            <Waves size={17} />
          </span>
          <span className="font-heading text-lg font-semibold tracking-tight text-neutral-100">
            PromptPond
          </span>
        </Link>
        <nav className="hidden items-center gap-1 md:flex">
          {LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              data-testid={l.testid}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm transition-colors",
                pathname === l.to
                  ? "bg-white/10 text-neutral-100"
                  : "text-neutral-400 hover:text-neutral-100"
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span
            data-testid="nav-mcp-badge"
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-xs",
              gw?.online
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
            )}
          >
            <span
              className={cn("h-1.5 w-1.5 rounded-full", gw?.online ? "bg-emerald-400" : "bg-rose-400")}
            />
            MCP :8083 {gw ? (gw.online ? `${gw.latency_ms ?? "?"}ms` : "offline") : "â€¦"}
          </span>
        </div>
      </div>
      <nav className="flex items-center gap-1 overflow-x-auto px-4 pb-2 md:hidden">
        {LINKS.map((l) => (
          <Link
            key={l.to}
            to={l.to}
            data-testid={`${l.testid}-mobile`}
            className={cn(
              "whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition-colors",
              pathname === l.to
                ? "bg-white/10 text-neutral-100"
                : "text-neutral-400 hover:text-neutral-100"
            )}
          >
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

