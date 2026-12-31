import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { ArtifactComment } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { Check, MapPin, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useCommentActions } from "./hooks/useCommentActions";

type CommentHeaderProps = {
  me: string;
  onSelectComment: (comment: ArtifactComment) => void;
  closed: boolean | undefined;
  checkedIds: Set<string>;
  canApply: boolean;
  commentActions: ReturnType<typeof useCommentActions>;
  c: ArtifactComment;
  matchState: "exact" | "matched" | "earlier";
  label: string;
  isDeleted: boolean;
};
export function CommentHeader({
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
}: CommentHeaderProps) {
  const { setEditingId, setEditDraft, toggleStatus, deleteComment, toggleChecked } = commentActions;

  return (
    <div className="flex items-start justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {!closed && c.status === "open" && !isDeleted && canApply && (
          <input
            type="checkbox"
            aria-label={`Select comment by ${c.author_name || c.author}`}
            checked={checkedIds.has(c.comment_id)}
            onChange={() => toggleChecked(c.comment_id)}
          />
        )}
        <strong className="text-[12.5px]">{c.author_name || c.author}</strong>
        {label && (
          <button
            type="button"
            className="review-anchor-pill is-clickable"
            title="Jump to this place in the document"
            onClick={() => onSelectComment(c)}
          >
            <MapPin size={10} />
            <span>{label}</span>
          </button>
        )}
        {matchState === "earlier" && (
          <Badge variant="outline">On {c.version ? `v${c.version}` : "earlier version"}</Badge>
        )}
        <Badge variant={c.status === "open" ? "warning" : "success"}>
          {c.status === "open" ? "Open" : "Resolved"}
        </Badge>
        <span className="lbl text-[11px]">
          {dateTime(c.created_at)}
          {c.edited_at ? " · edited" : ""}
        </span>
      </div>

      {!isDeleted && !closed && (
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            size="sm"
            variant="ghost"
            title={c.status === "open" ? "Resolve comment" : "Reopen comment"}
            onClick={() => void toggleStatus(c)}
          >
            {c.status === "open" ? <Check size={12} /> : <RotateCcw size={12} />}
          </Button>
          {c.author === me && (
            <>
              <Button
                size="sm"
                variant="ghost"
                title="Edit comment"
                aria-label="Edit comment"
                onClick={() => {
                  setEditingId(c.comment_id);
                  setEditDraft(c.body);
                }}
              >
                <Pencil size={12} />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                title="Delete comment"
                aria-label="Delete comment"
                onClick={() => void deleteComment(c)}
              >
                <Trash2 size={12} />
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
