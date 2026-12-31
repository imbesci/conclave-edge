import type { GridCellDetail } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";

export const HISTORY_KIND_LABELS: Record<string, string> = {
  agent: "Agent answer",
  correction: "Corrected",
  confirmation: "Confirmed",
  withdrawal: "Reverted to agent answer",
};
export function HistoryList({ items, className }: { items: GridCellDetail["history"]; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {items.map((h) => (
        <div
          key={h.answer_id}
          className="rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs flex flex-col gap-[3px]"
        >
          <div className="flex justify-between gap-2 flex-wrap">
            <strong>{HISTORY_KIND_LABELS[h.kind] ?? h.kind}</strong>
            <span className="lbl">{dateTime(h.created_at)}</span>
          </div>
          <div className="text-[var(--text)] [overflow-wrap:anywhere]">{h.display}</div>
          <div className="lbl">
            {h.kind === "agent" ? `Asked by ${h.created_by_name}` : h.created_by_name}
            {h.reason ? ` · ${h.reason}` : ""}
          </div>
        </div>
      ))}
    </div>
  );
}
