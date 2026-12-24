import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sheet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { cn, dateTime } from "@/lib/utils";
import {
  verificationApi,
  type WorkbookCheck,
  type WorkbookFinding,
} from "@/lib/verification";
import { Badge, Button } from "../ui/primitives";
import "./verification.css";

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

export function WorkbookCheckPanel({
  artifactId,
  onJumpToCell,
}: {
  artifactId: string;
  onJumpToCell?: (sheet: string, cell: string) => void;
}) {
  const [data, setData] = useState<WorkbookCheck | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sevFilter, setSevFilter] = useState<SeverityFilter>("all");
  const seqRef = useRef(0);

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
    () =>
      sevFilter === "all"
        ? findings
        : findings.filter((f) => f.severity === sevFilter),
    [findings, sevFilter],
  );

  if (loading || running) {
    return (
      <div className="verif-wb-panel" data-testid="conclave-workbook-check">
        <div className="office-loading">
          <Loader2 size={15} className="animate-spin" />
          <span>
            {running
              ? "Inspecting Excel formulas, references, and cached values…"
              : "Loading formula check…"}
          </span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="verif-wb-panel" data-testid="conclave-workbook-check">
        <div className="alert-box" role="alert">
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
            <AlertCircle size={14} />
            <strong>Could not check this workbook</strong>
          </div>
          <div style={{ fontSize: 12.5 }}>{error}</div>
          <div style={{ marginTop: 10 }}>
            <Button size="sm" variant="outline" onClick={() => void runCheck()}>
              <RotateCcw size={12} /> Try again
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="verif-wb-panel" data-testid="conclave-workbook-check">
      <div className="verif-wb-summary">
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Sheet size={14} />
            <strong style={{ fontSize: 13 }}>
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
        <div className="safe-note" style={{ margin: 0 }}>
          Large workbook: inspection stopped at safety limits, so only the first set of sheets and findings is shown.
        </div>
      )}

      {findings.length === 0 ? (
        <div className="empty-card">
          <CheckCircle2 size={22} style={{ color: "var(--ok)" }} />
          <strong>Workbook formulas look consistent</strong>
          <span className="lbl">
            No error values, typed-over cells, broken formula patterns, incomplete totals, circular references, external links, hidden total inputs, or stale cached values were found.
          </span>
        </div>
      ) : (
        <>
          <div className="verif-wb-filters" role="tablist" aria-label="Filter formula findings by severity">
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

          <div className="verif-claim-list">
            {visible.map((f, idx) => {
              const loc = f.cell ? (f.sheet ? `${f.sheet}!${f.cell}` : f.cell) : f.sheet || "Workbook";
              return (
                <div
                  key={`${f.kind}:${f.sheet}:${f.cell}:${idx}`}
                  className={cn("verif-wb-finding", `sev-${f.severity}`)}
                >
                  <div className="verif-claim-top">
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <Badge
                        variant={
                          f.severity === "high"
                            ? "destructive"
                            : f.severity === "medium"
                              ? "warning"
                              : "secondary"
                        }
                      >
                        {f.severity === "high" ? (
                          <AlertCircle size={10} />
                        ) : (
                          <AlertTriangle size={10} />
                        )}
                        {f.severity}
                      </Badge>
                      {onJumpToCell && (f.cell || f.sheet) ? (
                        <button
                          type="button"
                          className="verif-cell-tag is-clickable"
                          title={f.cell ? `Jump to ${loc} in Preview` : `Open sheet ${loc} in Preview`}
                          onClick={() => onJumpToCell(f.sheet || "", f.cell || "")}
                        >
                          {loc}
                        </button>
                      ) : (
                        <span className="verif-cell-tag">{loc}</span>
                      )}
                      <span className="lbl" style={{ fontWeight: 600 }}>
                        {KIND_LABELS[f.kind] ?? f.kind.replace(/_/g, " ")}
                      </span>
                    </div>
                  </div>
                  <div className="verif-claim-text">{f.message}</div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
