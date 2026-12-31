import type { ReviewAnchor } from "@/lib/review/review-types";
import { MessageSquarePlus, Pencil, RefreshCw, SquareFunction } from "lucide-react";
import type { MountedHandle, OfficeKind } from "./office-viewer-types";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { useOfficeEditing } from "./hooks/useOfficeEditing";
import { OfficeSaveActions } from "./OfficeSaveActions";

type CommentOnButtonProps = {
  kind: OfficeKind;
  onRequestComment: (anchor: ReviewAnchor) => void;
  effectiveCommentAnchor: ReviewAnchor | null;
  anchorPillText: string;
};
export function CommentOnButton({
  kind,
  onRequestComment,
  effectiveCommentAnchor,
  anchorPillText,
}: CommentOnButtonProps) {
  return (
    <button
      className="btn small"
      type="button"
      disabled={!effectiveCommentAnchor}
      title={
        effectiveCommentAnchor
          ? `Comment on ${anchorPillText}`
          : kind === "xlsx"
            ? "Click any cell or drag a range to comment"
            : "Click a paragraph or select words to comment"
      }
      onClick={() => effectiveCommentAnchor && onRequestComment(effectiveCommentAnchor)}
      data-testid="office-comment-btn"
    >
      <MessageSquarePlus size={13} />
      {anchorPillText ? `Comment on ${anchorPillText}` : "Select to comment"}
    </button>
  );
}
type OfficeBarProps = {
  kind: OfficeKind;
  version: number;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  closed: boolean | undefined;
  canInBrowserEditing: boolean;
  canDocReview: boolean;
  dirty: boolean;
  handleRef: RefObject<MountedHandle | undefined>;
  loading: boolean;
  initError: string | null;
  editMode: boolean;
  zoom: number;
  formulasShown: boolean;
  setFormulasShown: Dispatch<SetStateAction<boolean>>;
  officeEditing: ReturnType<typeof useOfficeEditing>;
  saveNewVersion: (onlyIfLatest?: boolean) => Promise<void>;
  ready: boolean;
  anchorPillText: string;
};
export function OfficeBar({
  kind,
  version,
  onRequestComment,
  closed,
  canInBrowserEditing,
  canDocReview,
  dirty,
  handleRef,
  loading,
  initError,
  editMode,
  zoom,
  formulasShown,
  setFormulasShown,
  officeEditing,
  saveNewVersion,
  ready,
  anchorPillText,
}: OfficeBarProps) {
  const { toggleEditMode, officeSave, effectiveCommentAnchor } = officeEditing;

  const { saving } = officeSave;

  return (
    <div className="office-bar">
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {canDocReview && onRequestComment && !loading && !initError && (
          <CommentOnButton
            kind={kind}
            onRequestComment={onRequestComment}
            effectiveCommentAnchor={effectiveCommentAnchor}
            anchorPillText={anchorPillText}
          />
        )}
        {!closed && canInBrowserEditing && ready && (kind === "docx" || kind === "xlsx") && (
          <button
            className="btn small"
            type="button"
            disabled={saving || Boolean(initError)}
            onClick={toggleEditMode}
          >
            <Pencil size={13} />
            {editMode ? "Stop editing" : "Edit"}
          </button>
        )}
        {kind === "xlsx" && ready && !initError && (
          <button
            className="btn small"
            type="button"
            aria-pressed={formulasShown}
            title="Show the formulas in the cells instead of their results"
            onClick={() => {
              handleRef.current?.showFormulas?.(!formulasShown);
              setFormulasShown(!formulasShown);
            }}
          >
            <SquareFunction size={13} />
            Formulas
          </button>
        )}
        {kind === "xlsx" && editMode && (
          <button className="btn small" type="button" onClick={() => handleRef.current?.recalculate?.()}>
            <RefreshCw size={13} />
            Recalculate
          </button>
        )}
        {dirty && (
          <span className="lbl" style={{ color: "var(--warn-ink)", fontWeight: 600 }}>
            Unsaved edits
          </span>
        )}
      </div>
      <OfficeSaveActions
        kind={kind}
        version={version}
        handleRef={handleRef}
        initError={initError}
        editMode={editMode}
        zoom={zoom}
        officeSave={officeSave}
        saveNewVersion={saveNewVersion}
        ready={ready}
      />
    </div>
  );
}
