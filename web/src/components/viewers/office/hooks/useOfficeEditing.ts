import type { Artifact } from "@/lib/api";
import type { ReviewAnchor, DocumentBlock } from "@/lib/review/review-types";
import { ifDiscardable } from "@/lib/interface/unsaved-guard";
import { type RefObject, type Dispatch, type SetStateAction, useMemo } from "react";
import type { OfficeKind, MountedHandle } from "../office-viewer-types";
import { useCanvasMouseUp } from "./useCanvasMouseUp";
import { useDirtyState } from "./useDirtyState";
import { useOfficeSave } from "./useOfficeSave";

type UseOfficeEditingOptions = {
  spaceId: string;
  artifactId: string;
  fileName: string;
  kind: OfficeKind;
  version: number;
  focusAnchor: ReviewAnchor | null;
  onSaved: (created: Artifact) => void;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  isDark: boolean;
  blocksRef: RefObject<DocumentBlock[]>;
  dirtyState: ReturnType<typeof useDirtyState>;
  mountRef: RefObject<HTMLDivElement | null>;
  handleRef: RefObject<MountedHandle | undefined>;
  loading: boolean;
  viewerReady: boolean;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  setSaveConflict: Dispatch<SetStateAction<{ reason: string; artifactId?: string; version?: number } | null>>;
  editMode: boolean;
  setEditMode: Dispatch<SetStateAction<boolean>>;
  setSaveStatus: Dispatch<SetStateAction<string | null>>;
  selectedAnchor: ReviewAnchor | null;
  setSelectedAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  currentSlide: number;
};

function useCanvasEditing({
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
}: UseOfficeEditingOptions) {
  const { openComments, dirtyRef, updateDirty } = dirtyState;

  const handleCanvasMouseUp = useCanvasMouseUp({
    kind,
    focusAnchor,
    onRequestComment,
    isDark,
    blocksRef,
    openComments,
    mountRef,
    handleRef,
    loading,
    viewerReady,
    setSelectedAnchor,
    currentSlide,
  });
  const toggleEditMode = () => {
    const next = !editMode;
    const losesEdits = !next && kind === "xlsx";
    ifDiscardable(
      () => {
        if (losesEdits && dirtyRef.current) updateDirty(false);
        setEditMode(next);
        setSaveStatus(null);
        setSaveError(null);
        setSaveConflict(null);
        handleRef.current?.setEditable?.(next);
      },
      () =>
        losesEdits && dirtyRef.current
          ? "Turning off live editing reloads the spreadsheet and loses your unsaved edits."
          : null,
    );
  };
  const officeSave = useOfficeSave({
    spaceId,
    artifactId,
    fileName,
    version,
    onSaved,
    updateDirty,
    mountRef,
    handleRef,
    setSaveError,
    setSaveConflict,
    setEditMode,
    setSaveStatus,
  });
  const effectiveCommentAnchor: ReviewAnchor | null = useMemo(() => {
    if (kind === "pptx") {
      if (selectedAnchor?.kind === "slide" && selectedAnchor.slide === currentSlide) {
        return selectedAnchor;
      }
      return { kind: "slide", slide: currentSlide };
    }
    return selectedAnchor;
  }, [kind, selectedAnchor, currentSlide]);
  const currentSlideComments = useMemo(
    () =>
      kind === "pptx"
        ? openComments.filter((c) => c.anchor?.kind === "slide" && Number(c.anchor.slide) === currentSlide)
        : [],
    [kind, openComments, currentSlide],
  );
  return { handleCanvasMouseUp, toggleEditMode, officeSave, effectiveCommentAnchor, currentSlideComments };
}

export function useOfficeEditing(options: UseOfficeEditingOptions) {
  const { handleCanvasMouseUp, toggleEditMode, officeSave, effectiveCommentAnchor, currentSlideComments } =
    useCanvasEditing(options);
  const { saving, saveNewVersion } = officeSave;
  return {
    handleCanvasMouseUp,
    toggleEditMode,
    officeSave,
    saving,
    saveNewVersion,
    effectiveCommentAnchor,
    currentSlideComments,
  };
}
