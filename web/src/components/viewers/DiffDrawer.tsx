import { GitCompare } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { api, type DiffResult, type SourceCitation } from "@/lib/api";
import { cn, dateTime, sourceLabel } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

export type DiffRequest =
  | { kind: "files"; spaceId: string; leftId: string; rightId: string }
  | { kind: "artifacts"; spaceId: string; leftId: string; rightId: string }
  | { kind: "playbook_runs"; playbookId: string; leftRunId: string; rightRunId: string }
  | { kind: "inline"; result: DiffResult };

export type DiffFileJump = {
  artifactId: string;
  page?: number | null;
};

const RISK_METRIC_RE = /\b(leverage|debt|spread|default|loss|risk|exposure|drawdown|ratio)\b|\(x\)/i;

function deltaColor(metric: string, delta: number): string {
  if (RISK_METRIC_RE.test(metric)) {
    return delta > 0 ? "var(--warn-ink)" : "var(--ok-ink)";
  }
  return delta > 0 ? "var(--ok-ink)" : "var(--alert-ink)";
}

function fmtNum(v: number): string {
  if (Math.abs(v) >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (Math.abs(v) >= 1_000) return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

type DiffDrawerProps = {
  request: DiffRequest;
  onClose: () => void;
  onOpenFile?: (jump: DiffFileJump) => void;
  onInspectCitation?: (target: {
    source: SourceCitation;
    messageId?: string | null;
    taskId?: string | null;
  }) => void;
};

export function DiffDrawer({
  request,
  onClose,
  onOpenFile,
  onInspectCitation,
}: DiffDrawerProps) {
  const [layout, setLayout] = useState<"split" | "unified">(() =>
    typeof window !== "undefined" && window.innerWidth <= 740 ? "unified" : "split",
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [diff, setDiff] = useState<DiffResult | undefined>(undefined);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    modalRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      prev?.focus?.();
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    if (request.kind === "inline") {
      setLoading(false);
      setError(undefined);
      setDiff(request.result);
      return;
    }
    setLoading(true);
    setError(undefined);
    setDiff(undefined);
    const p =
      request.kind === "files"
        ? api.diffFiles(request.spaceId, request.leftId, request.rightId)
        : request.kind === "artifacts"
          ? api.diffArtifacts(request.spaceId, request.leftId, request.rightId)
          : api.diffPlaybookRuns(request.playbookId, request.leftRunId, request.rightRunId);
    void p
      .then((res) => {
        if (!cancelled) setDiff(res);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message || "Could not load diff.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  const leftArtifactId =
    typeof diff?.left["artifact_id"] === "string" && diff.left["artifact_id"].trim()
      ? diff.left["artifact_id"]
      : null;
  const rightArtifactId =
    typeof diff?.right["artifact_id"] === "string" && diff.right["artifact_id"].trim()
      ? diff.right["artifact_id"]
      : null;

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Side-by-side diff viewer"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        className="diff-modal"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="diff-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <GitCompare size={18} color="var(--brand-accent)" />
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
                {diff
                  ? diff.kind === "files"
                    ? "Document version comparison"
                    : diff.playbook_name || "Playbook run comparison"
                  : "Comparison"}
              </h2>
              {diff && (
                <div className="lbl" style={{ marginTop: 2 }}>
                  {diff.kind === "files"
                    ? `${diff.left["name"]} → ${diff.right["name"]}`
                    : `${dateTime(diff.left["completed_at"])} → ${dateTime(diff.right["completed_at"])}`}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
            <Button
              variant={layout === "split" ? "default" : "outline"}
              size="sm"
              onClick={() => setLayout("split")}
            >
              Side-by-side
            </Button>
            <Button
              variant={layout === "unified" ? "default" : "outline"}
              size="sm"
              onClick={() => setLayout("unified")}
            >
              Unified
            </Button>
            <Button variant="ghost" size="sm" aria-label="Close diff" onClick={onClose}>
              ×
            </Button>
          </div>
        </header>

        <div className="diff-body">
          {loading ? (
            <div className="lbl" style={{ padding: "20px 0" }}>
              Computing diff &amp; numeric deltas…
            </div>
          ) : error ? (
            <div className="alert-box" role="alert">
              {error}
            </div>
          ) : diff ? (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                {diff.no_text ? (
                  <Badge variant="warning">No extractable text</Badge>
                ) : diff.identical && !diff.truncated ? (
                  <Badge variant="success">Identical text</Badge>
                ) : (
                  <>
                    <Badge variant="success">+{diff.stats.added} added</Badge>
                    <Badge variant="destructive">−{diff.stats.removed} removed</Badge>
                    <Badge variant="accent">~{diff.stats.changed} modified</Badge>
                    {diff.truncated && <Badge variant="warning">Partial preview</Badge>}
                  </>
                )}
                {diff.kind === "files" && onOpenFile && (leftArtifactId || rightArtifactId) && (
                  <>
                    {leftArtifactId && (
                      <button
                        className="link-btn"
                        type="button"
                        onClick={() => onOpenFile({ artifactId: leftArtifactId })}
                      >
                        Open {diff.left["name"]}
                      </button>
                    )}
                    {leftArtifactId && rightArtifactId && <span className="lbl">·</span>}
                    {rightArtifactId && (
                      <button
                        className="link-btn"
                        type="button"
                        onClick={() => onOpenFile({ artifactId: rightArtifactId })}
                      >
                        Open {diff.right["name"]}
                      </button>
                    )}
                  </>
                )}
              </div>

              {diff.no_text ? (
                <div
                  className="alert-box"
                  role="note"
                  style={{
                    background: "var(--warn-bg)",
                    borderColor: "var(--warn-line)",
                    color: "var(--warn-ink)",
                  }}
                >
                  One or both documents have no extracted text (for example, image-only scanned PDFs).
                  They cannot be confirmed identical by text comparison.
                </div>
              ) : diff.truncated ? (
                <div
                  className="alert-box"
                  role="note"
                  style={{
                    background: "var(--warn-bg)",
                    borderColor: "var(--warn-line)",
                    color: "var(--warn-ink)",
                  }}
                >
                  Large document diff truncated to the first preview window
                  {diff.hunks_truncated ? ` (showing first 120 of ${diff.stats.total_hunks} hunks)` : ""}.
                  Full-text hashes were compared{diff.identical ? " and match" : " and differ"}.
                </div>
              ) : null}

              {(diff.metric_diff?.numeric_deltas?.length ?? 0) > 0 && (
                <section className="card" style={{ padding: "12px 14px" }}>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      textTransform: "uppercase",
                      letterSpacing: "0.05em",
                      color: "var(--muted-text)",
                      marginBottom: 8,
                    }}
                  >
                    Numeric metric deltas
                  </div>
                  <div className="md-table-wrap" style={{ margin: 0 }}>
                    <table className="md-table">
                      <thead>
                        <tr>
                          <th>Metric</th>
                          <th className="num">Before</th>
                          <th className="num">After</th>
                          <th className="num">Δ</th>
                          <th className="num">% Change</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diff.metric_diff.numeric_deltas!.map((nd) => (
                          <tr key={nd.metric}>
                            <td style={{ fontWeight: 500, textTransform: "capitalize" }}>
                              {nd.metric}
                            </td>
                            <td className="num">{fmtNum(nd.before)}</td>
                            <td className="num">{fmtNum(nd.after)}</td>
                            <td className="num" style={{ color: deltaColor(nd.metric, nd.delta) }}>
                              {nd.delta > 0 ? "+" : ""}
                              {fmtNum(nd.delta)}
                            </td>
                            <td className="num" style={{ color: deltaColor(nd.metric, nd.delta) }}>
                              {nd.pct_change === null || nd.pct_change === undefined
                                ? "new"
                                : `${nd.delta > 0 ? "+" : "−"}${Math.abs(nd.pct_change).toFixed(1)}%`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {((diff.metric_diff?.added_items?.length ?? 0) > 0 ||
                (diff.metric_diff?.removed_items?.length ?? 0) > 0) && (
                <section
                  className="card"
                  style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      textTransform: "uppercase",
                      letterSpacing: "0.05em",
                      color: "var(--muted-text)",
                    }}
                  >
                    Key finding changes
                  </div>
                  {(diff.metric_diff.added_items?.length ?? 0) > 0 && (
                    <div className="chips">
                      {diff.metric_diff.added_items!.slice(0, 8).map((item) => (
                        <Badge key={item} variant="success">
                          + {item}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {(diff.metric_diff.removed_items?.length ?? 0) > 0 && (
                    <div className="chips">
                      {diff.metric_diff.removed_items!.slice(0, 8).map((item) => (
                        <Badge key={item} variant="destructive">
                          − {item}
                        </Badge>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {diff.kind === "playbook_runs" &&
                ((diff.left["sources"]?.length ?? 0) > 0 || (diff.right["sources"]?.length ?? 0) > 0) &&
                onInspectCitation && (
                  <section
                    className="card"
                    style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}
                  >
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        color: "var(--muted-text)",
                      }}
                    >
                      Click-to-Verify cited sources
                    </div>
                    <div className="chips">
                      {(diff.right["sources"] ?? []).map((src: SourceCitation) => (
                        <button
                          key={`r:${src.server}:${src.object_ref}`}
                          className="chip"
                          title={sourceLabel(src)}
                          type="button"
                          onClick={() =>
                            onInspectCitation({
                              source: src,
                              messageId: diff.right["message_id"],
                              taskId: diff.right["task_id"],
                            })
                          }
                        >
                          <span>{sourceLabel(src)}</span>
                        </button>
                      ))}
                      {(diff.left["sources"] ?? []).map((src: SourceCitation) => (
                        <button
                          key={`l:${src.server}:${src.object_ref}`}
                          className="chip"
                          title={`Prior: ${sourceLabel(src)}`}
                          type="button"
                          style={{ opacity: 0.78 }}
                          onClick={() =>
                            onInspectCitation({
                              source: src,
                              messageId: diff.left["message_id"],
                              taskId: diff.left["task_id"],
                            })
                          }
                        >
                          <span>Prior: {sourceLabel(src)}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

              {diff.hunks.length > 0 ? (
                diff.hunks.map((hk, hIdx) => (
                  <section key={hIdx} className="diff-hunk">
                    <div className="diff-hunk-bar">
                      <span className="mono" style={{ fontSize: 11.5 }}>
                        @@ L{hk.left_start} → R{hk.right_start} @@
                      </span>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        {diff.kind === "files" && leftArtifactId && hk.left_page && onOpenFile && (
                          <button
                            className="link-btn"
                            type="button"
                            style={{ fontSize: 11.5 }}
                            onClick={() =>
                              onOpenFile({ artifactId: leftArtifactId, page: hk.left_page })
                            }
                          >
                            Left p.{hk.left_page}
                          </button>
                        )}
                        {diff.kind === "files" && rightArtifactId && hk.right_page && onOpenFile && (
                          <button
                            className="link-btn"
                            type="button"
                            style={{ fontSize: 11.5 }}
                            onClick={() =>
                              onOpenFile({
                                artifactId: rightArtifactId,
                                page: hk.right_page,
                              })
                            }
                          >
                            Right p.{hk.right_page}
                          </button>
                        )}
                      </div>
                    </div>
                    {layout === "split" ? (
                      <div className="diff-split">
                        {hk.rows.map((r, rIdx) => (
                          <div key={rIdx} style={{ display: "contents" }}>
                            <div
                              className={cn(
                                "diff-cell",
                                (r.kind === "delete" || r.kind === "replace") && "diff-del",
                              )}
                            >
                              <span className="diff-ln">{r.left_line ?? ""}</span>
                              <span className="diff-txt">{r.left_text}</span>
                            </div>
                            <div
                              className={cn(
                                "diff-cell",
                                (r.kind === "insert" || r.kind === "replace") && "diff-add",
                              )}
                            >
                              <span className="diff-ln">{r.right_line ?? ""}</span>
                              <span className="diff-txt">{r.right_text}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="diff-unified">
                        {hk.rows.map((r, rIdx) =>
                          r.kind === "equal" ? (
                            <div key={rIdx} className="diff-cell">
                              <span className="diff-ln">{r.left_line}</span>
                              <span className="diff-ln">{r.right_line}</span>
                              <span className="diff-txt"> {r.left_text}</span>
                            </div>
                          ) : (
                            <div key={rIdx} style={{ display: "contents" }}>
                              {r.left_line !== null && (
                                <div className="diff-cell diff-del">
                                  <span className="diff-ln">{r.left_line}</span>
                                  <span className="diff-ln" />
                                  <span className="diff-txt">− {r.left_text}</span>
                                </div>
                              )}
                              {r.right_line !== null && (
                                <div className="diff-cell diff-add">
                                  <span className="diff-ln" />
                                  <span className="diff-ln">{r.right_line}</span>
                                  <span className="diff-txt">+ {r.right_text}</span>
                                </div>
                              )}
                            </div>
                          ),
                        )}
                      </div>
                    )}
                  </section>
                ))
              ) : !diff.identical && !diff.no_text ? (
                <div className="empty">
                  {diff.truncated
                    ? "Differences occur beyond the displayed preview window."
                    : "No line-level text differences detected."}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
