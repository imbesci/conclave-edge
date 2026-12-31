import type { Person, ArtifactComment } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { Pencil, Trash2 } from "lucide-react";
import { useCommentActions } from "./hooks/useCommentActions";
import { InlineEditForm } from "./InlineEditForm";

type CommentRepliesProps = {
  me: string;
  closed: boolean | undefined;
  otherPeople: Person[];
  commentActions: ReturnType<typeof useCommentActions>;
  replies: ArtifactComment[];
};
export function CommentReplies({ me, closed, otherPeople, commentActions, replies }: CommentRepliesProps) {
  const { editingId, setEditingId, editDraft, setEditDraft, savingEdit, submitEdit, deleteComment } =
    commentActions;

  return (
    <div className="mt-1 flex flex-col gap-2 border-l-2 border-l-[var(--line)] pl-3">
      {replies.map((r) => (
        <div key={r.comment_id} className="flex flex-col gap-0.5 text-[12.5px]">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <strong className="text-[12px]">{r.author_name || r.author}</strong>
              <span className="lbl text-[11px]">
                {dateTime(r.created_at)}
                {r.edited_at ? " · edited" : ""}
              </span>
            </div>
            {r.author === me && !closed && (
              <div className="flex gap-0.5">
                <button
                  type="button"
                  className="icon-tiny"
                  aria-label="Edit reply"
                  onClick={() => {
                    setEditingId(r.comment_id);
                    setEditDraft(r.body);
                  }}
                >
                  <Pencil size={11} />
                </button>
                <button
                  type="button"
                  className="icon-tiny"
                  aria-label="Delete reply"
                  onClick={() => void deleteComment(r)}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            )}
          </div>
          {editingId === r.comment_id ? (
            <InlineEditForm
              value={editDraft}
              onChange={setEditDraft}
              people={otherPeople}
              placeholder="Edit reply…"
              ariaLabel="Edit reply"
              saving={savingEdit}
              className="mt-1"
              onCancel={() => setEditingId(null)}
              onSave={() => void submitEdit(r.comment_id)}
            />
          ) : (
            <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{r.body}</div>
          )}
        </div>
      ))}
    </div>
  );
}
