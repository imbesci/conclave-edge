import { cn } from "@/lib/utils";

export function ProgressBar({ pct, done, className }: { pct: number; done?: boolean; className?: string }) {
  return (
    <div className={cn("h-[5px] rounded-full bg-[var(--surface-subtle)] overflow-hidden", className)}>
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-200",
          done ? "bg-[var(--ok)]" : "bg-[var(--brand-accent)]",
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
