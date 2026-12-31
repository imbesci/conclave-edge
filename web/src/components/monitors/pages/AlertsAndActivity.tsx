import { Badge } from "@/components/ui/Badge";
import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import { formatDateTime, triggerLabel } from "@/lib/monitors/monitor-words";
import { type MonitorDetail } from "@/lib/monitors/monitor-types";
import { SectionCard } from "../shared/SectionCard";

export const CHECK_STATUS: Record<
  string,
  { variant: "success" | "warning" | "destructive" | "accent" | "secondary"; label: string }
> = {
  ok: { variant: "success", label: "Checked" },
  attention: { variant: "warning", label: "Needs attention" },
  failed: { variant: "destructive", label: "Failed" },
  running: { variant: "accent", label: "Checking…" },
};
type AlertsAndActivityProps = { detail: MonitorDetail };
export function AlertsAndActivity({ detail }: AlertsAndActivityProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] max-sm:grid-cols-1 gap-3.5">
      <SectionCard title="Past alerts" right={<span className="lbl">{detail.alerts.length}</span>}>
        {detail.alerts.length === 0 ? (
          <p className="lbl m-0">
            No alerts have fired yet. Alerts are recorded once when a condition becomes true.
          </p>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">
            {detail.alerts.map((a) => (
              <li key={a.alert_id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <span className="text-[13.5px] font-[550] text-[var(--text)] break-words">{a.summary}</span>
                  <span className="lbl shrink-0">{formatDateTime(a.created_at)}</span>
                </div>
                {a.evidence && (
                  <div className="mt-1.5">
                    <EvidenceLink evidence={a.evidence} context={{ spaceId: detail.space_id }} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Recent checks" right={<span className="lbl">Limit {detail.daily_limit}/day</span>}>
        {detail.checks.length === 0 ? (
          <p className="lbl m-0">No checks have run yet.</p>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">
            {detail.checks.map((c) => {
              const st = CHECK_STATUS[c.status] ?? { variant: "secondary" as const, label: c.status };
              return (
                <li key={c.check_id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant={st.variant}>{st.label}</Badge>
                      <span className="text-[12.5px] text-[var(--muted-text)]">
                        {triggerLabel(c.trigger)}
                      </span>
                    </div>
                    <span className="lbl">{formatDateTime(c.created_at)}</span>
                  </div>
                  {c.problem && (
                    <div className="mt-[5px] text-[12.5px] text-[var(--warn-ink)] break-words">
                      {c.problem}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
