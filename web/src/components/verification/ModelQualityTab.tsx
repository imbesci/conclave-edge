import {
  AlertTriangle,
  BarChart3,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/utils";
import {
  verificationApi,
  type ModelQualityReport,
  type ModelQualityRow,
} from "@/lib/verification";
import { Badge, Button } from "../ui/primitives";
import "./verification.css";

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

export function ModelQualityTab() {
  const [days, setDays] = useState<number>(30);
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [report, setReport] = useState<ModelQualityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ status?: number; message: string } | null>(null);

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

  useEffect(() => {
    void load(days);
  }, [days, load]);

  const roles = useMemo(() => {
    const set = new Set<string>();
    for (const r of report?.rows ?? []) set.add(r.role);
    return [...set].sort();
  }, [report]);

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
    <div className="verif-mq-root" data-testid="conclave-model-quality-tab">
      <div className="verif-mq-toolbar">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div className="tab-strip compact" role="tablist" aria-label="Reporting window">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                role="tab"
                aria-selected={days === opt.days}
                className={cn(days === opt.days && "on")}
                onClick={() => setDays(opt.days)}
              >
                {opt.label}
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

        <Button
          size="sm"
          variant="outline"
          disabled={loading}
          onClick={() => void load(days)}
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : undefined} />
          Refresh
        </Button>
      </div>

      <div className="safe-note" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
        <ShieldCheck size={14} style={{ color: "var(--ok)", flexShrink: 0 }} />
        <span>
          Aggregates only — never shows content from rooms you cannot access. Groups with fewer than{" "}
          <strong>{report?.min_answers ?? 5} answers</strong> or{" "}
          <strong>{report?.min_people ?? 3} people</strong> are omitted to preserve anonymity.
        </span>
      </div>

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
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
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
            Groups appear here once a model and role have at least{" "}
            {report?.min_answers ?? 5} answers asked by at least {report?.min_people ?? 3} people in
            the selected window.
          </span>
        </div>
      ) : (
        <>
          <div className="verif-mq-kpis">
            <div className="verif-mq-kpi">
              <span className="lbl">Answers checked</span>
              <span className="verif-mq-kpi-val">{totals.checked.toLocaleString()}</span>
              <span className="lbl">{totals.claims.toLocaleString()} claims inspected</span>
            </div>
            <div className="verif-mq-kpi">
              <span className="lbl">Claims supported</span>
              <span className="verif-mq-kpi-val">
                {supportPct != null ? `${supportPct}%` : "—"}
              </span>
              <span className="lbl">
                {totals.supported.toLocaleString()} of {totals.claims.toLocaleString()} claims
              </span>
            </div>
            <div className="verif-mq-kpi">
              <span className="lbl">Needed agent lookup</span>
              <span className="verif-mq-kpi-val">
                {agentSharePct != null ? `${agentSharePct}%` : "—"}
              </span>
              <span className="lbl">
                {totals.byAgent.toLocaleString()} confirmed by checker agent
              </span>
            </div>
            <div className="verif-mq-kpi">
              <span className="lbl">Desk approvals / Reports</span>
              <span className="verif-mq-kpi-val">
                {totals.deskApproved.toLocaleString()} / {totals.badCitations.toLocaleString()}
              </span>
              <span className="lbl">Signed off vs. bad citations reported</span>
            </div>
          </div>

          {/* Desktop comparison table */}
          <div className="verif-mq-table-wrap">
            <table className="verif-mq-table">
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
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <strong style={{ overflowWrap: "anywhere" }}>
                            {displayModelName(r.model)}
                          </strong>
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
                          <div className="verif-mq-bar-row">
                            <div className="verif-mq-bar" aria-hidden="true">
                              <div
                                className={cn(
                                  "verif-mq-bar-fill",
                                  sup < 70 ? "is-low" : sup < 90 ? "is-mid" : undefined,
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
                        <span
                          style={
                            r.bad_citations > 0 ? { color: "var(--alert-ink)", fontWeight: 600 } : undefined
                          }
                        >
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

          {/* Mobile card layout (<= 720px) */}
          <div className="verif-mq-cards">
            {rows.map((r) => {
              const sup = pct(r.claims_supported, r.claims);
              const ag = pct(r.claims_by_agent, r.claims_supported);
              return (
                <div key={`${r.model}::${r.role}:m`} className="policy-card">
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <strong style={{ overflowWrap: "anywhere" }}>{displayModelName(r.model)}</strong>
                    <Badge variant="outline">@{r.role}</Badge>
                    {r.small_sample && <Badge variant="warning">Small sample</Badge>}
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "6px 12px",
                      fontSize: 12.5,
                    }}
                  >
                    <div>
                      <span className="lbl">Checked: </span>
                      <strong>
                        {r.checked}/{r.answers}
                      </strong>
                    </div>
                    <div>
                      <span className="lbl">Supported: </span>
                      <strong>
                        {sup != null ? `${sup}% (${r.claims_supported}/${r.claims})` : "—"}
                      </strong>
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
      )}
    </div>
  );
}
