import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/api";
import type { CollabSession, NotionConfig, NotionExportResult, NotionPage } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

function errorText(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    const body = e.body as { detail?: unknown } | undefined;
    if (body && typeof body.detail === "string") return body.detail;
  }
  return e instanceof Error ? e.message : fallback;
}

export default function NotionExportButton({
  session,
  onExported,
}: {
  session: CollabSession;
  onExported: (at: string) => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  const configQuery = useQuery({
    queryKey: ["notion-config"],
    queryFn: () => apiGet<NotionConfig>("/notion/config"),
    retry: false,
  });
  const pagesQuery = useQuery({
    queryKey: ["notion-pages"],
    queryFn: () => apiGet<NotionPage[]>("/notion/pages"),
    enabled: open,
    retry: false,
  });

  const cfg = configQuery.data;
  const selected = picked ?? cfg?.log_page_id ?? null;

  const send = useMutation({
    mutationFn: async () => {
      if (selected && selected !== cfg?.log_page_id) {
        await apiPut<NotionConfig>("/notion/config", { log_page_id: selected });
      }
      return apiPost<NotionExportResult>(`/collab/${session.id}/notion`);
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["notion-config"] });
      qc.invalidateQueries({ queryKey: ["collab-sessions"] });
      onExported(res.exported_at);
      setOpen(false);
      toast.success(`Added to "${res.page_title}" in Notion`);
    },
    onError: (e) => toast.error(errorText(e, "Could not send to Notion")),
  });

  if (session.status !== "solved") return null;
  const sent = Boolean(session.notion_exported_at);

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        data-testid="collab-notion-button"
        onClick={() => setOpen(true)}
      >
        {sent ? <Check size={13} className="mr-1.5 text-emerald-300" /> : <BookOpen size={13} className="mr-1.5" />}
        {sent ? "Sent to Notion" : "Send to Notion"}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="notion-export-dialog" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send to your Notion log</DialogTitle>
            <DialogDescription>
              The question and final answer are added to the end of your log page. Pick which shared page
              is the log.
            </DialogDescription>
          </DialogHeader>

          {pagesQuery.isLoading ? (
            <p className="text-sm text-neutral-500" data-testid="notion-pages-loading">
              Loading your shared pagesâ€¦
            </p>
          ) : pagesQuery.isError ? (
            <p className="text-sm text-rose-300" data-testid="notion-pages-error">
              {errorText(pagesQuery.error, "Could not reach Notion")}
            </p>
          ) : (pagesQuery.data ?? []).length === 0 ? (
            <p className="text-sm text-neutral-400" data-testid="notion-pages-empty">
              No pages are shared with PromptPond yet. Reconnect Notion in the chat and select your log page.
            </p>
          ) : (
            <ul className="max-h-64 space-y-1.5 overflow-y-auto" data-testid="notion-page-list">
              {(pagesQuery.data ?? []).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    data-testid={`notion-page-${p.id}`}
                    onClick={() => setPicked(p.id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                      selected === p.id
                        ? "border-[#d2a64b]/60 bg-[#d2a64b]/10 text-neutral-100"
                        : "border-white/10 bg-white/5 text-neutral-300 hover:border-white/25"
                    )}
                  >
                    <BookOpen size={14} className="shrink-0 text-[#d2a64b]" />
                    <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    {selected === p.id && <Check size={14} className="text-[#d2a64b]" />}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {sent && (
            <p className="font-mono text-xs text-emerald-300/80" data-testid="notion-already-sent">
              Already sent once â€” sending again adds another entry.
            </p>
          )}

          <DialogFooter>
            {cfg?.log_page_url && (
              <a
                href={cfg.log_page_url}
                target="_blank"
                rel="noreferrer"
                data-testid="notion-open-log-link"
                className="mr-auto inline-flex items-center gap-1 text-sm text-neutral-400 hover:text-neutral-100"
              >
                Open log <ExternalLink size={12} />
              </a>
            )}
            <Button
              data-testid="notion-send-confirm"
              onClick={() => send.mutate()}
              disabled={!selected || send.isPending}
            >
              {send.isPending ? "Sendingâ€¦" : "Add to log"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

