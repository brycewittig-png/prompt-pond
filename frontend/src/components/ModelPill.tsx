import type { AIModel } from "@/lib/types";
import { cn } from "@/lib/utils";

interface ModelPillProps {
  model: AIModel;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  testid?: string;
}

export default function ModelPill({ model, selected, disabled, onClick, testid }: ModelPillProps) {
  const ready = model.status === "ready";
  return (
    <button
      type="button"
      data-testid={testid}
      onClick={onClick}
      disabled={disabled}
      style={{
        borderColor: selected ? model.color : undefined,
        boxShadow: selected ? `0 0 14px ${model.color}55` : undefined,
      }}
      className={cn(
        "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-all",
        selected ? "border-white/20 bg-white/10" : "border-white/10 bg-white/5 hover:bg-white/10",
        disabled && "cursor-not-allowed opacity-50"
      )}
    >
      <span
        className="h-2.5 w-2.5 rounded-full"
        style={{
          backgroundColor: model.color,
          boxShadow: ready ? `0 0 8px ${model.color}88` : "none",
          opacity: ready ? 1 : 0.35,
        }}
      />
      <span className="text-neutral-200">{model.name}</span>
      {model.cost_tier !== "standard" && ready && (
        <span className="font-mono text-[10px] uppercase tracking-wide text-[#dcb45f]">
          {model.cost_tier === "free" ? "free" : "low cost"}
        </span>
      )}
      {!ready && (
        <span className="font-mono text-[10px] uppercase tracking-wide text-neutral-500">
          {model.status}
        </span>
      )}
    </button>
  );
}

