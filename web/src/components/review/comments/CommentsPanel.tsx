import { useMemo, useState } from "react";
import { toast } from "sonner";

import type {
  Artifact,
  ArtifactComment,
  ArtifactVersion,
  ChartSpec,
  Person,
  ThreadModelPref,
} from "@/lib/api";
import { useFeature } from "@/lib/account/feature-flags";
import { reviewApi } from "@/lib/review/review-api";
import { commentMatchesCurrentVersion, formatAnchorLabel } from "@/lib/review/anchors";
import { type ArtifactReview, type DocumentBlock, type ReviewAnchor } from "@/lib/review/review-types";
import { useSpace } from "@/lib/rooms/space-context";
import { MAX_APPLY } from "./comments-constants";
import { useApplyTarget } from "./hooks/useApplyTarget";
import { NewCommentForm } from "./NewCommentForm";
import { LatestReviewCard } from "./LatestReviewCard";
import { useCommentActions } from "./hooks/useCommentActions";
import { useApplyComments } from "./hooks/useApplyComments";
import { CommentFilters } from "./CommentFilters";
import { ApplyCommentsBox } from "./ApplyCommentsBox";
import { ReviewComment } from "./ReviewComment";

type CommentsPanelProps = {
  spaceId: string;
  me: string;
  artifact: Artifact;
  mode: string;
  versions: ArtifactVersion[];
  comments: ArtifactComment[];
  reviews: ArtifactReview[];
  people: Person[];
  textContent?: string;
  blocks?: DocumentBlock[];
  chartSpec?: ChartSpec;
  modelPref?: ThreadModelPref;
  pendingAnchor: ReviewAnchor | null;
  selectedCommentId: string | null;
  onClearPendingAnchor: () => void;
  onSelectComment: (comment: ArtifactComment) => void;
  onCommentsChanged: () => void;
  onReviewsChanged: () => void;
  onOpenVersion: (artifactId: string) => void;
  onCompareVersions?: (pair: { leftId: string; rightId: string }) => void;
};

function parseManualAnchor(mode: string, raw: string): ReviewAnchor {
  const s = raw.trim();
  if (!s) return {};
  if (mode === "xlsx") {
    const bang = s.lastIndexOf("!");
    return bang > 0
      ? { kind: "cell", sheet: s.slice(0, bang).replace(/^'|'$/g, ""), range: s.slice(bang + 1).trim() }
      : { ref: s };
  }
  if (mode === "pdf" || mode === "pptx") {
    const m = /(\d+)/.exec(s);
    if (m)
      return mode === "pdf" ? { kind: "page", page: Number(m[1]) } : { kind: "slide", slide: Number(m[1]) };
  }
  return { ref: s };
}

export function CommentsPanel({
  spaceId,
  me,
  artifact,
  mode,
  versions,
  comments,
  reviews,
  people,
  textContent,
  blocks,
  chartSpec,
  modelPref,
  pendingAnchor,
  selectedCommentId,
  onClearPendingAnchor,
  onSelectComment,
  onCommentsChanged,
  onReviewsChanged,
  onOpenVersion,
  onCompareVersions,
}: CommentsPanelProps) {
  const { closed } = useSpace();
  const otherPeople = useMemo(() => people.filter((p) => p.principal_id !== me), [people, me]);
  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );
  const resolvedComments = useMemo(() => comments.filter((c) => c.status === "resolved"), [comments]);
  const [filter, setFilter] = useState<"all" | "open" | "resolved">("all");
  const visibleComments =
    filter === "open" ? openComments : filter === "resolved" ? resolvedComments : comments;
  const versionById = useMemo(() => new Map(versions.map((v) => [v.artifact_id, v])), [versions]);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const applyTarget = useApplyTarget({
    spaceId,
    artifact,
    mode,
    reviews,
    selectedCommentId,
    openComments,
    setCheckedIds,
  });
  const { sourceDocs, selectedSourceId, latestReview, activeReview, canApply } = applyTarget;
  const [posting, setPosting] = useState(false);
  const [draftBody, setDraftBody] = useState("");
  const [manualAnchorRef, setManualAnchorRef] = useState("");
  const submitComment = async () => {
    const trimmed = draftBody.trim();
    if (!trimmed || posting) return;
    setPosting(true);
    try {
      const anchor = pendingAnchor ?? parseManualAnchor(mode, manualAnchorRef);
      await reviewApi.addComment(spaceId, artifact.artifact_id, { body: trimmed, anchor });
      setDraftBody("");
      setManualAnchorRef("");
      onClearPendingAnchor();
      onCommentsChanged();
      toast.success("Comment added");
    } catch (err) {
      toast.error((err as Error).message || "Could not add comment");
    } finally {
      setPosting(false);
    }
  };
  const [postingReply, setPostingReply] = useState(false);
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const commentActions = useCommentActions({
    spaceId,
    artifact,
    onCommentsChanged,
    setCheckedIds,
    setReplyTargetId,
    replyDraft,
    setReplyDraft,
    postingReply,
    setPostingReply,
  });

  const toggleAllOpen = () =>
    setCheckedIds(
      checkedIds.size === openComments.length ? new Set() : new Set(openComments.map((c) => c.comment_id)),
    );
  const applyIds = checkedIds.size > 0 ? Array.from(checkedIds) : openComments.map((c) => c.comment_id);
  const applyCount = Math.min(applyIds.length, MAX_APPLY);
  const canModelPicker = useFeature("model_picker");
  const [applyOpen, setApplyOpen] = useState(false);
  const applyCommentsState = useApplyComments({
    spaceId,
    artifact,
    mode,
    modelPref,
    onCommentsChanged,
    onReviewsChanged,
    onOpenVersion,
    checkedIds,
    setCheckedIds,
    selectedSourceId,
    applyIds,
    canModelPicker,
    setApplyOpen,
  });

  const anchorLabel = formatAnchorLabel(pendingAnchor);
  const latestRunning = Boolean(
    latestReview && ["running", "ready", "applying"].includes(latestReview.status),
  );
  return (
    <div className="flex flex-col gap-3 p-3.5" data-testid="review-comments-panel">
      {!closed && (
        <NewCommentForm
          mode={mode}
          pendingAnchor={pendingAnchor}
          onClearPendingAnchor={onClearPendingAnchor}
          otherPeople={otherPeople}
          draftBody={draftBody}
          setDraftBody={setDraftBody}
          manualAnchorRef={manualAnchorRef}
          setManualAnchorRef={setManualAnchorRef}
          posting={posting}
          submitComment={submitComment}
          anchorLabel={anchorLabel}
        />
      )}

      {latestReview && (
        <LatestReviewCard
          me={me}
          artifact={artifact}
          onOpenVersion={onOpenVersion}
          onCompareVersions={onCompareVersions}
          closed={closed}
          latestReview={latestReview}
          applyCommentsState={applyCommentsState}
          latestRunning={latestRunning}
        />
      )}

      <CommentFilters
        comments={comments}
        closed={closed}
        openComments={openComments}
        resolvedComments={resolvedComments}
        filter={filter}
        setFilter={setFilter}
        checkedIds={checkedIds}
        activeReview={activeReview}
        canApply={canApply}
        toggleAllOpen={toggleAllOpen}
        applyOpen={applyOpen}
        setApplyOpen={setApplyOpen}
      />

      {!closed && mode === "pdf" && openComments.length > 0 && sourceDocs.length === 0 && (
        <div className="safe-note text-[12px]">
          PDFs are comment-only. Upload the source Word, Excel, PowerPoint, or Markdown file with the same
          name to apply these comments automatically.
        </div>
      )}

      {applyOpen && !closed && openComments.length > 0 && (
        <ApplyCommentsBox
          mode={mode}
          applyTarget={applyTarget}
          applyIds={applyIds}
          applyCount={applyCount}
          setApplyOpen={setApplyOpen}
          applyCommentsState={applyCommentsState}
        />
      )}

      {visibleComments.length === 0 ? (
        <div className="lbl px-0.5 py-2">
          {filter === "open"
            ? "No open comments."
            : filter === "resolved"
              ? "No resolved comments."
              : closed
                ? "No comments."
                : "No comments yet. Click or select anywhere in the document to add one."}
        </div>
      ) : (
        visibleComments.map((c) => {
          const matchState = commentMatchesCurrentVersion(c, {
            currentArtifactId: artifact.artifact_id,
            mode,
            textContent,
            blocks,
            chartSpec,
          });
          const label = formatAnchorLabel(c.anchor);
          const quote = typeof c.anchor?.quote === "string" ? c.anchor.quote : "";
          const settledVer = c.settled_by_artifact_id ? versionById.get(c.settled_by_artifact_id) : undefined;
          const isDeleted = Boolean(c.deleted_at);
          const replies = c.replies ?? [];

          return (
            <ReviewComment
              key={c.comment_id}
              me={me}
              selectedCommentId={selectedCommentId}
              onSelectComment={onSelectComment}
              onOpenVersion={onOpenVersion}
              closed={closed}
              otherPeople={otherPeople}
              checkedIds={checkedIds}
              canApply={canApply}
              postingReply={postingReply}
              replyTargetId={replyTargetId}
              setReplyTargetId={setReplyTargetId}
              replyDraft={replyDraft}
              setReplyDraft={setReplyDraft}
              commentActions={commentActions}
              c={c}
              matchState={matchState}
              label={label}
              quote={quote}
              settledVer={settledVer}
              isDeleted={isDeleted}
              replies={replies}
            />
          );
        })
      )}
    </div>
  );
}
