import type { ReviewAnchor } from "@/lib/review/review-types";
import type { RefObject, Dispatch, SetStateAction } from "react";
import type { SheetCell } from "./SheetBar";

import type { ArtifactComment } from "@/lib/api";

export type OfficeKind = "docx" | "xlsx" | "pptx";

export type OfficeViewerHandle = {
  hasUnsavedChanges: () => boolean;
};
export type SaveConflict = { reason: string; artifactId?: string; version?: number };
export type SheetTabs = { list: { index: number; name: string }[]; active: number };
export type MountedHandle = {
  kind: OfficeKind;
  destroy: () => void;
  setEditable?: (edit: boolean) => void;
  recalculate?: () => void;
  exportBytes?: () => Promise<Blob | null>;
  highlightCells?: (refs: string[], autoScroll: boolean) => void;
  focusAnchor?: (anchor: ReviewAnchor) => void;
  goTo?: (sheet: string | undefined, range: string) => void;
  enter?: (address: string, text: string) => void;
  showFormulas?: (on: boolean) => void;
  openTab?: (index: number) => void;
  zoom?: (step: -1 | 0 | 1) => void;
  setDark?: (dark: boolean) => void;
};
export const KIND_WORDS: Record<OfficeKind, string> = { docx: "document", xlsx: "workbook", pptx: "slides" };
export type OfficeFormulaBarProps = {
  handleRef: RefObject<MountedHandle | undefined>;
  editMode: boolean;
  cell: SheetCell | null;
  cameFrom: SheetCell | null;
  setCameFrom: Dispatch<SetStateAction<SheetCell | null>>;
};
export type ReviewSelectBarProps = {
  onClickCommentMark: (commentId: string) => void;
  currentSlide: number;
  currentSlideComments: ArtifactComment[];
};
export type SaveConflictNoticeProps = {
  onOpenVersion: ((artifactId: string) => void) | undefined;
  saveConflict: SaveConflict;
  saving: boolean;
  saveNewVersion: (onlyIfLatest?: boolean) => Promise<void>;
};
export type SaveErrorNoticeProps = {
  saveError: string;
  setSaveError: Dispatch<SetStateAction<string | null>>;
};
export type PreviewProblemNoticeProps = { fileName: string; initError: string };
export type OfficeStageProps = {
  kind: OfficeKind;
  mountRef: RefObject<HTMLDivElement | null>;
  initError: string | null;
  handleCanvasMouseUp: () => void;
  ready: boolean;
};
