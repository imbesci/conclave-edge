import { forwardRef, useRef } from "react";

import { type Artifact, type ArtifactComment } from "@/lib/api";
import { useFeature } from "@/lib/account/feature-flags";
import { useSpace } from "@/lib/rooms/space-context";
import { formatAnchorLabel } from "@/lib/review/anchors";
import { type DocumentBlock, type ReviewAnchor } from "@/lib/review/review-types";
import { useTheme } from "@/lib/interface/theme";
import { SheetFoot } from "./SheetBar";
import type { OfficeKind, OfficeViewerHandle } from "./office-viewer-types";
import { useDirtyState } from "./hooks/useDirtyState";
import { OfficeBar } from "./OfficeBar";
import { OfficeFormulaBar } from "./OfficeFormulaBar";
import { ReviewSelectBar } from "./ReviewSelectBar";
import { SaveConflictNotice } from "./SaveConflictNotice";
import { SaveErrorNotice } from "./SaveErrorNotice";
import { PreviewProblemNotice } from "./PreviewProblemNotice";
import { OfficeStage } from "./OfficeStage";
import { useMountedViewer } from "./hooks/useMountedViewer";
import { useViewerState } from "./hooks/useViewerState";
import { useOfficeEditing } from "./hooks/useOfficeEditing";

type OfficeViewerProps = {
  spaceId: string;
  artifactId: string;
  fileName: string;
  kind: OfficeKind;
  version?: number;
  comments?: ArtifactComment[];
  blocks?: DocumentBlock[];
  focusAnchor?: ReviewAnchor | null;
  onSaved: (created: Artifact) => void;
  onOpenVersion?: (artifactId: string) => void;
  onRequestComment?: (anchor: ReviewAnchor) => void;
  onClickCommentMark?: (commentId: string) => void;
};

export const OfficeViewer = forwardRef<OfficeViewerHandle, OfficeViewerProps>(function OfficeViewer(
  {
    spaceId,
    artifactId,
    fileName,
    kind,
    version = 1,
    comments = [],
    blocks = [],
    focusAnchor = null,
    onSaved,
    onOpenVersion,
    onRequestComment,
    onClickCommentMark,
  },
  ref,
) {
  const { isDark } = useTheme();
  const { closed } = useSpace();
  const canInBrowserEditing = useFeature("in_browser_editing");
  const canDocReview = useFeature("document_review");
  const blocksRef = useRef<DocumentBlock[]>(blocks);
  blocksRef.current = blocks;
  const dirtyState = useDirtyState(comments, ref);
  const { dirty, updateDirty } = dirtyState;
  const view = useViewerState();
  const {
    loading,
    viewerReady,
    initError,
    saveError,
    setSaveError,
    saveConflict,
    setSaveConflict,
    saveStatus,
    setSaveStatus,
    editMode,
    setEditMode,
    selectedAnchor,
    setSelectedAnchor,
    currentSlide,
    cell,
    cameFrom,
    setCameFrom,
    sums,
    tabs,
    zoom,
    formulasShown,
    setFormulasShown,
  } = view;
  const { mountRef, handleRef } = useMountedViewer({
    artifactId,
    fileName,
    kind,
    isDark,
    blocksRef,
    view,
    updateDirty,
  });
  const officeEditing = useOfficeEditing({
    spaceId,
    artifactId,
    fileName,
    kind,
    version,
    focusAnchor,
    onSaved,
    onRequestComment,
    isDark,
    blocksRef,
    dirtyState,
    mountRef,
    handleRef,
    loading,
    viewerReady,
    setSaveError,
    setSaveConflict,
    editMode,
    setEditMode,
    setSaveStatus,
    selectedAnchor,
    setSelectedAnchor,
    currentSlide,
  });
  const { handleCanvasMouseUp, saving, saveNewVersion, effectiveCommentAnchor, currentSlideComments } =
    officeEditing;
  const ready = !loading && viewerReady;
  const anchorLabel = formatAnchorLabel(effectiveCommentAnchor);
  const anchorPillText = kind === "xlsx" ? anchorLabel?.slice(anchorLabel.lastIndexOf("!") + 1) : anchorLabel;
  return (
    <div className="office-wrap">
      <OfficeBar
        kind={kind}
        version={version}
        onRequestComment={onRequestComment}
        closed={closed}
        canInBrowserEditing={canInBrowserEditing}
        canDocReview={canDocReview}
        dirty={dirty}
        handleRef={handleRef}
        loading={loading}
        initError={initError}
        editMode={editMode}
        zoom={zoom}
        formulasShown={formulasShown}
        setFormulasShown={setFormulasShown}
        officeEditing={officeEditing}
        saveNewVersion={saveNewVersion}
        ready={ready}
        anchorPillText={anchorPillText}
      />
      {kind === "xlsx" && ready && !initError && (
        <OfficeFormulaBar
          handleRef={handleRef}
          editMode={editMode}
          cell={cell}
          cameFrom={cameFrom}
          setCameFrom={setCameFrom}
        />
      )}

      {kind === "pptx" && currentSlideComments.length > 0 && onClickCommentMark && (
        <ReviewSelectBar
          onClickCommentMark={onClickCommentMark}
          currentSlide={currentSlide}
          currentSlideComments={currentSlideComments}
        />
      )}

      {saveStatus && (
        <div className="safe-note" style={{ margin: "8px 10px 0" }}>
          {saveStatus}
        </div>
      )}
      {saveConflict && (
        <SaveConflictNotice
          onOpenVersion={onOpenVersion}
          saveConflict={saveConflict}
          saving={saving}
          saveNewVersion={saveNewVersion}
        />
      )}
      {saveError && <SaveErrorNotice saveError={saveError} setSaveError={setSaveError} />}
      {initError && <PreviewProblemNotice fileName={fileName} initError={initError} />}
      <OfficeStage
        kind={kind}
        mountRef={mountRef}
        initError={initError}
        handleCanvasMouseUp={handleCanvasMouseUp}
        ready={ready}
      />
      {kind === "xlsx" && ready && !initError && (
        <SheetFoot
          tabs={tabs.list}
          active={tabs.active}
          onTab={(i) => handleRef.current?.openTab?.(i)}
          sums={sums}
        />
      )}
    </div>
  );
});
