import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HardDrive, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/api";
import type { OllamaConfig, OllamaProbeResult } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

function detailOf(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    const body = e.body as { detail?: unknown } | undefined;
    if (body && typeof body.detail === "string") return body.detail;
  }
  return fallback;
}

export default function LocalModeCard() {
  const qc = useQueryClient();
  const configQuery = useQuery({
    queryKey: ["ollama-config"],
    queryFn: () => apiGet<OllamaConfig>("/ollama/config"),
    retry: false,
  });
  const cfg = configQuery.data;
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[]>([]);

  useEffect(() => {
    if (cfg) {
      setUrl(cfg.base_url);
      setModel(cfg.model);
    }
  }, [cfg]);

  const probe = useMutation({
    mutationFn: () => apiPost<OllamaProbeResult>("/ollama/probe", { base_url: url.trim() }),
    onSuccess: (r) => {
      setModels(r.models);
      if (r.models.length && !r.models.includes(model)) setModel(r.models[0]);
      if (!r.ok) toast.error(r.detail);
    },
    onError: (e) => toast.error(detailOf(e, "Could not check that link")),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["ollama-config"] });
    qc.invalidateQueries({ queryKey: ["models"] });
    qc.invalidateQueries({ queryKey: ["system-status"] });
  };

  const connect = useMutation({
    mutationFn: () => apiPut<OllamaConfig>("/ollama/config", { base_url: url.trim(), model }),
    onSuccess: (c) => {
      refresh();
      toast.success(`Ollama ${c.model} is in the pond â€” free chats are on`);
    },
    onError: (e) => toast.error(detailOf(e, "Could not connect Ollama")),
  });

  const disconnect = useMutation({
    mutationFn: () => apiPost<OllamaConfig>("/ollama/disconnect"),
    onSuccess: () => {
      refresh();
      setModels([]);
      toast.success("Ollama disconnected");
    },
    onError: () => toast.error("Could not disconnect"),
  });

  return (
    <Card data-testid="local-mode-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardDrive size={16} className="text-[#a855f7]" />
          Free Local Mode
          {cfg?.enabled && (
            <span
              data-testid="local-mode-status"
              className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-emerald-300"
            >
              on Â· {cfg.model}
            </span>
          )}
        </CardTitle>
        <CardDescription>
          Chat with the Ollama on your PC through a tunnel link you run. Free: no Emergent credits used.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-neutral-400">
          <li>
            On your PC run <code className="font-mono text-neutral-300">ollama serve</code>.
          </li>
          <li>
            Start a tunnel, e.g.{" "}
            <code className="font-mono text-neutral-300">ngrok http 11434 --host-header=localhost:11434</code>
          </li>
          <li>Paste the https link it prints below, check it, pick a model.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            data-testid="ollama-url-input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://abc123.ngrok-free.app"
            className="min-w-[220px] flex-1 border-white/10 bg-[#091120] font-mono text-sm"
          />
          <Button
            size="sm"
            variant="outline"
            data-testid="ollama-check-button"
            disabled={!url.trim() || probe.isPending}
            onClick={() => probe.mutate()}
          >
            {probe.isPending ? "Checkingâ€¦" : "Check link"}
          </Button>
        </div>
        {probe.data && (
          <p
            data-testid="ollama-probe-detail"
            className={probe.data.ok ? "font-mono text-xs text-emerald-300" : "font-mono text-xs text-rose-300"}
          >
            {probe.data.detail}
          </p>
        )}
        {models.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Select value={model} onValueChange={setModel}>
              <SelectTrigger data-testid="ollama-model-select" className="w-[220px] border-white/10 bg-[#091120]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {models.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              data-testid="ollama-connect-button"
              disabled={!model || connect.isPending}
              onClick={() => connect.mutate()}
            >
              {connect.isPending ? "Connectingâ€¦" : cfg?.enabled ? "Switch model" : "Connect"}
            </Button>
          </div>
        )}
        {cfg?.enabled && (
          <Button
            size="sm"
            variant="ghost"
            data-testid="ollama-disconnect-button"
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate()}
          >
            Disconnect
          </Button>
        )}
        <p className="flex items-start gap-1.5 text-xs text-amber-200/80" data-testid="ollama-tunnel-warning">
          <ShieldAlert size={13} className="mt-0.5 shrink-0" />
          Anyone with your tunnel link can use your Ollama. Stop the tunnel when you're done, or add your tunnel
          tool's password option.
        </p>
      </CardContent>
    </Card>
  );
}

