import type { ReactNode } from "react";
import type { AIModel } from "@/lib/types";

interface BlendedHeaderProps {
  ai1: AIModel;
  ai2: AIModel;
  children?: ReactNode;
  testid?: string;
}

/**
 * The two-AI blend: a full-strength gradient border (ai1 -> ai2) around a panel
 * tinted with both colors at low alpha, slowly shifting while they collaborate.
 */
export default function BlendedHeader({ ai1, ai2, children, testid }: BlendedHeaderProps) {
  return (
    <div
      data-testid={testid ?? "blended-color-banner"}
      className="rounded-2xl p-[1.5px]"
      style={{ background: `linear-gradient(135deg, ${ai1.color}, ${ai2.color})` }}
    >
      <div
        className="animated-blend rounded-2xl px-4 py-3"
        style={{
          backgroundColor: "#0d1b30",
          backgroundImage: `linear-gradient(135deg, ${ai1.color}1f, ${ai2.color}1f, ${ai1.color}1f)`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

