import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export function ScBanner({
  tone = "info",
  role = "status",
  testId,
  className,
  action,
  children,
}: {
  tone?: "info" | "warn";
  role?: "status" | "alert";
  testId?: string;
  className?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      data-testid={testId}
      className={cn(
        "flex items-center justify-between gap-2.5 flex-wrap px-3.5 py-2.5 rounded-[10px] border text-[13px]",
        tone === "warn"
          ? "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]"
          : "border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--accent-ink)]",
        className,
      )}
    >
      {children}
      {action}
    </div>
  );
}
