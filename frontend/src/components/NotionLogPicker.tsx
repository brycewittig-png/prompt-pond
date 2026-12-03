import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiGet, apiPut } from "@/lib/api";
import type { NotionConfig, NotionPage } from "@/lib/types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Picks the Notion log page that pinned notes (and solved answers) are appended to. */
export default function NotionLogPicker() {
  const qc = useQueryClient();
  const configQuery = useQuery({
    queryKey: ["notion-config"],
    queryFn: () => apiGet<NotionConfig>("/notion/config"),
    retry: false,
  });
  const cfg = configQuery.data;
  const pagesQuery = useQuery({
    queryKey: ["notion-pages"],
    queryFn: () => apiGet<NotionPage[]>("/notion/pages"),
    enabled: Boolean(cfg?.connected),
    retry: false,
  });
  const pages = pagesQuery.data ?? [];
  const titles: Record<string, string> = Object.fromEntries(pages.map((p) => [p.id, p.title]));

  const save = useMutation({
    mutationFn: (id: string) => apiPut<NotionConfig>("/notion/config", { log_page_id: id }),
    onSuccess: (c) => {
      qc.setQueryData(["notion-config"], c);
      toast.success(`New pins will be saved to "${c.log_page_title}"`);
    },
    onError: (e) => {
      const body = e instanceof ApiError ? (e.body as { detail?: unknown }) : undefined;
      toast.error(typeof body?.detail === "string" ? body.detail : "Could not set the Notion log page");
    },
  });

  if (!cfg?.connected) return null;

  return (
    <div
      data-testid="notion-sync-row"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#091120] px-3 py-2"
    >
      <BookOpen size={14} className="shrink-0 text-[#d2a64b]" />
      <span className="text-sm text-neutral-300">
        {cfg.log_page_id ? "Pins are saved to Notion:" : "Save pins to Notion â€” pick your log page:"}
      </span>
      {pagesQuery.isError ? (
        <span className="text-xs text-rose-300" data-testid="notion-sync-error">
          Notion is unreachable right now
        </span>
      ) : (
        <Select value={cfg.log_page_id ?? ""} onValueChange={(v) => v && save.mutate(v)}>
          <SelectTrigger
            size="sm"
            data-testid="notion-log-select"
            className="min-w-[180px] border-white/10 bg-transparent"
          >
            <SelectValue>
              {(v) => (v ? titles[v as string] ?? cfg.log_page_title ?? "Selected page" : "Choose a page")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {pages.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <span className="font-mono text-[10px] text-neutral-600">unpinned notes stay in Notion as history</span>
    </div>
  );
}

