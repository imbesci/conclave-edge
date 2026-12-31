import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

const BANNER_TONE = {
  info: "bg-[var(--accent-bg)] border-[var(--accent-line)] text-[var(--accent-ink)]",
  warn: "bg-[var(--warn-bg)] border-[var(--warn-line)] text-[var(--warn-ink)]",
  alert: "bg-[var(--alert-bg)] border-[var(--alert-line)] text-[var(--alert-ink)]",
} as const;

export function Banner({
  tone,
  role,
  action,
  children,
}: {
  tone: keyof typeof BANNER_TONE;
  role?: "status" | "alert";
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex items-center justify-between gap-3 flex-wrap rounded-[10px] border px-3.5 py-[11px] mb-3.5 text-[13px] leading-[1.45] [overflow-wrap:anywhere]",
        BANNER_TONE[tone],
      )}
    >
      <span className="flex items-center gap-2 min-w-0">{children}</span>
      {action}
    </div>
  );
}
