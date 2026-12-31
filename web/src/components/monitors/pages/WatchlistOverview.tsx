import { Badge } from "@/components/ui/Badge";
import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import { formatShortTime } from "@/lib/monitors/monitor-words";
import { type MonitorDetail, type MonitorReading } from "@/lib/monitors/monitor-types";
import { cn } from "@/lib/utils";
import { SectionCard } from "../shared/SectionCard";

type WatchlistOverviewProps = {
  detail: MonitorDetail;
  latestByCell: Map<string, MonitorReading>;
  focusChart: (cellKey: string) => void;
};

export function WatchlistOverview({ detail, latestByCell, focusChart }: WatchlistOverviewProps) {
  return (
    <SectionCard
      title="Watchlist overview"
      ariaLabel="Watchlist table"
      right={
        <span className="lbl">
          {detail.subjects.length} subjects &middot; {detail.figures.length}{" "}
          {detail.figures.length === 1 ? "figure" : "figures"}
        </span>
      }
    >
      <div className="overflow-x-auto rounded-[9px] border border-[var(--line)]">
        <table className="mon-matrix w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className="bg-[var(--surface-subtle)] px-3 py-2.5 text-left align-top text-xs font-semibold text-[var(--muted-text)] whitespace-nowrap border-b border-[var(--line)]">
                Subject
              </th>
              {detail.figures.map((f) => (
                <th
                  key={f.id}
                  className="bg-[var(--surface-subtle)] px-3 py-2.5 text-left align-top text-xs font-semibold text-[var(--muted-text)] whitespace-nowrap border-b border-[var(--line)]"
                >
                  <div>{f.name}</div>
                  {f.note && <div className="font-normal text-[11px] text-[var(--muted-text)]">{f.note}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&_tr:last-child_td]:border-b-0">
            {detail.subjects.map((s) => (
              <tr key={s.id}>
                <td className="sticky left-0 max-w-[160px] truncate whitespace-nowrap border-b border-[var(--line)] bg-[var(--card)] px-3 py-2.5 align-top font-semibold text-[var(--text)]">
                  {s.name}
                </td>
                {detail.figures.map((f) => {
                  const cellKey = `${s.id}|${f.id}`;
                  const r = latestByCell.get(cellKey);
                  const breached = Boolean(r && r.breached.length > 0);
                  return (
                    <td
                      key={f.id}
                      className={cn(
                        "cursor-pointer border-b border-[var(--line)] px-3 py-2.5 text-left align-top",
                        breached && "bg-[var(--alert-bg)]",
                      )}
                      onClick={() => focusChart(cellKey)}
                    >
                      {r && r.status === "value" ? (
                        <>
                          <div
                            className={cn(
                              "text-sm font-[650] tabular-nums",
                              breached ? "text-[var(--alert-ink)]" : "text-[var(--text)]",
                            )}
                          >
                            {r.shown}
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[var(--muted-text)]">
                            {r.as_of_text || formatShortTime(r.checked_at)}
                          </div>
                          {breached && (
                            <div className="mt-1">
                              <Badge variant="destructive">Breached</Badge>
                            </div>
                          )}
                          {r.newer_problem && (
                            <div className="mt-0.5 text-[11.5px] text-[var(--warn-ink)]">
                              Latest check unconfirmed
                            </div>
                          )}
                          {r.evidence && (
                            <div className="mt-[5px]">
                              <EvidenceLink evidence={r.evidence} context={{ spaceId: detail.space_id }} />
                            </div>
                          )}
                        </>
                      ) : r ? (
                        <>
                          <div className="lbl">Not available</div>
                          {r.problem && (
                            <div className="mt-0.5 text-[11.5px] text-[var(--muted-text)]">{r.problem}</div>
                          )}
                        </>
                      ) : (
                        <span className="lbl">
                          {detail.checking ? "Checking…" : "Waiting for first check"}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
