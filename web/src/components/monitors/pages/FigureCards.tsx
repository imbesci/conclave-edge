import { Badge } from "@/components/ui/Badge";
import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import { formatShortTime } from "@/lib/monitors/monitor-words";
import {
  type MonitorDetail,
  type MonitorReading,
  type MonitorHistorySeries,
} from "@/lib/monitors/monitor-types";
import { cn } from "@/lib/utils";
import { MonitorChart } from "../MonitorChart";

type FigureCardsProps = {
  detail: MonitorDetail;
  latestByCell: Map<string, MonitorReading>;
  historyByCell: Map<string, MonitorHistorySeries>;
  conditionTextById: Map<string, string>;
  focusedCell: string | null;
};

export function FigureCards({
  detail,
  latestByCell,
  historyByCell,
  conditionTextById,
  focusedCell,
}: FigureCardsProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(310px,100%),1fr))] max-sm:grid-cols-1 gap-3">
      {detail.subjects.flatMap((s) =>
        detail.figures.map((f) => {
          const cellKey = `${s.id}|${f.id}`;
          const r = latestByCell.get(cellKey);
          const hist = historyByCell.get(cellKey);
          const breached = Boolean(r && r.breached.length > 0);
          return (
            <article
              key={cellKey}
              id={`mon-cell-${cellKey}`}
              className={cn(
                "bg-[var(--card)] border border-[var(--line)] rounded-xl p-[15px] shadow-[var(--shadow-card)] min-w-0",
                breached && "border-[var(--alert-line)]",
                focusedCell === cellKey && "shadow-[0_0_0_2px_var(--ring)]",
              )}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold text-[var(--muted-text)] [overflow-wrap:anywhere]">
                    {s.name}
                  </div>
                  <div className="mt-px text-[14.5px] font-semibold text-[var(--text)] [overflow-wrap:anywhere]">
                    {f.name}
                  </div>
                  {f.note && <div className="lbl mt-0.5">{f.note}</div>}
                </div>
                <div
                  className={cn(
                    "text-2xl font-bold tracking-[-0.02em] tabular-nums leading-[1.15] text-right shrink-0",
                    breached ? "text-[var(--alert-ink)]" : "text-[var(--text)]",
                  )}
                >
                  {r && r.status === "value" ? r.shown : "—"}
                </div>
              </div>

              {breached && r && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {r.breached.map((cid) => (
                    <Badge key={cid} variant="destructive">
                      {conditionTextById.get(cid) ?? "Condition breached"}
                    </Badge>
                  ))}
                </div>
              )}

              <div className="mt-2 flex items-center justify-between gap-2 flex-wrap text-xs text-[var(--muted-text)]">
                <span>
                  {r && r.status === "value"
                    ? r.as_of_text
                      ? `As of ${r.as_of_text} · checked ${formatShortTime(r.checked_at)}`
                      : `Checked ${formatShortTime(r.checked_at)}`
                    : detail.checking
                      ? "Looking up current figure…"
                      : "No confirmed reading yet"}
                </span>
                {r?.evidence && <EvidenceLink evidence={r.evidence} context={{ spaceId: detail.space_id }} />}
              </div>

              {r && r.status !== "value" && r.problem && (
                <div className="mt-1.5 text-[12.5px] text-[var(--warn-ink)] [overflow-wrap:anywhere]">
                  {r.problem}
                </div>
              )}
              {r?.newer_problem && (
                <div className="mt-1.5 text-[12.5px] text-[var(--warn-ink)] [overflow-wrap:anywhere]">
                  Newer check ({formatShortTime(r.tried_at)}): {r.newer_problem}
                </div>
              )}

              {hist && <MonitorChart series={hist} currency={r?.currency ?? null} />}
            </article>
          );
        }),
      )}
    </div>
  );
}
