import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Cpu, Database, Palette } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPatch } from "@/lib/api";
import type { AIModel, SystemStatus } from "@/lib/types";
import AiBoard from "@/components/AiBoard";
import GatewayBridge from "@/components/GatewayBridge";
import LocalModeCard from "@/components/LocalModeCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<string, string> = {
  ready: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  offline: "border-white/10 bg-white/5 text-neutral-400",
  cooldown: "border-rose-500/30 bg-rose-500/10 text-rose-300",
};

const PRESETS = [
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#a855f7",
  "#f43f5e",
  "#06b6d4",
  "#ec4899",
  "#84cc16",
  "#f97316",
  "#94a3b8",
];

function RetintPopover({ model }: { model: AIModel }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(model.color);

  const save = useMutation({
    mutationFn: (color: string) => apiPatch<AIModel>(`/models/${model.slug}`, { color }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["models"] });
      setOpen(false);
      toast.success(`${model.name} retinted`);
    },
    onError: () => toast.error("Could not update the color"),
  });

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setValue(model.color);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            data-testid={`roster-retint-${model.slug}`}
            aria-label={`Retint ${model.name}`}
          />
        }
      >
        <Palette size={13} />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52">
        <p className="mb-2 font-mono text-[11px] uppercase tracking-widest text-neutral-400">
          Retint {model.name}
        </p>
        <div className="grid grid-cols-5 gap-2">
          {PRESETS.map((c) => (
            <button
              key={c}
              type="button"
              data-testid="retint-swatch"
              aria-label={`Use ${c}`}
              onClick={() => save.mutate(c)}
              className="h-7 w-7 rounded-full border border-white/20 transition-transform hover:scale-110"
              style={{
                backgroundColor: c,
                boxShadow: c.toLowerCase() === model.color.toLowerCase() ? `0 0 10px ${c}` : undefined,
              }}
            />
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <input
            type="color"
            data-testid="retint-color-input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="h-8 w-10 cursor-pointer rounded border border-white/10 bg-transparent"
            aria-label="Custom color"
          />
          <Button
            size="xs"
            data-testid="retint-apply-button"
            disabled={save.isPending}
            onClick={() => save.mutate(value)}
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function Dashboard() {
  const modelsQuery = useQuery({
    queryKey: ["models"],
    queryFn: () => apiGet<AIModel[]>("/models"),
    retry: false,
  });
  const statusQuery = useQuery({
    queryKey: ["system-status"],
    queryFn: () => apiGet<SystemStatus>("/system/status"),
    refetchInterval: 30000,
    retry: false,
  });

  const models = modelsQuery.data ?? [];
  const status = statusQuery.data;

  return (
    <div className="space-y-8 py-10">
      <div>
        <h1 className="font-heading text-3xl font-bold tracking-tight text-neutral-100 sm:text-4xl">
          Dashboard
        </h1>
        <p className="mt-2 text-neutral-400">The pond at a glance â€” services, roster, and the board.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3" data-testid="dashboard-status-bar">
        <Card size="sm" data-testid="status-mcp-gateway">
          <CardContent className="flex items-center gap-3">
            <span
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-lg",
                status?.mcp_gateway.online
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-rose-500/15 text-rose-300"
              )}
            >
              <Activity size={16} />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-neutral-100">MCP Gateway :8083</p>
              <p className="truncate font-mono text-xs text-neutral-500" data-testid="mcp-gateway-detail">
                {status
                  ? status.mcp_gateway.online
                    ? `online Â· ${status.mcp_gateway.latency_ms ?? "?"}ms`
                    : "offline Â· no transport"
                  : "checkingâ€¦"}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card size="sm" data-testid="status-mongodb">
          <CardContent className="flex items-center gap-3">
            <span
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-lg",
                status?.mongo_online ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"
              )}
            >
              <Database size={16} />
            </span>
            <div>
              <p className="text-sm font-medium text-neutral-100">MongoDB</p>
              <p className="font-mono text-xs text-neutral-500">
                {status ? (status.mongo_online ? "connected" : "down") : "checkingâ€¦"}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card size="sm" data-testid="status-models-ready">
          <CardContent className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#d2a64b]/15 text-[#d2a64b]">
              <Cpu size={16} />
            </span>
            <div>
              <p className="text-sm font-medium text-neutral-100">Models ready</p>
              <p className="font-mono text-xs text-neutral-500">
                {status ? `${status.models_ready} of ${status.models_total}` : "checkingâ€¦"}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div>
        <h2 className="font-heading text-xl font-semibold text-neutral-100">Model roster</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Every AI has its own color â€” it glows here and everywhere that AI speaks.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {modelsQuery.isLoading
            ? Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="h-36 animate-pulse rounded-2xl border border-white/10 bg-card"
                  data-testid="roster-skeleton"
                />
              ))
            : models.map((m) => (
                <Card
                  key={m.id}
                  data-testid={`roster-card-${m.slug}`}
                  className="transition-transform duration-200 ease-out hover:-translate-y-1"
                >
                  <CardContent className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{
                            backgroundColor: m.color,
                            boxShadow: m.status === "ready" ? `0 0 10px ${m.color}88` : "none",
                            opacity: m.status === "ready" ? 1 : 0.4,
                          }}
                        />
                        <h3 className="font-heading text-base font-semibold text-neutral-100">{m.name}</h3>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          data-testid={`roster-status-${m.slug}`}
                          className={cn("rounded-full", STATUS_STYLES[m.status])}
                        >
                          {m.status === "cooldown" ? "cooldown" : m.status}
                        </Badge>
                        <RetintPopover model={m} />
                      </div>
                    </div>
                    <p className="font-mono text-xs uppercase tracking-wider text-neutral-500">
                      {m.provider}
                      {m.model_name ? ` Â· ${m.model_name}` : ""}
                      {m.cost_tier !== "standard" && (
                        <span className="ml-2 text-[#dcb45f]" data-testid={`roster-lowcost-${m.slug}`}>
                          Â· {m.cost_tier === "free" ? "free" : "low cost"}
                        </span>
                      )}
                    </p>
                    <p className="text-sm leading-relaxed text-neutral-400">{m.description}</p>
                    {m.status === "cooldown" && m.cooldown_until && (
                      <p className="font-mono text-xs text-rose-300/80" data-testid={`roster-cooldown-${m.slug}`}>
                        until {m.cooldown_until}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <GatewayBridge />
        <LocalModeCard />
      </div>

      <AiBoard models={models} />
    </div>
  );
}

