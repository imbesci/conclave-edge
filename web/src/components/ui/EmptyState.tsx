import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "geist-dot-canvas flex flex-col items-center justify-center rounded-[8px] border border-dashed border-[var(--line-strong)] text-center",
        compact ? "gap-2 px-5 py-8" : "gap-2.5 px-6 py-14",
        className,
      )}
    >
      {icon && (
        <div className="mb-1 inline-flex size-10 items-center justify-center rounded-[6px] border border-border bg-card text-foreground">
          {icon}
        </div>
      )}
      <h2 className="m-0 text-[15px] font-medium tracking-[-0.02em] text-foreground">{title}</h2>
      {description && (
        <p className="m-0 max-w-[46ch] text-[13px] leading-relaxed text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}
