import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Hash, Lock, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import type { CollabSession, SlackChannel, SlackConfig, SlackPostResult } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

function errorText(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    const body = e.body as { detail?: unknown } | undefined;
    if (body && typeof body.detail === "string") return body.detail;
  }
  return e instanceof Error ? e.message : fallback;
}

export default function SlackPostButton({
  session,
  onPosted,
}: {
  session: CollabSession;
  onPosted: (at: string) => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<SlackChannel | null>(null);
  const [filter, setFilter] = useState("");

  const configQuery = useQuery({
    queryKey: ["slack-config"],
    queryFn: () => apiGet<SlackConfig>("/slack/config"),
    retry: false,
  });
  const channelsQuery = useQuery({
    queryKey: ["slack-channels"],
    queryFn: () => apiGet<SlackChannel[]>("/slack/channels"),
    enabled: open,
    retry: false,
  });

  const cfg = configQuery.data;
  const channels = channelsQuery.data ?? [];
  const selectedId = picked?.id ?? cfg?.last_channel_id ?? null;
  const selected = picked ?? channels.find((c) => c.id === selectedId) ?? null;
  const shown = channels.filter((c) => c.name.toLowerCase().includes(filter.trim().toLowerCase()));

  const post = useMutation({
    mutationFn: () =>
      apiPost<SlackPostResult>(`/collab/${session.id}/slack`, {
        channel_id: selected?.id ?? "",
        channel_name: selected?.name ?? "",
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["slack-config"] });
      qc.invalidateQueries({ queryKey: ["collab-sessions"] });
      onPosted(res.posted_at);
      setOpen(false);
      toast.success(`Posted to #${selected?.name ?? "channel"} in Slack`);
    },
    onError: (e) => toast.error(errorText(e, "Could not post to Slack")),
  });

  if (session.status !== "solved" || !cfg?.connected) return null;
  const sent = Boolean(session.slack_posted_at);

  return (
    <>
      <Button variant="outline" size="sm" data-testid="collab-slack-button" onClick={() => setOpen(true)}>
        {sent ? (
          <Check size={13} className="mr-1.5 text-emerald-300" />
        ) : (
          <MessageCircle size={13} className="mr-1.5" />
        )}
        {sent ? "Posted to Slack" : "Post to Slack"}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="slack-post-dialog" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Post the answer to Slack</DialogTitle>
            <DialogDescription>
              The question and the final answer are posted by the Emergent bot to the channel you pick.
            </DialogDescription>
          </DialogHeader>

          {channelsQuery.isLoading ? (
            <p className="text-sm text-neutral-500" data-testid="slack-channels-loading">
              Loading channelsâ€¦
            </p>
          ) : channelsQuery.isError ? (
            <p className="text-sm text-rose-300" data-testid="slack-channels-error">
              {errorText(channelsQuery.error, "Could not reach Slack")}
            </p>
          ) : (
            <div className="space-y-2">
              <Input
                data-testid="slack-channel-filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter channelsâ€¦"
                className="border-white/10 bg-[#091120]"
              />
              {shown.length === 0 ? (
                <p className="text-sm text-neutral-500" data-testid="slack-channels-empty">
                  No channels match.
                </p>
              ) : (
                <ul className="max-h-60 space-y-1 overflow-y-auto" data-testid="slack-channel-list">
                  {shown.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        data-testid={`slack-channel-${c.id}`}
                        onClick={() => setPicked(c)}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-sm transition-colors",
                          selectedId === c.id
                            ? "border-[#d2a64b]/60 bg-[#d2a64b]/10 text-neutral-100"
                            : "border-white/10 bg-white/5 text-neutral-300 hover:border-white/25"
                        )}
                      >
                        {c.is_private ? (
                          <Lock size={13} className="shrink-0 text-neutral-500" />
                        ) : (
                          <Hash size={13} className="shrink-0 text-neutral-500" />
                        )}
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                        {selectedId === c.id && <Check size={14} className="text-[#d2a64b]" />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-neutral-500">
                Private channel missing? Add the Emergent app to it in Slack first.
              </p>
            </div>
          )}

          {sent && (
            <p className="font-mono text-xs text-emerald-300/80" data-testid="slack-already-posted">
              Already posted once â€” posting again sends another message.
            </p>
          )}

          <DialogFooter>
            <Button data-testid="slack-post-confirm" onClick={() => post.mutate()} disabled={!selected || post.isPending}>
              {post.isPending ? "Postingâ€¦" : selected ? `Post to #${selected.name}` : "Pick a channel"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

