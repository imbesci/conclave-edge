import type { ArtifactComment } from "@/lib/api";
import { useCallback, useEffect } from "react";
import type { UseCommentMarksOptions } from "../artifact-types";

export function useCommentMarks({
  canInBrowserEditing,
  canDocReview,
  canVerification,
  tab,
  setTab,
  setDirectEditorAlive,
  setSelectedCommentId,
  setFocusAnchor,
  handleSwitchTab,
}: UseCommentMarksOptions) {
  const handleClickCommentMark = useCallback(
    (commentId: string) => {
      if (!canDocReview) return;
      setSelectedCommentId(commentId);
      handleSwitchTab("comments");
    },
    [canDocReview, handleSwitchTab],
  );
  useEffect(() => {
    if (tab === "edit" && !canInBrowserEditing) {
      setDirectEditorAlive(false);
      setTab("preview");
    } else if ((tab === "changes" || tab === "comments") && !canDocReview) {
      setTab("preview");
    } else if (tab === "formulas" && !canVerification) {
      setTab("preview");
    }
  }, [tab, canInBrowserEditing, canDocReview, canVerification]);
  const handleSelectComment = useCallback(
    (comment: ArtifactComment) => {
      setSelectedCommentId(comment.comment_id);
      if (comment.anchor && Object.keys(comment.anchor).length > 0) {
        const anchor = comment.anchor;
        handleSwitchTab("preview", () => setFocusAnchor({ ...anchor }));
      }
    },
    [handleSwitchTab],
  );
  return { handleClickCommentMark, handleSelectComment };
}
