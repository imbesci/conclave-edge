import { Button } from "@/components/ui/Button";
import type { Person } from "@/lib/api";
import { stateLabel, formatChecksEstimate, formatShortTime } from "@/lib/monitors/monitor-words";
import { type MonitorSummary } from "@/lib/monitors/monitor-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

type MonitorRowsProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  filtered: MonitorSummary[];
  busyId: string | null;
  quickConfirm: (m: MonitorSummary) => Promise<void>;
};
export function MonitorRows({ me, navigate, filtered, busyId, quickConfirm }: MonitorRowsProps) {
  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--card)] divide-y divide-[var(--line)]">
      {filtered.map((m) => {
        const subjectNames = new Map(m.subjects.map((s) => [s.id, s.name]));
        const figureNames = new Map(m.figures.map((f) => [f.id, f.name]));
        const isWatchlist = m.subjects.length > 1;
        const valueCells = m.latest.filter((r) => r.status === "value");
        return (
          <article
            key={m.monitor_id}
            className="is-link flex items-center gap-x-6 gap-y-3 flex-wrap px-4 py-3.5 hover:bg-[var(--hover)] first:rounded-t-[11px] last:rounded-b-[11px]"
          >
            <div className="flex-[1_1_320px] min-w-0">
              <button
                type="button"
                className="link-cover text-sm font-semibold [overflow-wrap:anywhere]"
                onClick={() => navigate({ view: "monitors", monitorId: m.monitor_id })}
              >
                {m.name}
              </button>
              <div className="mt-[3px] flex flex-wrap gap-x-3.5 gap-y-0.5 text-[12.5px] text-[var(--muted-text)]">
                <span
                  className={cn(
                    "state",
                    m.breaches > 0
                      ? "is-bad"
                      : m.state === "attention"
                        ? "is-warn"
                        : m.state === "confirm"
                          ? "is-new"
                          : m.state === "watching" && "is-ok",
                  )}
                >
                  {m.breaches > 0
                    ? `${m.breaches} ${m.breaches === 1 ? "breach" : "breaches"}`
                    : m.checking
                      ? "Checking"
                      : stateLabel(m.state)}
                </span>
                <span className="truncate max-w-[min(260px,60vw)]" title={m.space_name}>
                  {m.space_name}
                </span>
                <span title={formatChecksEstimate(m.checks_per_month, m.on_changes)}>
                  {m.last_check ? `Checked ${formatShortTime(m.last_check.created_at)}` : "Not checked yet"}
                </span>
                {m.next_check_at && <span>Next {formatShortTime(m.next_check_at)}</span>}
              </div>
              {m.state_reason && (
                <p className="mt-1 mb-0 text-[12.5px] text-[var(--soft)] line-clamp-1">{m.state_reason}</p>
              )}
              {!m.state_reason && m.last_alert && (
                <p
                  className="mt-1 mb-0 text-[12.5px] text-[var(--soft)] line-clamp-1"
                  title={m.last_alert.summary}
                >
                  {formatShortTime(m.last_alert.created_at)}: {m.last_alert.summary}
                </p>
              )}
            </div>

            {valueCells.length > 0 && (
              <dl className="m-0 flex items-center flex-wrap gap-x-6 gap-y-2 max-w-full">
                {valueCells.slice(0, 3).map((c) => {
                  const sub = subjectNames.get(c.subject) ?? "";
                  const fig = figureNames.get(c.figure) ?? "";
                  const label = isWatchlist ? `${sub} · ${fig}` : fig || sub;
                  return (
                    <div key={`${c.subject}-${c.figure}`}>
                      <dt
                        className="max-w-[190px] [overflow-wrap:anywhere] text-balance leading-[1.35] text-xs text-[var(--muted-text)]"
                        title={label}
                      >
                        {label}
                      </dt>
                      <dd
                        className={cn(
                          "m-0 text-[15px] font-semibold tabular-nums",
                          c.breached.length > 0 && "text-[var(--alert-ink)]",
                        )}
                      >
                        {c.shown}
                      </dd>
                    </div>
                  );
                })}
                {valueCells.length > 3 && <span className="lbl">+{valueCells.length - 3}</span>}
              </dl>
            )}

            {m.state === "confirm" && m.created_by === me.principal_id && (
              <Button
                size="sm"
                variant="accent"
                className="above"
                disabled={busyId === m.monitor_id}
                onClick={() => void quickConfirm(m)}
              >
                {busyId === m.monitor_id && <Loader2 size={12} className="animate-spin" />}
                Start
              </Button>
            )}
          </article>
        );
      })}
    </div>
  );
}
