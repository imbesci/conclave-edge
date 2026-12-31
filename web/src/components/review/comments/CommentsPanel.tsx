import { commentMatchesCurrentVersion, formatAnchorLabel } from "@/lib/review/anchors";
import { NewCommentForm } from "./NewCommentForm";
import { LatestReviewCard } from "./LatestReviewCard";
import { CommentFilters } from "./CommentFilters";
import { ApplyCommentsBox } from "./ApplyCommentsBox";
import { ReviewComment } from "./ReviewComment";
import type { CommentsPanelProps } from "./comments-panel-props";
import { useCommentPosting } from "./hooks/useCommentPosting";
import { useCommentLists } from "./hooks/useCommentLists";

type CommentsPanelBodyProps = {
  props: CommentsPanelProps;
  commentLists: ReturnType<typeof useCommentLists>;
  commentPosting: ReturnType<typeof useCommentPosting>;
};

type CommentRowsProps = {
  props: CommentsPanelBodyProps["props"];
  commentLists: CommentsPanelBodyProps["commentLists"];
  commentPosting: CommentsPanelBodyProps["commentPosting"];
  canApply: boolean;
};

function CommentRows({ props, commentLists, commentPosting, canApply }: CommentRowsProps) {
  const {
    me,
    artifact,
    mode,
    textContent,
    blocks,
    chartSpec,
    selectedCommentId,
    onSelectComment,
    onOpenVersion,
  } = props;
  const { closed, otherPeople, visibleComments, versionById, checkedIds } = commentLists;
  const { postingReply, replyTargetId, setReplyTargetId, replyDraft, setReplyDraft, commentActions } =
    commentPosting;
  return (
    <>
      {visibleComments.map((c) => {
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
      })}
    </>
  );
}

type CommentListAreaProps = {
  props: CommentsPanelBodyProps["props"];
  commentLists: CommentsPanelBodyProps["commentLists"];
  commentPosting: CommentsPanelBodyProps["commentPosting"];
};

function CommentListArea({ props, commentLists, commentPosting }: CommentListAreaProps) {
  const { mode } = props;
  const { closed, openComments, filter, visibleComments, applyTarget } = commentLists;
  const { applyIds, applyCount, applyOpen, setApplyOpen, applyCommentsState } = commentPosting;
  const { sourceDocs, canApply } = applyTarget;
  return (
    <>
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
        <CommentRows
          props={props}
          commentLists={commentLists}
          commentPosting={commentPosting}
          canApply={canApply}
        />
      )}
    </>
  );
}

function CommentsPanelBody({ props, commentLists, commentPosting }: CommentsPanelBodyProps) {
  const {
    closed,
    otherPeople,
    openComments,
    resolvedComments,
    filter,
    setFilter,
    checkedIds,
    applyTarget,
    posting,
    draftBody,
    setDraftBody,
    manualAnchorRef,
    setManualAnchorRef,
  } = commentLists;
  const {
    submitComment,
    toggleAllOpen,
    applyOpen,
    setApplyOpen,
    applyCommentsState,
    anchorLabel,
    latestRunning,
  } = commentPosting;
  const {
    me,
    artifact,
    mode,
    comments,
    pendingAnchor,
    onClearPendingAnchor,
    onOpenVersion,
    onCompareVersions,
  } = props;
  const { latestReview, activeReview, canApply } = applyTarget;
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

      <CommentListArea props={props} commentLists={commentLists} commentPosting={commentPosting} />
    </div>
  );
}

export function CommentsPanel(props: CommentsPanelProps) {
  const commentLists = useCommentLists(props);
  const commentPosting = useCommentPosting(props, commentLists);

  return <CommentsPanelBody props={props} commentLists={commentLists} commentPosting={commentPosting} />;
}
