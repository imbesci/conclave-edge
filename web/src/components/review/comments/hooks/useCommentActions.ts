import type { Artifact, ArtifactComment } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { reviewApi } from "@/lib/review/review-api";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

type UseCommentActionsOptions = {
  spaceId: string;
  artifact: Artifact;
  onCommentsChanged: () => void;
  setCheckedIds: Dispatch<SetStateAction<Set<string>>>;
  setReplyTargetId: Dispatch<SetStateAction<string | null>>;
  replyDraft: string;
  setReplyDraft: Dispatch<SetStateAction<string>>;
  postingReply: boolean;
  setPostingReply: Dispatch<SetStateAction<boolean>>;
};
export function useCommentActions({
  spaceId,
  artifact,
  onCommentsChanged,
  setCheckedIds,
  setReplyTargetId,
  replyDraft,
  setReplyDraft,
  postingReply,
  setPostingReply,
}: UseCommentActionsOptions) {
  const submitReply = async (parentId: string) => {
    const trimmed = replyDraft.trim();
    if (!trimmed || postingReply) return;
    setPostingReply(true);
    try {
      await reviewApi.addComment(spaceId, artifact.artifact_id, { body: trimmed, reply_to: parentId });
      setReplyDraft("");
      setReplyTargetId(null);
      onCommentsChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not add reply");
    } finally {
      setPostingReply(false);
    }
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const submitEdit = async (commentId: string) => {
    const trimmed = editDraft.trim();
    if (!trimmed || savingEdit) return;
    setSavingEdit(true);
    try {
      await reviewApi.editComment(spaceId, artifact.artifact_id, commentId, trimmed);
      setEditingId(null);
      setEditDraft("");
      onCommentsChanged();
      toast.success("Comment updated");
    } catch (err) {
      toast.error((err as Error).message || "Could not update comment");
    } finally {
      setSavingEdit(false);
    }
  };
  const toggleStatus = async (c: ArtifactComment) => {
    try {
      await reviewApi.setCommentStatus(
        spaceId,
        artifact.artifact_id,
        c.comment_id,
        c.status === "open" ? "resolved" : "open",
      );
      onCommentsChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not update comment");
    }
  };
  const deleteComment = async (c: ArtifactComment) => {
    if (
      !(await confirmDialog({
        title: "Delete this comment?",
        body: "This cannot be undone.",
        confirm: "Delete",
        danger: true,
      }))
    )
      return;
    try {
      await reviewApi.deleteComment(spaceId, artifact.artifact_id, c.comment_id);
      onCommentsChanged();
      toast.success("Comment deleted");
    } catch (err) {
      toast.error((err as Error).message || "Could not delete comment");
    }
  };
  const toggleChecked = (id: string) =>
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return {
    submitReply,
    editingId,
    setEditingId,
    editDraft,
    setEditDraft,
    savingEdit,
    submitEdit,
    toggleStatus,
    deleteComment,
    toggleChecked,
  };
}
