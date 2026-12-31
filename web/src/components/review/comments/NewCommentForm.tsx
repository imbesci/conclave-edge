import { Button } from "@/components/ui/Button";
import type { Person } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { MapPin } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { MentionTextarea } from "./MentionTextarea";
import { QUOTE_CLS } from "./comments-constants";

export const INPUT_CLS =
  "h-8 rounded-md border border-[var(--input)] bg-[var(--card)] px-[9px] font-[inherit] text-[12.5px] text-[var(--text)] box-border";
type NewCommentFormProps = {
  mode: string;
  pendingAnchor: ReviewAnchor | null;
  onClearPendingAnchor: () => void;
  otherPeople: Person[];
  draftBody: string;
  setDraftBody: Dispatch<SetStateAction<string>>;
  manualAnchorRef: string;
  setManualAnchorRef: Dispatch<SetStateAction<string>>;
  posting: boolean;
  submitComment: () => Promise<void>;
  anchorLabel: string;
};
export function NewCommentForm({
  mode,
  pendingAnchor,
  onClearPendingAnchor,
  otherPeople,
  draftBody,
  setDraftBody,
  manualAnchorRef,
  setManualAnchorRef,
  posting,
  submitComment,
  anchorLabel,
}: NewCommentFormProps) {
  return (
    <form
      className="relative flex flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void submitComment();
      }}
    >
      {pendingAnchor ? (
        <div className="flex items-center justify-between gap-1.5">
          <span className="review-anchor-pill">
            <MapPin size={11} />
            <span>{anchorLabel || "Selected place"}</span>
          </span>
          <button
            type="button"
            className="link-btn"
            onClick={onClearPendingAnchor}
            aria-label="Clear selected location"
          >
            Clear place
          </button>
        </div>
      ) : (
        <input
          className={INPUT_CLS}
          value={manualAnchorRef}
          onChange={(e) => setManualAnchorRef(e.target.value)}
          placeholder={
            mode === "xlsx"
              ? "Click a cell in the sheet, or type e.g. Model!C14"
              : mode === "pdf"
                ? "Select a page or region in the preview, or type Page 3"
                : mode === "pptx"
                  ? "Pick a slide in the preview, or type Slide 2"
                  : "Click or select text in the preview to anchor, or add a note…"
          }
          aria-label="Optional document location"
        />
      )}
      {pendingAnchor?.quote && <div className={QUOTE_CLS}>“{String(pendingAnchor.quote).slice(0, 220)}”</div>}
      <MentionTextarea
        value={draftBody}
        onChange={setDraftBody}
        people={otherPeople}
        placeholder="Write a review comment (type @ to notify a teammate)…"
        ariaLabel="New review comment"
        onSubmitShortcut={() => void submitComment()}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="lbl text-[11px]">⌘Enter to post</span>
        <Button type="submit" size="sm" variant="default" disabled={!draftBody.trim() || posting}>
          {posting ? "Posting…" : "Add comment"}
        </Button>
      </div>
    </form>
  );
}
