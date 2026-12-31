import { BarChart3, Loader2, Lock, RefreshCw } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/utils";
import { verificationApi } from "@/lib/verification/verification-api";
import { type ModelQualityReport, type ModelQualityRow } from "@/lib/verification/verification-types";
import { Button } from "@/components/ui/Button";
import { QualityOverview } from "./QualityOverview";
import { pct } from "./model-quality-helpers";

const PERIOD_OPTIONS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 365, label: "Last 365 days" },
];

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

type ModelQualityOverviewProps = {
  error: { status?: number; message: string } | null;
  report: ModelQualityReport | null;
  loading: boolean;
  load: (period: number) => Promise<void>;
  days: number;
  setDays: Dispatch<SetStateAction<number>>;
  roles: string[];
  roleFilter: string;
  setRoleFilter: Dispatch<SetStateAction<string>>;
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

function ModelQualityOverview({
  error,
  report,
  loading,
  load,
  days,
  setDays,
  roles,
  roleFilter,
  setRoleFilter,
  rows,
  totals,
  supportPct,
  agentSharePct,
}: ModelQualityOverviewProps) {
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
    <ModelQualityOverview
      error={error}
      report={report}
      loading={loading}
      load={load}
      days={days}
      setDays={setDays}
      roles={roles}
      roleFilter={roleFilter}
      setRoleFilter={setRoleFilter}
      rows={rows}
      totals={totals}
      supportPct={supportPct}
      agentSharePct={agentSharePct}
    />
  );
}
