import { Button } from "@/components/ui/Button";
import type { Person, ArtifactComment } from "@/lib/api";
import { Reply, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { MentionTextarea } from "./MentionTextarea";

type CommentReplyBoxProps = {
  otherPeople: Person[];
  replyTargetId: string | null;
  setReplyTargetId: Dispatch<SetStateAction<string | null>>;
  replyDraft: string;
  setReplyDraft: Dispatch<SetStateAction<string>>;
  postingReply: boolean;
  submitReply: (parentId: string) => Promise<void>;
  c: ArtifactComment;
};
export function CommentReplyBox({
  otherPeople,
  replyTargetId,
  setReplyTargetId,
  replyDraft,
  setReplyDraft,
  postingReply,
  submitReply,
  c,
}: CommentReplyBoxProps) {
  return (
    <div>
      {replyTargetId === c.comment_id ? (
        <div className="mt-1 flex flex-col gap-1.5">
          <MentionTextarea
            value={replyDraft}
            onChange={setReplyDraft}
            people={otherPeople}
            placeholder="Write a reply…"
            ariaLabel="Write a reply"
            autoFocus
            onSubmitShortcut={() => void submitReply(c.comment_id)}
          />
          <div className="flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setReplyTargetId(null);
                setReplyDraft("");
              }}
            >
              <X size={12} />
              Cancel
            </Button>
            <Button
              size="sm"
              variant="accent"
              disabled={!replyDraft.trim() || postingReply}
              onClick={() => void submitReply(c.comment_id)}
            >
              {postingReply ? "Replying…" : "Reply"}
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="link-btn inline-flex items-center gap-1 text-[11.5px]"
          onClick={() => {
            setReplyTargetId(c.comment_id);
            setReplyDraft("");
          }}
        >
          <Reply size={11} />
          Reply
        </button>
      )}
    </div>
  );
}
