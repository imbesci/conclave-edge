import { useState } from "react";

import { type DiffResult, type SourceCitation } from "@/lib/api";
import { Badge } from "@/components/ui/Badge";
import type { DiffRequest, DiffFileJump } from "./diff-types";
import { DiffFigures } from "./DiffFigures";
import { useDiffDetails } from "./useDiffDetails";
import { DiffHead } from "./DiffHead";
import { DiffTables } from "./DiffTables";
import { DiffHunks } from "./DiffHunks";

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

type DiffSummaryProps = {
  onOpenFile: ((jump: DiffFileJump) => void) | undefined;
  diff: DiffResult;
  leftArtifactId: string | null;
  rightArtifactId: string | null;
};

function DiffSummary({ onOpenFile, diff, leftArtifactId, rightArtifactId }: DiffSummaryProps) {
  return (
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
  );
}

export function DiffDrawer({ request, onClose, onOpenFile, onInspectCitation }: DiffDrawerProps) {
  const { modalRef, loading, error, diff, leftArtifactId, rightArtifactId } = useDiffDetails(
    request,
    onClose,
  );
  const [layout, setLayout] = useState<"split" | "unified">(() =>
    typeof window !== "undefined" && window.innerWidth <= 740 ? "unified" : "split",
  );
  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Side-by-side diff viewer"
      onClick={onClose}
    >
      <div ref={modalRef} className="diff-modal" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <DiffHead onClose={onClose} diff={diff} layout={layout} setLayout={setLayout} />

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
              <DiffSummary
                onOpenFile={onOpenFile}
                diff={diff}
                leftArtifactId={leftArtifactId}
                rightArtifactId={rightArtifactId}
              />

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
                  One or both documents have no extracted text (for example, image-only scanned PDFs). They
                  cannot be confirmed identical by text comparison.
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

              {(diff.metric_diff?.numeric_deltas?.length ?? 0) > 0 && <DiffFigures diff={diff} />}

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
                onInspectCitation && <DiffTables onInspectCitation={onInspectCitation} diff={diff} />}

              {diff.hunks.length > 0 ? (
                diff.hunks.map((hk, hIdx) => (
                  <DiffHunks
                    key={hIdx}
                    onOpenFile={onOpenFile}
                    diff={diff}
                    leftArtifactId={leftArtifactId}
                    rightArtifactId={rightArtifactId}
                    layout={layout}
                    hk={hk}
                  />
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
