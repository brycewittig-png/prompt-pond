import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Pin, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import type { AIModel, BoardNote } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import NotionLogPicker from "@/components/NotionLogPicker";

export default function AiBoard({ models }: { models: AIModel[] }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [author, setAuthor] = useState("You");

  const notesQuery = useQuery({
    queryKey: ["board"],
    queryFn: () => apiGet<BoardNote[]>("/board"),
    refetchInterval: 20000,
    retry: false,
  });

  const add = useMutation({
    mutationFn: (body: { author: string; text: string }) => apiPost<BoardNote>("/board", body),
    onSuccess: () => {
      setText("");
      qc.invalidateQueries({ queryKey: ["board"] });
    },
    onError: () => toast.error("Could not add the note"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiDelete<{ deleted: boolean }>(`/board/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["board"] }),
    onError: () => toast.error("Could not delete the note"),
  });

  const pin = useMutation({
    mutationFn: (note: BoardNote) =>
      apiPatch<BoardNote>(`/board/${note.id}`, { pinned: !note.pinned }),
    onSuccess: (note) => {
      qc.invalidateQueries({ queryKey: ["board"] });
      if (!note.pinned) return;
      if (note.notion_synced_at) toast.success("Pinned and saved to your Notion log");
      else if (note.notion_sync_error) toast.message(`Pinned â€” not saved to Notion: ${note.notion_sync_error}`);
    },
    onError: () => toast.error("Could not update the pin"),
  });

  const notes = notesQuery.data ?? [];

  return (
    <Card data-testid="ai-board-card">
      <CardHeader>
        <CardTitle>AI Board</CardTitle>
        <CardDescription>
          A shared scratchpad for you and the pond â€” instructions, snippets, reminders.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <NotionLogPicker />
        <div className="space-y-2">
          <Textarea
            data-testid="board-note-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Leave a note for the pondâ€¦"
            className="min-h-[90px] border-white/10 bg-[#091120]"
          />
          <div className="flex items-center gap-2">
            <Select value={author} onValueChange={setAuthor}>
              <SelectTrigger
                data-testid="board-author-select"
                className="w-[200px] border-white/10 bg-[#091120]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="You">You</SelectItem>
                {models.map((m) => (
                  <SelectItem key={m.slug} value={m.name}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              data-testid="board-add-button"
              onClick={() => add.mutate({ author, text: text.trim() })}
              disabled={!text.trim() || add.isPending}
            >
              {add.isPending ? "Addingâ€¦" : "Add note"}
            </Button>
          </div>
        </div>

        {notesQuery.isError ? (
          <p className="text-sm text-neutral-500" data-testid="board-error">
            The board is unreachable right now.
          </p>
        ) : notes.length === 0 ? (
          <p className="text-sm text-neutral-500" data-testid="board-empty">
            No notes yet.
          </p>
        ) : (
          <ul className="space-y-3" data-testid="board-note-list">
            {notes.map((n) => (
              <li
                key={n.id}
                className="rise-in rounded-xl border border-white/10 bg-[#091120] px-4 py-3"
                style={
                  n.pinned
                    ? { borderLeft: "3px solid #d2a64b", backgroundColor: "rgba(210, 166, 75, 0.06)" }
                    : undefined
                }
                data-testid="board-note"
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[#dcb45f]">
                      {n.author}
                    </span>
                    {n.notion_synced_at && (
                      <span
                        data-testid="board-notion-chip"
                        title="Saved to your Notion log"
                        className="font-mono text-[9px] uppercase tracking-widest text-neutral-500"
                      >
                        in notion
                      </span>
                    )}
                    {n.pinned && (
                      <span
                        data-testid="board-pinned-chip"
                        className="rounded-full border border-[#d2a64b]/40 bg-[#d2a64b]/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-widest text-[#dcb45f]"
                      >
                        pinned
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-[11px] text-neutral-500">
                      {format(new Date(n.created_at), "MMM d Â· HH:mm")}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      data-testid={`board-pin-${n.id}`}
                      onClick={() => pin.mutate(n)}
                      aria-label={n.pinned ? "Unpin note" : "Pin note"}
                      className={n.pinned ? "text-[#d2a64b]" : "text-neutral-500"}
                    >
                      <Pin size={13} fill={n.pinned ? "currentColor" : "none"} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      data-testid={`board-delete-${n.id}`}
                      onClick={() => remove.mutate(n.id)}
                      aria-label="Delete note"
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-300">{n.text}</p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

