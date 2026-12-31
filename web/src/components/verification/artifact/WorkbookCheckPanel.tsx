import { AlertCircle, AlertTriangle, CheckCircle2, RotateCcw, Sheet } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { verificationApi } from "@/lib/verification/verification-api";
import { type WorkbookCheck, type WorkbookFinding } from "@/lib/verification/verification-types";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";

const KIND_LABELS: Record<string, string> = {
  error_value: "Error value",
  typed_over: "Typed-over number",
  pattern_break: "Formula pattern break",
  incomplete_total: "Incomplete total",
  empty_or_text_ref: "Empty or text reference",
  circular_reference: "Circular reference",
  external_link: "External workbook link",
  hidden_in_total: "Hidden data in total",
  stale_cached_value: "Stale cached value",
};

type SeverityFilter = "all" | "high" | "medium" | "low";

type WorkbookCheckReportProps = {
  onJumpToCell: ((sheet: string, cell: string) => void) | undefined;
  data: WorkbookCheck | null;
  runCheck: () => Promise<void>;
  sevFilter: SeverityFilter;
  setSevFilter: Dispatch<SetStateAction<SeverityFilter>>;
  findings: WorkbookFinding[];
  counts: { high: number; medium: number; low: number };
  visible: WorkbookFinding[];
};

type FormulaFindingsProps = {
  onJumpToCell: ((sheet: string, cell: string) => void) | undefined;
  sevFilter: SeverityFilter;
  setSevFilter: Dispatch<SetStateAction<SeverityFilter>>;
  findings: WorkbookFinding[];
  counts: { high: number; medium: number; low: number };
  visible: WorkbookFinding[];
};

function FormulaFindings({
  onJumpToCell,
  sevFilter,
  setSevFilter,
  findings,
  counts,
  visible,
}: FormulaFindingsProps) {
  return (
    <>
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="tablist"
        aria-label="Filter formula findings by severity"
      >
        {(
          [
            ["all", `All (${findings.length})`],
            ["high", `High (${counts.high})`],
            ["medium", `Medium (${counts.medium})`],
            ["low", `Low (${counts.low})`],
          ] as [SeverityFilter, string][]
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            role="tab"
            aria-selected={sevFilter === val}
            className={cn("role-pill", sevFilter === val && "is-on")}
            onClick={() => setSevFilter(val)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        {visible.map((f, idx) => {
          const loc = f.cell ? (f.sheet ? `${f.sheet}!${f.cell}` : f.cell) : f.sheet || "Workbook";
          return (
            <div
              key={`${f.kind}:${f.sheet}:${f.cell}:${idx}`}
              className="flex flex-col gap-[5px] rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant={
                      f.severity === "high"
                        ? "destructive"
                        : f.severity === "medium"
                          ? "warning"
                          : "secondary"
                    }
                  >
                    {f.severity === "high" ? <AlertCircle size={10} /> : <AlertTriangle size={10} />}
                    {f.severity}
                  </Badge>
                  {onJumpToCell && (f.cell || f.sheet) ? (
                    <button
                      type="button"
                      className="verif-cell-tag cursor-pointer rounded-[5px] border border-[var(--accent-line)] bg-[var(--accent-bg)] px-1.5 py-px font-mono text-[11.5px] font-semibold text-[var(--accent-ink)] transition-colors duration-150 hover:border-[var(--brand-accent)] focus-visible:border-[var(--brand-accent)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
                      title={f.cell ? `Jump to ${loc} in Preview` : `Open sheet ${loc} in Preview`}
                      onClick={() => onJumpToCell(f.sheet || "", f.cell || "")}
                    >
                      {loc}
                    </button>
                  ) : (
                    <span className="rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-1.5 py-px font-mono text-[11.5px] font-semibold text-[var(--text)]">
                      {loc}
                    </span>
                  )}
                  <span className="lbl font-semibold">
                    {KIND_LABELS[f.kind] ?? f.kind.replace(/_/g, " ")}
                  </span>
                </div>
              </div>
              <div className="text-[12.5px] leading-[1.5] text-[var(--text)] [overflow-wrap:anywhere]">
                {f.message}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function WorkbookCheckReport({
  onJumpToCell,
  data,
  runCheck,
  sevFilter,
  setSevFilter,
  findings,
  counts,
  visible,
}: WorkbookCheckReportProps) {
  return (
    <div className="flex flex-col gap-3 p-3.5" data-testid="conclave-workbook-check">
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[9px] border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Sheet size={14} />
            <strong className="text-[13px]">
              {findings.length === 0
                ? "No formula issues found"
                : `${findings.length} formula issue${findings.length === 1 ? "" : "s"} found`}
            </strong>
            {counts.high > 0 && <Badge variant="destructive">{counts.high} high</Badge>}
            {counts.medium > 0 && <Badge variant="warning">{counts.medium} medium</Badge>}
            {counts.low > 0 && <Badge variant="secondary">{counts.low} low</Badge>}
          </div>
          <div className="lbl">
            {data?.sheets ?? 0} sheet{(data?.sheets ?? 0) === 1 ? "" : "s"} ·{" "}
            {(data?.formulas ?? 0).toLocaleString()} formula{(data?.formulas ?? 0) === 1 ? "" : "s"} inspected
            {data?.finished_at ? ` · Checked ${dateTime(data.finished_at)}` : ""}
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => void runCheck()}>
          <RotateCcw size={12} /> Re-check
        </Button>
      </div>

      {data?.truncated && (
        <div className="safe-note m-0">
          Large workbook: inspection stopped at safety limits, so only the first set of sheets and findings is
          shown.
        </div>
      )}

      {findings.length === 0 ? (
        <div className="empty-card">
          <CheckCircle2 size={22} className="text-[var(--ok)]" />
          <strong>Workbook formulas look consistent</strong>
          <span className="lbl">
            No error values, typed-over cells, broken formula patterns, incomplete totals, circular
            references, external links, hidden total inputs, or stale cached values were found.
          </span>
        </div>
      ) : (
        <FormulaFindings
          onJumpToCell={onJumpToCell}
          sevFilter={sevFilter}
          setSevFilter={setSevFilter}
          findings={findings}
          counts={counts}
          visible={visible}
        />
      )}
    </div>
  );
}

function useWorkbookCheck(artifactId: string): {
  data: WorkbookCheck | null;
  loading: boolean;
  running: boolean;
  error: string | null;
  runCheck: () => Promise<void>;
  sevFilter: SeverityFilter;
  setSevFilter: Dispatch<SetStateAction<SeverityFilter>>;
  findings: WorkbookFinding[];
  counts: { high: number; medium: number; low: number };
  visible: WorkbookFinding[];
} {
  const seqRef = useRef(0);
  const [data, setData] = useState<WorkbookCheck | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runCheck = useCallback(async () => {
    const seq = ++seqRef.current;
    setRunning(true);
    setError(null);
    try {
      const res = await verificationApi.runWorkbookCheck(artifactId);
      if (seq !== seqRef.current) return;
      setData(res);
    } catch (err) {
      if (seq !== seqRef.current) return;
      const msg = (err as Error).message || "Could not check workbook formulas";
      setError(msg);
      toast.error(msg);
    } finally {
      if (seq === seqRef.current) {
        setRunning(false);
        setLoading(false);
      }
    }
  }, [artifactId]);
  const [sevFilter, setSevFilter] = useState<SeverityFilter>("all");
  useEffect(() => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    setData(null);
    setSevFilter("all");
    void verificationApi
      .getWorkbookCheck(artifactId)
      .then((res) => {
        if (seq !== seqRef.current) return;
        if (res.status === "none") {
          void runCheck();
        } else {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (seq !== seqRef.current) return;
        setError((err as Error).message || "Could not load workbook check");
        setLoading(false);
      });
  }, [artifactId, runCheck]);
  const findings: WorkbookFinding[] = data?.findings ?? [];
  const counts = useMemo(() => {
    const out = { high: 0, medium: 0, low: 0 };
    for (const f of findings) out[f.severity]++;
    return out;
  }, [findings]);
  const visible = useMemo(
    () => (sevFilter === "all" ? findings : findings.filter((f) => f.severity === sevFilter)),
    [findings, sevFilter],
  );
  return { data, loading, running, error, runCheck, sevFilter, setSevFilter, findings, counts, visible };
}

export function WorkbookCheckPanel({
  artifactId,
  onJumpToCell,
}: {
  artifactId: string;
  onJumpToCell?: (sheet: string, cell: string) => void;
}) {
  const { data, loading, running, error, runCheck, sevFilter, setSevFilter, findings, counts, visible } =
    useWorkbookCheck(artifactId);
  if (loading || running) {
    return (
      <div className="flex flex-col gap-3 p-3.5" data-testid="conclave-workbook-check">
        <ThinkingState
          status="thinking"
          title={running ? "Checking workbook" : "Loading check"}
          showTimer={false}
          variant="panel"
          collapsible={false}
          steps={[
            {
              id: "wb-check",
              kind: running ? "search" : "default",
              label: running
                ? "Inspecting Excel formulas, references, and cached values…"
                : "Loading formula check…",
              status: "active",
            },
          ]}
        />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-col gap-3 p-3.5" data-testid="conclave-workbook-check">
        <div className="alert-box" role="alert">
          <div className="mb-1.5 flex items-center gap-1.5">
            <AlertCircle size={14} />
            <strong>Could not check this workbook</strong>
          </div>
          <div className="text-[12.5px]">{error}</div>
          <div className="mt-2.5">
            <Button size="sm" variant="outline" onClick={() => void runCheck()}>
              <RotateCcw size={12} /> Try again
            </Button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <WorkbookCheckReport
      onJumpToCell={onJumpToCell}
      data={data}
      runCheck={runCheck}
      sevFilter={sevFilter}
      setSevFilter={setSevFilter}
      findings={findings}
      counts={counts}
      visible={visible}
    />
  );
}
