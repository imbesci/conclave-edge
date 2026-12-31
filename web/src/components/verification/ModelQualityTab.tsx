import { AlertTriangle, BarChart3, Loader2, Lock, RefreshCw } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/utils";
import { verificationApi, type ModelQualityReport, type ModelQualityRow } from "@/lib/verification";
import { Badge, Button } from "../ui/primitives";

const KPI_CLS =
  "flex flex-col gap-[3px] rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3.5 py-3";
const KPI_VAL_CLS = "text-[20px] font-bold tracking-[-0.02em] text-[var(--text)]";

const PERIOD_OPTIONS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 365, label: "Last 365 days" },
];

function pct(part: number, whole: number): number | null {
  if (!whole || whole <= 0) return null;
  return Math.round((part / whole) * 100);
}

function fmtSeconds(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  return `${(ms / 1000).toFixed(1)}s`;
}

function fmtTokens(tokens: number | null): string {
  if (tokens == null || !Number.isFinite(tokens)) return "—";
  return tokens.toLocaleString();
}

function displayModelName(model: string): string {
  if (!model) return "Default / unrecorded";
  return model;
}

type QualityHeaderProps = {
  loading: boolean;
  load: (period: number) => Promise<void>;
  days: number;
  setDays: Dispatch<SetStateAction<number>>;
  roles: string[];
  roleFilter: string;
  setRoleFilter: Dispatch<SetStateAction<string>>;
};

function QualityHeader({
  loading,
  load,
  days,
  setDays,
  roles,
  roleFilter,
  setRoleFilter,
}: QualityHeaderProps) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2.5 [&>*]:min-w-0 [&>*]:max-w-full">
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <div className="tab-strip compact" role="tablist" aria-label="Reporting window">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.days}
              type="button"
              role="tab"
              aria-selected={days === opt.days}
              aria-label={opt.label}
              className={cn(days === opt.days && "on")}
              onClick={() => setDays(opt.days)}
            >
              <span>
                <span className="max-sm:hidden">Last </span>
                {opt.days} days
              </span>
            </button>
          ))}
        </div>

        {roles.length > 1 && (
          <select
            aria-label="Filter by agent role"
            className="version-select"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="all">All roles</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                @{r}
              </option>
            ))}
          </select>
        )}
      </div>

      <Button size="sm" variant="outline" disabled={loading} onClick={() => void load(days)}>
        <RefreshCw size={12} className={loading ? "animate-spin" : undefined} />
        Refresh
      </Button>
    </div>
  );
}

type QualityOverviewProps = {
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

function QualityOverview({ rows, totals, supportPct, agentSharePct }: QualityOverviewProps) {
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
          <tbody>
            {rows.map((r) => {
              const sup = pct(r.claims_supported, r.claims);
              const ag = pct(r.claims_by_agent, r.claims_supported);
              const desk = pct(r.desk_approved, r.answers);
              return (
                <tr key={`${r.model}::${r.role}`}>
                  <td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="[overflow-wrap:anywhere]">{displayModelName(r.model)}</strong>
                      <Badge variant="outline">@{r.role}</Badge>
                      {r.small_sample && (
                        <Badge
                          variant="warning"
                          title="Fewer than 20 checked answers or 50 claims — interpret percentages with caution"
                        >
                          <AlertTriangle size={10} /> Small sample
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td className="num">
                    <strong>{r.checked.toLocaleString()}</strong>
                    <span className="lbl"> / {r.answers.toLocaleString()}</span>
                  </td>
                  <td className="num">
                    {sup != null ? (
                      <div className="inline-flex items-center justify-end gap-2">
                        <div
                          className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-[var(--line)]"
                          aria-hidden="true"
                        >
                          <div
                            className={cn(
                              "h-full rounded-full",
                              sup < 70
                                ? "bg-[var(--alert-ink)]"
                                : sup < 90
                                  ? "bg-[var(--warn-ink)]"
                                  : "bg-[var(--ok)]",
                            )}
                            style={{ width: `${sup}%` }}
                          />
                        </div>
                        <span>
                          <strong>{sup}%</strong>{" "}
                          <span className="lbl">
                            ({r.claims_supported}/{r.claims})
                          </span>
                        </span>
                      </div>
                    ) : (
                      <span className="lbl">—</span>
                    )}
                  </td>
                  <td className="num">
                    {ag != null ? (
                      <span>
                        {ag}% <span className="lbl">({r.claims_by_agent})</span>
                      </span>
                    ) : (
                      <span className="lbl">—</span>
                    )}
                  </td>
                  <td className="num">
                    {r.desk_approved.toLocaleString()}
                    {desk != null && <span className="lbl"> ({desk}%)</span>}
                  </td>
                  <td className="num">
                    <span className={cn(r.bad_citations > 0 && "font-semibold text-[var(--alert-ink)]")}>
                      {r.bad_citations.toLocaleString()}
                    </span>
                  </td>
                  <td className="num">{fmtTokens(r.avg_tokens)}</td>
                  <td className="num">{fmtSeconds(r.avg_ms)}</td>
                </tr>
              );
            })}
          </tbody>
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

export function ModelQualityTab() {
  const [error, setError] = useState<{ status?: number; message: string } | null>(null);
  const [report, setReport] = useState<ModelQualityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (period: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await verificationApi.modelQuality(period);
      setReport(res);
    } catch (err: any) {
      setError({
        status: err?.status,
        message: (err as Error).message || "Could not load model quality metrics",
      });
    } finally {
      setLoading(false);
    }
  }, []);
  const [days, setDays] = useState<number>(30);
  useEffect(() => {
    void load(days);
  }, [days, load]);
  const roles = useMemo(() => {
    const set = new Set<string>();
    for (const r of report?.rows ?? []) set.add(r.role);
    return [...set].sort();
  }, [report]);
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const rows: ModelQualityRow[] = useMemo(() => {
    const all = report?.rows ?? [];
    return roleFilter === "all" ? all : all.filter((r) => r.role === roleFilter);
  }, [report, roleFilter]);
  const totals = useMemo(() => {
    let checked = 0;
    let claims = 0;
    let supported = 0;
    let byAgent = 0;
    let deskApproved = 0;
    let badCitations = 0;
    for (const r of rows) {
      checked += r.checked;
      claims += r.claims;
      supported += r.claims_supported;
      byAgent += r.claims_by_agent;
      deskApproved += r.desk_approved;
      badCitations += r.bad_citations;
    }
    return { checked, claims, supported, byAgent, deskApproved, badCitations };
  }, [rows]);
  const supportPct = pct(totals.supported, totals.claims);
  const agentSharePct = pct(totals.byAgent, totals.supported);
  return (
    <div className="flex min-w-0 flex-col gap-3.5" data-testid="conclave-model-quality-tab">
      <QualityHeader
        loading={loading}
        load={load}
        days={days}
        setDays={setDays}
        roles={roles}
        roleFilter={roleFilter}
        setRoleFilter={setRoleFilter}
      />

      <p className="lbl m-0">
        Totals only. Groups with fewer than {report?.min_answers ?? 5} answers or {report?.min_people ?? 3}{" "}
        people are left out, so nobody can be singled out.
      </p>

      {error?.status === 403 ? (
        <div className="empty-card" role="alert">
          <Lock size={22} className="text-muted-foreground" />
          <strong>Platform administrator access required</strong>
          <span className="lbl">
            You no longer have permission to view firm-wide model quality comparisons.
          </span>
        </div>
      ) : error ? (
        <div className="alert-box" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{error.message}</span>
            <Button size="sm" variant="outline" onClick={() => void load(days)}>
              Retry
            </Button>
          </div>
        </div>
      ) : loading && !report ? (
        <div className="empty-card">
          <Loader2 size={20} className="animate-spin text-muted-foreground" />
          <span className="lbl">Loading model quality totals…</span>
        </div>
      ) : rows.length === 0 ? (
        <div className="empty-card">
          <BarChart3 size={22} className="text-muted-foreground" />
          <strong>No qualifying model groups yet</strong>
          <span className="lbl">
            Groups appear here once a model and role have at least {report?.min_answers ?? 5} answers asked by
            at least {report?.min_people ?? 3} people in the selected window.
          </span>
        </div>
      ) : (
        <QualityOverview rows={rows} totals={totals} supportPct={supportPct} agentSharePct={agentSharePct} />
      )}
    </div>
  );
}
