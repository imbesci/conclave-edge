import { useFeature } from "@/lib/account/feature-flags";
import { formatAnchorLabel } from "@/lib/review/anchors";
import { reviewApi } from "@/lib/review/review-api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { useState } from "react";
import { toast } from "sonner";
import { MAX_APPLY } from "../comments-constants";
import type { CommentsPanelProps } from "../comments-panel-props";
import { useCommentLists } from "./useCommentLists";
import { useApplyComments } from "./useApplyComments";
import { useCommentActions } from "./useCommentActions";

export function parseManualAnchor(mode: string, raw: string): ReviewAnchor {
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
function useCommentCommands(props: CommentsPanelProps, commentLists: ReturnType<typeof useCommentLists>) {
  const {
    openComments,
    checkedIds,
    setCheckedIds,
    posting,
    setPosting,
    draftBody,
    setDraftBody,
    manualAnchorRef,
    setManualAnchorRef,
  } = commentLists;
  const { spaceId, artifact, mode, pendingAnchor, onClearPendingAnchor, onCommentsChanged } = props;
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
  return {
    submitComment,
    postingReply,
    replyTargetId,
    setReplyTargetId,
    replyDraft,
    setReplyDraft,
    commentActions,
    toggleAllOpen,
  };
}
export function useCommentPosting(
  props: CommentsPanelProps,
  commentLists: ReturnType<typeof useCommentLists>,
) {
  const {
    submitComment,
    postingReply,
    replyTargetId,
    setReplyTargetId,
    replyDraft,
    setReplyDraft,
    commentActions,
    toggleAllOpen,
  } = useCommentCommands(props, commentLists);
  const {
    spaceId,
    artifact,
    mode,
    modelPref,
    pendingAnchor,
    onCommentsChanged,
    onReviewsChanged,
    onOpenVersion,
  } = props;
  const { openComments, checkedIds, setCheckedIds, applyTarget } = commentLists;
  const { selectedSourceId, latestReview } = applyTarget;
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
  return {
    submitComment,
    postingReply,
    replyTargetId,
    setReplyTargetId,
    replyDraft,
    setReplyDraft,
    commentActions,
    toggleAllOpen,
    applyIds,
    applyCount,
    applyOpen,
    setApplyOpen,
    applyCommentsState,
    anchorLabel,
    latestRunning,
  };
}
