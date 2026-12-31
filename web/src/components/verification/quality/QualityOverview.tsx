import { Badge } from "@/components/ui/Badge";
import type { ModelQualityRow } from "@/lib/verification/verification-types";
import { ModelQualityRows } from "./ModelQualityRows";
import { pct, displayModelName, fmtTokens, fmtSeconds } from "./model-quality-helpers";

export const KPI_CLS =
  "flex flex-col gap-[3px] rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3.5 py-3";
export const KPI_VAL_CLS = "text-[20px] font-bold tracking-[-0.02em] text-[var(--text)]";
export type QualityOverviewProps = {
  rows: ModelQualityRow[];
  totals: {
    checked: number;
    claims: number;
    supported: number;
    byAgent: number;
    deskApproved: number;
    badCitations: number;
  };
  supportPct: number | null;
  agentSharePct: number | null;
};
export function QualityOverview({ rows, totals, supportPct, agentSharePct }: QualityOverviewProps) {
  return (
    <>
      <div className="grid grid-cols-4 gap-2.5 max-[720px]:grid-cols-2">
        <div className={KPI_CLS}>
          <span className="lbl">Answers checked</span>
          <span className={KPI_VAL_CLS}>{totals.checked.toLocaleString()}</span>
          <span className="lbl">{totals.claims.toLocaleString()} claims inspected</span>
        </div>
        <div className={KPI_CLS}>
          <span className="lbl">Claims supported</span>
          <span className={KPI_VAL_CLS}>{supportPct != null ? `${supportPct}%` : "—"}</span>
          <span className="lbl">
            {totals.supported.toLocaleString()} of {totals.claims.toLocaleString()} claims
          </span>
        </div>
        <div className={KPI_CLS}>
          <span className="lbl">Needed agent lookup</span>
          <span className={KPI_VAL_CLS}>{agentSharePct != null ? `${agentSharePct}%` : "—"}</span>
          <span className="lbl">{totals.byAgent.toLocaleString()} confirmed by checker agent</span>
        </div>
        <div className={KPI_CLS}>
          <span className="lbl">Desk approvals / Reports</span>
          <span className={KPI_VAL_CLS}>
            {totals.deskApproved.toLocaleString()} / {totals.badCitations.toLocaleString()}
          </span>
          <span className="lbl">Signed off vs. bad citations reported</span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-[10px] border border-[var(--line)] bg-[var(--card)] max-[720px]:hidden">
        <table className="w-full border-collapse text-[13px] [&_th]:whitespace-nowrap [&_th]:border-b [&_th]:border-[var(--line)] [&_th]:bg-[var(--panel)] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:align-middle [&_th]:text-[11.5px] [&_th]:font-semibold [&_th]:text-[var(--muted-text)] [&_td]:border-b [&_td]:border-[var(--line)] [&_td]:px-3 [&_td]:py-2.5 [&_td]:text-left [&_td]:align-middle [&_tr:last-child_td]:border-b-0 [&_th.num]:text-right [&_th.num]:tabular-nums [&_td.num]:text-right [&_td.num]:tabular-nums">
          <thead>
            <tr>
              <th>Model &amp; role</th>
              <th className="num">Answers checked</th>
              <th className="num">Claims supported</th>
              <th className="num">Needed agent check</th>
              <th className="num">Desk-approved</th>
              <th className="num">Bad citations</th>
              <th className="num">Avg tokens</th>
              <th className="num">Avg time</th>
            </tr>
          </thead>
          <ModelQualityRows rows={rows} />
        </table>
      </div>

      <div className="hidden flex-col gap-2.5 max-[720px]:flex">
        {rows.map((r) => {
          const sup = pct(r.claims_supported, r.claims);
          const ag = pct(r.claims_by_agent, r.claims_supported);
          return (
            <div key={`${r.model}::${r.role}:m`} className="policy-card">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="[overflow-wrap:anywhere]">{displayModelName(r.model)}</strong>
                <Badge variant="outline">@{r.role}</Badge>
                {r.small_sample && <Badge variant="warning">Small sample</Badge>}
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12.5px]">
                <div>
                  <span className="lbl">Checked: </span>
                  <strong>
                    {r.checked}/{r.answers}
                  </strong>
                </div>
                <div>
                  <span className="lbl">Supported: </span>
                  <strong>{sup != null ? `${sup}% (${r.claims_supported}/${r.claims})` : "—"}</strong>
                </div>
                <div>
                  <span className="lbl">Agent lookup: </span>
                  <strong>{ag != null ? `${ag}% (${r.claims_by_agent})` : "—"}</strong>
                </div>
                <div>
                  <span className="lbl">Desk / Reports: </span>
                  <strong>
                    {r.desk_approved} / {r.bad_citations}
                  </strong>
                </div>
                <div>
                  <span className="lbl">Avg tokens: </span>
                  <strong>{fmtTokens(r.avg_tokens)}</strong>
                </div>
                <div>
                  <span className="lbl">Avg time: </span>
                  <strong>{fmtSeconds(r.avg_ms)}</strong>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
