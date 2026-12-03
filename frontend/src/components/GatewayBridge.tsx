import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Wrench } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import type { GatewayConfig, GatewayRpcResult } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface McpTool {
  name?: string;
  description?: string;
}

export default function GatewayBridge() {
  const qc = useQueryClient();
  const configQuery = useQuery({
    queryKey: ["gateway"],
    queryFn: () => apiGet<GatewayConfig>("/gateway"),
    retry: false,
  });
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (configQuery.data) setUrl(configQuery.data.mcp_url);
  }, [configQuery.data]);

  const save = useMutation({
    mutationFn: () => apiPut<GatewayConfig>("/gateway", { mcp_url: url.trim() }),
    onSuccess: (cfg) => {
      qc.invalidateQueries({ queryKey: ["gateway"] });
      qc.invalidateQueries({ queryKey: ["system-status"] });
      toast.success(`Gateway set to ${cfg.mcp_url}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save the gateway URL"),
  });

  const tools = useMutation({
    mutationFn: () => apiPost<GatewayRpcResult>("/gateway/rpc", { method: "tools/list" }),
    onError: () => toast.error("The tools/list call failed â€” see the detail below"),
  });

  const toolList = (tools.data?.result as { tools?: McpTool[] } | null)?.tools ?? [];

  return (
    <Card data-testid="gateway-bridge-card">
      <CardHeader>
        <CardTitle>Gateway bridge</CardTitle>
        <CardDescription>
          Point PromptPond at the MCP gateway you host â€” the status probe and tool calls go through
          this URL.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            data-testid="gateway-url-input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://127.0.0.1:8083/mcp"
            className="min-w-[260px] flex-1 border-white/10 bg-[#091120] font-mono text-sm"
          />
          <Button
            data-testid="gateway-save-button"
            size="sm"
            onClick={() => save.mutate()}
            disabled={!url.trim() || save.isPending}
          >
            {save.isPending ? "Savingâ€¦" : "Save"}
          </Button>
          <Button
            data-testid="gateway-tools-button"
            size="sm"
            variant="outline"
            onClick={() => tools.mutate()}
            disabled={tools.isPending}
          >
            <Wrench size={13} className="mr-1.5" />
            {tools.isPending ? "Callingâ€¦" : "List tools"}
          </Button>
        </div>

        {tools.data ? (
          tools.data.ok ? (
            toolList.length > 0 ? (
              <div data-testid="gateway-tools-list" className="space-y-2">
                <p className="font-mono text-xs text-[#dcb45f]">
                  {toolList.length} tools reachable through the bridge
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {toolList.map((t, i) => (
                    <span
                      key={t.name ?? i}
                      title={t.description ?? ""}
                      className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-xs text-neutral-300"
                    >
                      {t.name}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-neutral-500" data-testid="gateway-tools-empty">
                The gateway answered but exposes no tools.
              </p>
            )
          ) : (
            <p className="text-sm text-rose-300" data-testid="gateway-tools-error">
              {tools.data.detail}
            </p>
          )
        ) : (
          <p className="font-mono text-xs text-neutral-600" data-testid="gateway-tools-hint">
            List tools runs a live MCP handshake (initialize â†’ tools/list) against the saved URL.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

