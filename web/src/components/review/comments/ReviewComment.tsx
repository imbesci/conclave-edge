import type { ArtifactComment, Person, ArtifactVersion } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction } from "react";
import { CommentHeader } from "./CommentHeader";
import { CommentReplies } from "./CommentReplies";
import { CommentReplyBox } from "./CommentReplyBox";
import { QUOTE_CLS } from "./comments-constants";
import { useCommentActions } from "./hooks/useCommentActions";
import { InlineEditForm } from "./InlineEditForm";

type ReviewCommentProps = {
  me: string;
  selectedCommentId: string | null;
  onSelectComment: (comment: ArtifactComment) => void;
  onOpenVersion: (artifactId: string) => void;
  closed: boolean | undefined;
  otherPeople: Person[];
  checkedIds: Set<string>;
  canApply: boolean;
  postingReply: boolean;
  replyTargetId: string | null;
  setReplyTargetId: Dispatch<SetStateAction<string | null>>;
  replyDraft: string;
  setReplyDraft: Dispatch<SetStateAction<string>>;
  commentActions: ReturnType<typeof useCommentActions>;
  c: ArtifactComment;
  matchState: "exact" | "matched" | "earlier";
  label: string;
  quote: string;
  settledVer: ArtifactVersion | undefined;
  isDeleted: boolean;
  replies: ArtifactComment[];
};
type CommentTopProps = { props: ReviewCommentProps };

function CommentTop({ props }: CommentTopProps) {
  const {
    me,
    onSelectComment,
    closed,
    checkedIds,
    canApply,
    commentActions,
    c,
    matchState,
    label,
    isDeleted,
  } = props;
  return (
    <CommentHeader
      me={me}
      onSelectComment={onSelectComment}
      closed={closed}
      checkedIds={checkedIds}
      canApply={canApply}
      commentActions={commentActions}
      c={c}
      matchState={matchState}
      label={label}
      isDeleted={isDeleted}
    />
  );
}

type CommentEditProps = {
  otherPeople: Person[];
  c: ArtifactComment;
  setEditingId: Dispatch<SetStateAction<string | null>>;
  editDraft: string;
  setEditDraft: Dispatch<SetStateAction<string>>;
  savingEdit: boolean;
  submitEdit: (commentId: string) => Promise<void>;
};

function CommentEdit({
  otherPeople,
  c,
  setEditingId,
  editDraft,
  setEditDraft,
  savingEdit,
  submitEdit,
}: CommentEditProps) {
  return (
    <InlineEditForm
      value={editDraft}
      onChange={setEditDraft}
      people={otherPeople}
      placeholder="Edit comment…"
      ariaLabel="Edit comment"
      saving={savingEdit}
      onCancel={() => setEditingId(null)}
      onSave={() => void submitEdit(c.comment_id)}
    />
  );
}

type ReplyBoxProps = {
  otherPeople: Person[];
  postingReply: boolean;
  replyTargetId: string | null;
  setReplyTargetId: Dispatch<SetStateAction<string | null>>;
  replyDraft: string;
  setReplyDraft: Dispatch<SetStateAction<string>>;
  c: ArtifactComment;
  submitReply: (parentId: string) => Promise<void>;
};

function ReplyBox({
  otherPeople,
  postingReply,
  replyTargetId,
  setReplyTargetId,
  replyDraft,
  setReplyDraft,
  c,
  submitReply,
}: ReplyBoxProps) {
  return (
    <CommentReplyBox
      otherPeople={otherPeople}
      replyTargetId={replyTargetId}
      setReplyTargetId={setReplyTargetId}
      replyDraft={replyDraft}
      setReplyDraft={setReplyDraft}
      postingReply={postingReply}
      submitReply={submitReply}
      c={c}
    />
  );
}

export function ReviewComment(props: ReviewCommentProps) {
  const {
    me,
    selectedCommentId,
    onSelectComment,
    onOpenVersion,
    closed,
    otherPeople,
    postingReply,
    replyTargetId,
    setReplyTargetId,
    replyDraft,
    setReplyDraft,
    commentActions,
    c,
    quote,
    settledVer,
    isDeleted,
    replies,
  } = props;
  const { submitReply, editingId, setEditingId, editDraft, setEditDraft, savingEdit, submitEdit } =
    commentActions;

  return (
    <div
      id={`review-cmt-${c.comment_id}`}
      className={cn(
        "flex flex-col gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 py-2.5 transition-[border-color] duration-150",
        selectedCommentId === c.comment_id &&
          "border-[var(--brand-accent)] shadow-[0_0_0_1px_var(--brand-accent)]",
        c.status === "resolved" && "opacity-72",
      )}
      data-testid={`review-comment-${c.comment_id}`}
    >
      <CommentTop props={props} />

      {quote && (
        <button
          type="button"
          className={cn(QUOTE_CLS, "cursor-pointer border-0 border-l-2 text-left")}
          onClick={() => onSelectComment(c)}
        >
          “{quote.slice(0, 220)}”
        </button>
      )}

      {isDeleted ? (
        <div className="lbl italic">Comment deleted</div>
      ) : editingId === c.comment_id ? (
        <CommentEdit
          otherPeople={otherPeople}
          c={c}
          setEditingId={setEditingId}
          editDraft={editDraft}
          setEditDraft={setEditDraft}
          savingEdit={savingEdit}
          submitEdit={submitEdit}
        />
      ) : (
        <div className="whitespace-pre-wrap text-[13px] [overflow-wrap:anywhere]">{c.body}</div>
      )}

      {settledVer && (
        <div>
          <button
            type="button"
            className="link-btn text-[11.5px]"
            onClick={() => onOpenVersion(settledVer.artifact_id)}
          >
            Settled in v{settledVer.version}
          </button>
        </div>
      )}

      {replies.length > 0 && (
        <CommentReplies
          me={me}
          closed={closed}
          otherPeople={otherPeople}
          commentActions={commentActions}
          replies={replies}
        />
      )}

      {!isDeleted && !closed && (
        <ReplyBox
          otherPeople={otherPeople}
          postingReply={postingReply}
          replyTargetId={replyTargetId}
          setReplyTargetId={setReplyTargetId}
          replyDraft={replyDraft}
          setReplyDraft={setReplyDraft}
          c={c}
          submitReply={submitReply}
        />
      )}
    </div>
  );
}
