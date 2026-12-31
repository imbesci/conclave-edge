import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { Artifact } from "@/lib/api";
import type { ArtifactReview } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { GitCompare, Loader2, Sparkles, Square } from "lucide-react";
import { useApplyComments } from "./hooks/useApplyComments";

export const DEL_CLS = "rounded-[3px] bg-[rgba(225,29,72,0.1)] px-[3px] text-[var(--alert-ink)] line-through";
export const INS_CLS = "rounded-[3px] bg-[rgba(5,150,105,0.12)] px-[3px] font-medium text-[var(--ok)]";
export function reviewHeadline(r: ArtifactReview): string {
  switch (r.status) {
    case "running":
      return "Working out edits for comments…";
    case "ready":
    case "applying":
      return "Writing changes into the document…";
    case "done":
      return `Applied comments as v${r.new_version ?? ""}`;
    case "stale":
      return "A newer version was saved first";
    case "unchanged":
      return "No edits could be applied";
    case "cancelled":
      return "Stopped before finishing";
    default:
      return "Could not apply comments";
  }
}
type LatestReviewCardProps = {
  me: string;
  artifact: Artifact;
  onOpenVersion: (artifactId: string) => void;
  onCompareVersions: ((pair: { leftId: string; rightId: string }) => void) | undefined;
  closed: boolean | undefined;
  latestReview: ArtifactReview;
  applyCommentsState: ReturnType<typeof useApplyComments>;
  latestRunning: boolean;
};
type LatestReviewHeaderProps = {
  me: string;
  artifact: Artifact;
  onOpenVersion: (artifactId: string) => void;
  onCompareVersions: ((pair: { leftId: string; rightId: string }) => void) | undefined;
  closed: boolean | undefined;
  latestReview: ArtifactReview;
  latestRunning: boolean;
  cancellingId: string | null;
  cancelReview: (reviewId: string) => Promise<void>;
  reapplyReview: (reviewId: string) => Promise<void>;
};

function LatestReviewHeader({
  me,
  artifact,
  onOpenVersion,
  onCompareVersions,
  closed,
  latestReview,
  latestRunning,
  cancellingId,
  cancelReview,
  reapplyReview,
}: LatestReviewHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        {latestRunning ? (
          <Loader2 size={13} className="animate-spin text-blue-500" />
        ) : (
          <Sparkles size={13} className="text-[var(--brand-accent)]" />
        )}
        <strong className="text-[12.5px]">{reviewHeadline(latestReview)}</strong>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {latestRunning && latestReview.requested_by === me && (
          <Button
            size="sm"
            variant="outline"
            disabled={cancellingId === latestReview.review_id}
            onClick={() => void cancelReview(latestReview.review_id)}
          >
            <Square size={11} />
            {cancellingId === latestReview.review_id ? "Stopping…" : "Stop"}
          </Button>
        )}
        {latestReview.status === "stale" && !closed && (
          <Button size="sm" variant="accent" onClick={() => void reapplyReview(latestReview.review_id)}>
            Apply to latest version
          </Button>
        )}
        {latestReview.status === "done" && latestReview.new_artifact_id && (
          <>
            {latestReview.new_artifact_id !== artifact.artifact_id && (
              <Button size="sm" variant="accent" onClick={() => onOpenVersion(latestReview.new_artifact_id!)}>
                Open v{latestReview.new_version ?? ""}
              </Button>
            )}
            {onCompareVersions && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  onCompareVersions({
                    leftId: latestReview.artifact_id,
                    rightId: latestReview.new_artifact_id!,
                  })
                }
              >
                <GitCompare size={12} />
                Compare
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function LatestReviewCard({
  me,
  artifact,
  onOpenVersion,
  onCompareVersions,
  closed,
  latestReview,
  applyCommentsState,
  latestRunning,
}: LatestReviewCardProps) {
  const { cancellingId, cancelReview, reapplyReview } = applyCommentsState;

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-[10px] border px-3 py-2.5",
        latestReview.status === "stale" || latestReview.status === "failed"
          ? "border-[var(--warn-line)] bg-[var(--warn-bg)]"
          : "border-[var(--line)] bg-[var(--card)]",
      )}
      data-testid="review-status-card"
    >
      <LatestReviewHeader
        me={me}
        artifact={artifact}
        onOpenVersion={onOpenVersion}
        onCompareVersions={onCompareVersions}
        closed={closed}
        latestReview={latestReview}
        latestRunning={latestRunning}
        cancellingId={cancellingId}
        cancelReview={cancelReview}
        reapplyReview={reapplyReview}
      />

      {latestReview.error && (
        <div className="text-[12.5px] text-[var(--alert-ink)]">{latestReview.error}</div>
      )}

      {latestReview.changes.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {latestReview.changes.map((ch, idx) => (
            <div
              key={`${ch.comment_id}-${idx}`}
              className="flex flex-col gap-[3px] rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-[12px]"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="font-semibold">{ch.place || "Document"}</span>
                <Badge variant={ch.status === "applied" ? "success" : "warning"}>
                  {ch.status === "applied" ? "Applied" : "Refused"}
                </Badge>
              </div>
              {ch.status === "applied" ? (
                <div className="[overflow-wrap:anywhere]">
                  {ch.before && <span className={DEL_CLS}>{ch.before}</span>}{" "}
                  {ch.after && <span className={INS_CLS}>{ch.after}</span>}
                </div>
              ) : (
                <div className="lbl">{ch.reason}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {latestReview.not_done.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {latestReview.not_done.map((nd) => (
            <div
              key={nd.comment_id}
              className="flex flex-col gap-[3px] rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-[12px]"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="lbl">Left open</span>
                <Badge variant="outline">Not edited</Badge>
              </div>
              <div className="text-[12px]">{nd.reason}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
