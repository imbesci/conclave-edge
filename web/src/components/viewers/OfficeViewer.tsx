import {
  MapPin,
  MessageSquarePlus,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  SquareFunction,
} from "lucide-react";
import {
  type Dispatch,
  type ForwardedRef,
  forwardRef,
  type RefObject,
  type SetStateAction,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { api, ApiError, type Artifact, type ArtifactComment } from "@/lib/api";
import { useFeature } from "@/lib/feature-flags";
import { preloadOfficeViewer } from "@/lib/viewer-preload";
import { useSpace } from "@/lib/space-context";
import type { SelectionSum } from "@/lib/formula-refs";
import { findQuote } from "@/lib/quote";
import { rowTexts } from "@/lib/doc-blocks";
import { goToWords, paintWords } from "@/lib/mark-in-page";
import { formatAnchorLabel, type DocumentBlock, type ReviewAnchor } from "@/lib/review";
import { useTheme } from "@/lib/theme";
import { Spinner } from "@/components/affectui/spinner";
import { enterText, readSelection } from "@/lib/sheet-cells";
import { ifDiscardable, registerUnsavedSource } from "@/lib/unsaved-guard";
import { FormulaBar, SheetFoot, type SheetCell } from "./SheetBar";
import type { DocxVanillaViewerController } from "@extend-ai/react-docx/vanilla";
import { XlsxViewer } from "@extend-ai/react-xlsx/vanilla";
import { PptxViewer } from "@extend-ai/react-pptx/vanilla";

export type OfficeKind = "docx" | "xlsx" | "pptx";

export type OfficeViewerHandle = {
  hasUnsavedChanges: () => boolean;
};

type MountedHandle = {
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

const KIND_WORDS: Record<OfficeKind, string> = { docx: "document", xlsx: "workbook", pptx: "slides" };

function normalizeSheetName(sheet?: string): string | undefined {
  const raw = (sheet ?? "").trim();
  if (!raw) return undefined;
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    return raw.slice(1, -1).replace(/''/g, "'");
  }
  return raw;
}

function sheetQualifiedRef(sheet: string | undefined, range: string): string {
  const clean = normalizeSheetName(sheet);
  if (!clean) return range;
  const escaped = clean.replace(/'/g, "''");
  return `'${escaped}'!${range}`;
}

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

function useDirtyState(comments: ArtifactComment[], ref: ForwardedRef<OfficeViewerHandle>) {
  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );
  const dirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  const updateDirty = (val: boolean) => {
    dirtyRef.current = val;
    setDirty(val);
  };
  useImperativeHandle(ref, () => ({
    hasUnsavedChanges: () => dirtyRef.current,
  }));
  useEffect(
    () =>
      registerUnsavedSource(() =>
        dirtyRef.current ? "You have unsaved edits in the Office document." : null,
      ),
    [],
  );
  return { openComments, dirtyRef, dirty, updateDirty };
}

function buildCleanup(
  handleRef: RefObject<MountedHandle | undefined>,
  unsubRef: RefObject<(() => void) | undefined>,
  el: HTMLDivElement,
) {
  const cleanup = () => {
    if (unsubRef.current) {
      try {
        unsubRef.current();
      } catch {}
      unsubRef.current = undefined;
    }
    if (handleRef.current) {
      try {
        handleRef.current.destroy();
      } catch {}
      handleRef.current = undefined;
    }
    if (el) el.innerHTML = "";
  };

  cleanup();
  return cleanup;
}

function readTextSelection(
  blocksRef: RefObject<DocumentBlock[]>,
  setSelectedAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>,
  ctrl: DocxVanillaViewerController,
) {
  const range = ctrl.activeTextRange;
  const sel = ctrl.selection;
  let refStr = "";
  let startOff: number | undefined;
  let endOff: number | undefined;
  if (range?.start?.location) {
    const loc = range.start.location;
    refStr =
      loc.kind === "paragraph"
        ? `p${loc.nodeIndex}`
        : `t${loc.tableIndex}r${loc.rowIndex}c${loc.cellIndex}p${loc.paragraphIndex}`;
    if (
      range.end?.location &&
      range.end.location.kind === loc.kind &&
      range.end.offset !== range.start.offset
    ) {
      startOff = Math.min(range.start.offset, range.end.offset);
      endOff = Math.max(range.start.offset, range.end.offset);
    }
  } else if (sel) {
    refStr =
      sel.kind === "paragraph"
        ? `p${sel.nodeIndex}`
        : `t${sel.tableIndex}r${sel.rowIndex}c${sel.cellIndex}p0`;
  }
  if (refStr) {
    const block = blocksRef.current.find((b) => b.ref === refStr);
    const domSel = window.getSelection()?.toString()?.trim() || "";
    const quote =
      domSel ||
      (block && startOff !== undefined && endOff !== undefined
        ? block.text.slice(startOff, endOff)
        : block?.text.slice(0, 220)) ||
      "";
    setSelectedAnchor({
      kind: "paragraph",
      ref: refStr,
      ...(startOff !== undefined && endOff !== undefined && endOff > startOff
        ? { start: startOff, end: endOff }
        : {}),
      ...(quote ? { quote: quote.slice(0, 400) } : {}),
    });
  }
}

function focusSpreadsheetCell(
  handleRef: RefObject<MountedHandle | undefined>,
  viewer: XlsxViewer,
): (anchor: ReviewAnchor) => void {
  return (anc) => {
    const ctrl = viewer.getController();
    if (!ctrl || ctrl.isLoading || anc.kind !== "cell") return;
    const cleanSheet = normalizeSheetName(anc.sheet);
    const cleanRange = anc.range ? String(anc.range).trim() : "";
    if (!cleanSheet && !cleanRange) return;
    try {
      let targetSheetName = cleanSheet;
      if (cleanSheet && Array.isArray(ctrl.sheets)) {
        const idx = ctrl.sheets.findIndex((s) => s.name.toLowerCase() === cleanSheet.toLowerCase());
        if (idx >= 0) {
          targetSheetName = ctrl.sheets[idx]!.name;
          ctrl.setActiveSheetIndex(idx);
        }
      }
      if (cleanRange) {
        ctrl.highlightRanges([sheetQualifiedRef(targetSheetName, cleanRange)], {
          autoScroll: true,
        });
        handleRef.current?.goTo?.(targetSheetName, cleanRange);
      }
    } catch {}
  };
}

function attachViewerHandle(
  kind: "pptx",
  handleRef: RefObject<MountedHandle | undefined>,
  viewer: PptxViewer,
) {
  handleRef.current = {
    kind,
    destroy: () => viewer.destroy(),
    focusAnchor: (anc) => {
      const ctrl = viewer.getController();
      if (!ctrl || anc.kind !== "slide" || typeof anc.slide !== "number") return;
      void ctrl.goToSlide(Math.max(0, anc.slide - 1)).then(() => {
        if (anc.quote) {
          try {
            const hits = ctrl.search(String(anc.quote));
            const hit = hits.find((h) => h.slideIndex === anc.slide! - 1) ?? hits[0];
            if (hit)
              void ctrl.highlightSearchResult(hit, {
                backgroundColor: "rgba(250, 204, 21, 0.45)",
                borderColor: "transparent",
                boxShadow: "none",
                padding: 2,
                scrollIntoView: { block: "center" },
              });
          } catch {}
        }
      });
    },
  };
}

type UseCanvasMouseUpOptions = {
  kind: OfficeKind;
  focusAnchor: ReviewAnchor | null;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  isDark: boolean;
  blocksRef: RefObject<DocumentBlock[]>;
  openComments: ArtifactComment[];
  mountRef: RefObject<HTMLDivElement | null>;
  handleRef: RefObject<MountedHandle | undefined>;
  loading: boolean;
  viewerReady: boolean;
  setSelectedAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  currentSlide: number;
};

function useCanvasMouseUp({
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
}: UseCanvasMouseUpOptions) {
  useEffect(() => {
    handleRef.current?.setDark?.(isDark);
  }, [isDark]);
  useEffect(() => {
    if (kind !== "xlsx" || loading || !viewerReady) return;
    if (focusAnchor?.kind === "cell" && (focusAnchor.range || focusAnchor.sheet)) return;
    const refs = openComments
      .filter((c) => c.anchor?.kind === "cell" && c.anchor.range)
      .map((c) => sheetQualifiedRef(c.anchor.sheet, String(c.anchor.range)));
    handleRef.current?.highlightCells?.(refs, false);
  }, [kind, loading, viewerReady, openComments, focusAnchor]);
  useEffect(() => {
    if (!focusAnchor || loading || !viewerReady) return;
    handleRef.current?.focusAnchor?.(focusAnchor);
  }, [focusAnchor, loading, viewerReady]);
  const handleCanvasMouseUp = () => {
    if (!onRequestComment || loading) return;
    const sel = window.getSelection();
    const text = sel?.toString()?.trim() || "";
    if (!text || !mountRef.current || !sel?.anchorNode || !mountRef.current.contains(sel.anchorNode)) {
      return;
    }
    if (kind === "docx") {
      const matched = blocksRef.current.find((b) => findQuote(b.text, text));
      if (matched) {
        const hit = findQuote(matched.text, text);
        setSelectedAnchor({
          kind: "paragraph",
          ref: matched.ref,
          quote: text.slice(0, 400),
          ...(hit ? { start: hit[0], end: hit[1] } : {}),
        });
      }
    } else if (kind === "pptx") {
      setSelectedAnchor({
        kind: "slide",
        slide: currentSlide,
        quote: text.slice(0, 400),
      });
    }
  };
  return handleCanvasMouseUp;
}

type UseOfficeSaveOptions = {
  spaceId: string;
  artifactId: string;
  fileName: string;
  version: number;
  onSaved: (created: Artifact) => void;
  updateDirty: (val: boolean) => void;
  mountRef: RefObject<HTMLDivElement | null>;
  handleRef: RefObject<MountedHandle | undefined>;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  setSaveConflict: Dispatch<SetStateAction<{ reason: string; artifactId?: string; version?: number } | null>>;
  setEditMode: Dispatch<SetStateAction<boolean>>;
  setSaveStatus: Dispatch<SetStateAction<string | null>>;
};

function useOfficeSave({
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
}: UseOfficeSaveOptions) {
  const [saving, setSaving] = useState(false);
  const [saveNote, setSaveNote] = useState("");
  const saveNewVersion = async (onlyIfLatest = true) => {
    if (!handleRef.current?.exportBytes || saving) return;
    setSaving(true);
    setSaveError(null);
    setSaveConflict(null);
    setSaveStatus(null);
    mountRef.current?.toggleAttribute("inert", true);
    try {
      const blob = await handleRef.current.exportBytes();
      if (!blob || blob.size === 0) {
        throw new Error("Document is still loading or cannot be serialized yet.");
      }
      const created = await api.saveArtifactVersion(
        spaceId,
        artifactId,
        blob,
        fileName,
        saveNote.trim(),
        true,
        onlyIfLatest,
      );
      setSaveNote("");
      updateDirty(false);
      setSaveStatus(`Saved as v${created.version ?? version + 1}.`);
      setEditMode(false);
      onSaved(created);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.detail?.error === "newer_version") {
        setSaveConflict({
          reason: err.detail.reason || "Someone saved a newer version while you were editing.",
          artifactId: err.detail.artifact_id,
          version: err.detail.version,
        });
      } else {
        setSaveError((err as Error).message || "Could not save new version.");
      }
    } finally {
      mountRef.current?.toggleAttribute("inert", false);
      setSaving(false);
    }
  };
  return { saving, saveNote, setSaveNote, saveNewVersion };
}

type CommentOnButtonProps = {
  kind: OfficeKind;
  onRequestComment: (anchor: ReviewAnchor) => void;
  effectiveCommentAnchor: ReviewAnchor | null;
  anchorPillText: string;
};

function CommentOnButton({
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

type OfficeSaveActionsProps = {
  kind: OfficeKind;
  version: number;
  handleRef: RefObject<MountedHandle | undefined>;
  initError: string | null;
  editMode: boolean;
  zoom: number;
  officeSave: ReturnType<typeof useOfficeSave>;
  saveNewVersion: (onlyIfLatest?: boolean) => Promise<void>;
  ready: boolean;
};

function OfficeSaveActions({
  kind,
  version,
  handleRef,
  initError,
  editMode,
  zoom,
  officeSave,
  saveNewVersion,
  ready,
}: OfficeSaveActionsProps) {
  const { saving, saveNote, setSaveNote } = officeSave;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      {editMode && (kind === "docx" || kind === "xlsx") && (
        <>
          <input
            className="office-note-input"
            value={saveNote}
            onChange={(e) => setSaveNote(e.target.value)}
            placeholder="Optional change note…"
          />
          <button
            className="btn primary small"
            type="button"
            disabled={saving}
            onClick={() => void saveNewVersion(true)}
          >
            <Save size={13} />
            {saving ? "Saving…" : `Save as v${(version || 1) + 1}`}
          </button>
        </>
      )}
      {kind === "xlsx" && ready && !initError && (
        <div className="sheet-zoom" role="group" aria-label="Zoom">
          <button
            className="head-icon-btn"
            type="button"
            aria-label="Zoom out"
            onClick={() => handleRef.current?.zoom?.(-1)}
          >
            <Minus size={13} />
          </button>
          <button
            className="link-btn sheet-zoom-now"
            type="button"
            title="Back to normal size"
            aria-label={`Zoom ${zoom}%, back to normal size`}
            onClick={() => handleRef.current?.zoom?.(0)}
          >
            {zoom}%
          </button>
          <button
            className="head-icon-btn"
            type="button"
            aria-label="Zoom in"
            onClick={() => handleRef.current?.zoom?.(1)}
          >
            <Plus size={13} />
          </button>
        </div>
      )}
    </div>
  );
}

type OfficeFormulaBarProps = {
  handleRef: RefObject<MountedHandle | undefined>;
  editMode: boolean;
  cell: SheetCell | null;
  cameFrom: SheetCell | null;
  setCameFrom: Dispatch<SetStateAction<SheetCell | null>>;
};

function OfficeFormulaBar({ handleRef, editMode, cell, cameFrom, setCameFrom }: OfficeFormulaBarProps) {
  return (
    <FormulaBar
      cell={cell}
      editable={editMode}
      onEnter={(address, text) => handleRef.current?.enter?.(address, text)}
      onGoTo={(sheet, range) => {
        setCameFrom((was) => was ?? cell);
        handleRef.current?.goTo?.(sheet, range);
      }}
      cameFrom={
        cameFrom && `${cameFrom.sheet === cell?.sheet ? "" : `${cameFrom.sheet} `}${cameFrom.address}`
      }
      onBack={() => {
        if (cameFrom) handleRef.current?.goTo?.(cameFrom.sheet, cameFrom.address);
        setCameFrom(null);
      }}
    />
  );
}

type ReviewSelectBarProps = {
  onClickCommentMark: (commentId: string) => void;
  currentSlide: number;
  currentSlideComments: ArtifactComment[];
};

function ReviewSelectBar({ onClickCommentMark, currentSlide, currentSlideComments }: ReviewSelectBarProps) {
  return (
    <div className="review-select-bar" style={{ background: "var(--panel)" }}>
      <span className="lbl">Comments on Slide {currentSlide}:</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {currentSlideComments.map((c) => (
          <button
            key={c.comment_id}
            type="button"
            className="review-anchor-pill is-clickable"
            onClick={() => onClickCommentMark(c.comment_id)}
          >
            <MapPin size={10} />
            {c.author_name || c.author}: {c.body.slice(0, 32)}
          </button>
        ))}
      </div>
    </div>
  );
}

type SaveConflictNoticeProps = {
  onOpenVersion: ((artifactId: string) => void) | undefined;
  saveConflict: { reason: string; artifactId?: string; version?: number };
  saving: boolean;
  saveNewVersion: (onlyIfLatest?: boolean) => Promise<void>;
};

function SaveConflictNotice({
  onOpenVersion,
  saveConflict,
  saving,
  saveNewVersion,
}: SaveConflictNoticeProps) {
  return (
    <div
      className="alert-box"
      role="alert"
      style={{
        margin: "8px 10px 0",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div>
        <b>Version conflict:</b> {saveConflict.reason}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {saveConflict.artifactId && onOpenVersion && (
          <button className="btn small" type="button" onClick={() => onOpenVersion(saveConflict.artifactId!)}>
            Open v{saveConflict.version ?? "latest"}
          </button>
        )}
        <button
          className="btn primary small"
          type="button"
          disabled={saving}
          onClick={() => void saveNewVersion(false)}
        >
          Save anyway
        </button>
      </div>
    </div>
  );
}

type SaveErrorNoticeProps = { saveError: string; setSaveError: Dispatch<SetStateAction<string | null>> };

function SaveErrorNotice({ saveError, setSaveError }: SaveErrorNoticeProps) {
  return (
    <div
      className="alert-box"
      role="alert"
      style={{
        margin: "8px 10px 0",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 8,
      }}
    >
      <span>
        <b>Could not save new version:</b> {saveError}
      </span>
      <button className="link-btn" type="button" onClick={() => setSaveError(null)}>
        Dismiss
      </button>
    </div>
  );
}

type PreviewProblemNoticeProps = { fileName: string; initError: string };

function PreviewProblemNotice({ fileName, initError }: PreviewProblemNoticeProps) {
  return (
    <div
      className={fileName.toLowerCase().endsWith(".potx") ? "safe-note" : "alert-box"}
      role="alert"
      style={{ margin: 10 }}
    >
      {fileName.toLowerCase().endsWith(".potx") ? (
        <>
          <div>
            <b>PowerPoint Corporate Template (.potx)</b>
          </div>
          <div className="lbl" style={{ marginTop: 6 }}>
            This template defines Slide Masters, Layouts, and corporate theme styles (it may contain zero
            sample slides). Switch to the <b>Extracted text</b> tab to view its theme and layout catalog, or
            reference it in chat so agents inherit its branding automatically.
          </div>
        </>
      ) : (
        <>
          <div>
            <b>Could not initialize interactive Office viewer:</b> {initError}
          </div>
          <div className="lbl" style={{ marginTop: 6 }}>
            Switch to the <b>Extracted text</b> tab above to read indexed passages, or download the original
            file.
          </div>
        </>
      )}
    </div>
  );
}

type OfficeStageProps = {
  kind: OfficeKind;
  mountRef: RefObject<HTMLDivElement | null>;
  initError: string | null;
  handleCanvasMouseUp: () => void;
  ready: boolean;
};

function OfficeStage({ kind, mountRef, initError, handleCanvasMouseUp, ready }: OfficeStageProps) {
  return (
    <div className="office-stage" style={initError ? { display: "none" } : undefined}>
      <div
        ref={mountRef}
        onMouseUp={handleCanvasMouseUp}
        className={`office-canvas kind-${kind}`}
        style={{ display: kind === "pptx" ? "flex" : "block" }}
      />
      {!ready && (
        <div className="office-loading" role="status">
          <Spinner size={14} />
          <span>Opening the {KIND_WORDS[kind]}…</span>
        </div>
      )}
    </div>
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

function OfficeBar({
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

function useOfficeEditing({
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
  const { saving, saveNewVersion } = officeSave;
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
  const [cameFrom, setCameFrom] = useState<SheetCell | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<MountedHandle | undefined>(undefined);
  const unsubRef = useRef<(() => void) | undefined>(undefined);
  const mountSeqRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [viewerReady, setViewerReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveConflict, setSaveConflict] = useState<{
    reason: string;
    artifactId?: string;
    version?: number;
  } | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [selectedAnchor, setSelectedAnchor] = useState<ReviewAnchor | null>(null);
  const [currentSlide, setCurrentSlide] = useState<number>(1);
  const [cell, setCell] = useState<SheetCell | null>(null);
  const [sums, setSums] = useState<SelectionSum | null>(null);
  const [tabs, setTabs] = useState<{ list: { index: number; name: string }[]; active: number }>({
    list: [],
    active: 0,
  });
  const [zoom, setZoom] = useState(100);
  const [formulasShown, setFormulasShown] = useState(false);
  useEffect(() => {
    const el = mountRef.current;
    if (!artifactId || !el) return;

    const seq = ++mountSeqRef.current;
    const cleanup = buildCleanup(handleRef, unsubRef, el);
    setLoading(true);
    setViewerReady(false);
    setInitError(null);
    setSaveError(null);
    setSaveConflict(null);
    setEditMode(false);
    updateDirty(false);
    setSaveStatus(null);
    setSelectedAnchor(null);
    setCurrentSlide(1);
    setCell(null);
    setSums(null);
    setZoom(100);
    setFormulasShown(false);
    setCameFrom(null);

    void (async () => {
      try {
        const [{ bytes }, loadedMod] = await Promise.all([
          api.artifactBytes(artifactId),
          preloadOfficeViewer(kind),
        ]);
        if (mountSeqRef.current !== seq) return;

        if (kind === "docx") {
          const mod = loadedMod as typeof import("@extend-ai/react-docx/vanilla");
          const viewer = mod.createDocxViewer(el, {
            file: bytes,
            fileName,
            mode: "read-only",
            height: "100%",
            defaultZoom: "automatic",
            loadingState: "",
            showTrackedChanges: true,
            showComments: true,
          });
          let baseHistRev: number | null = null;
          let markedReady = false;
          let going = 0;
          let editing = false;
          let margin = true;
          const fitMargin = () => {
            const ctrl = viewer.getController();
            if (!ctrl || ctrl.isLoading) return;
            const use = editing || ctrl.trackedChanges.length > 0 || ctrl.comments.length > 0;
            if (use === margin) return;
            margin = use;
            viewer.setOptions({ showTrackedChanges: use, showComments: use });
          };
          unsubRef.current = viewer.subscribe(() => {
            if (mountSeqRef.current !== seq) return;
            const ctrl = viewer.getController();
            if (ctrl?.error) setInitError(ctrl.error.message);
            if (!ctrl || ctrl.isLoading) return;
            fitMargin();
            if (!markedReady) {
              markedReady = true;
              setViewerReady(true);
            }
            if (baseHistRev === null) {
              baseHistRev = ctrl.historyRevision;
            } else {
              updateDirty(ctrl.canUndo || ctrl.historyRevision !== baseHistRev);
            }
            readTextSelection(blocksRef, setSelectedAnchor, ctrl);
          });
          handleRef.current = {
            kind,
            destroy: () => {
              going++;
              paintWords(null);
              viewer.destroy();
            },
            setEditable: (ed) => {
              editing = ed;
              if (ed) paintWords(null);
              fitMargin();
              viewer.setOptions({ mode: ed ? "edit" : "read-only" });
            },
            exportBytes: async () => {
              const ctrl = viewer.getController();
              if (!ctrl) return null;
              const buf = await ctrl.getDocxBytes();
              return new Blob([buf], {
                type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              });
            },
            focusAnchor: (anc) => {
              const ctrl = viewer.getController();
              if (!ctrl || anc.kind !== "paragraph" || !anc.ref) return;
              const all = blocksRef.current;
              const i = all.findIndex((b) => b.ref === anc.ref);
              if (i >= 0) {
                const before = all.slice(0, i + 1).findLast((b) => /^p\d+$/.test(b.ref));
                const mine = ++going;
                void goToWords(
                  el,
                  {
                    node: before ? Number(before.ref.slice(1)) : 0,
                    share: i / all.length,
                    block: all[i]!.text,
                    words: String(anc.quote || all[i]!.text),
                    exact: before?.ref === anc.ref,
                    row: rowTexts(all, all[i]!),
                  },
                  () => mine !== going,
                );
              }
              const pMatch = /^p(\d+)$/.exec(String(anc.ref));
              if (pMatch) {
                try {
                  ctrl.selectParagraph(Number(pMatch[1]));
                } catch {}
                return;
              }
              const tMatch = /^t(\d+)r(\d+)c(\d+)p(\d+)$/.exec(String(anc.ref));
              if (tMatch) {
                try {
                  ctrl.selectTableCell(Number(tMatch[1]), Number(tMatch[2]), Number(tMatch[3]));
                } catch {}
              }
            },
          };
        } else if (kind === "xlsx") {
          const mod = loadedMod as typeof import("@extend-ai/react-xlsx/vanilla");
          const viewer = mod.createXlsxViewer(el, {
            file: bytes,
            fileName,
            readOnly: true,
            isDark,
            height: "100%",
            showDefaultToolbar: false,
            rounded: false,
            loadingState: "",
          });
          let gone = false;
          let selected = "";
          let exact: string | null = null;
          let goingTo: { index: number; range: string; tries: number } | null = null;
          const arrive = () => {
            const ctrl = viewer.getController();
            if (!goingTo || !ctrl || ctrl.activeSheetIndex !== goingTo.index) return;
            const range = mod.parseXlsxRange(goingTo.range)?.range;
            const now = ctrl.selection?.start;
            if (
              !range ||
              goingTo.tries++ > 5 ||
              (now?.row === range.start.row && now.col === range.start.col)
            ) {
              goingTo = null;
              return;
            }
            ctrl.selectRange(range);
            ctrl.revealRange(range);
          };
          let baseRev: number | null = null;
          let markedReady = false;
          const markXlsxReady = () => {
            const ctrl = viewer.getController();
            if (ctrl?.error) setInitError(ctrl.error.message);
            if (ctrl?.isLoadDeferred) setViewerReady(true);
            if (!markedReady && ctrl && !ctrl.isLoading && ctrl.tabs.length > 0) {
              markedReady = true;
              setViewerReady(true);
            }
          };
          unsubRef.current = viewer.subscribe(() => {
            if (mountSeqRef.current !== seq) return;
            const ctrl = viewer.getController();
            markXlsxReady();
            if (!ctrl || ctrl.isLoading) return;
            arrive();
            setZoom(Math.round(ctrl.zoomScale));
            const list = ctrl.tabs
              .filter((t) => !t.visibility || t.visibility === "visible")
              .map(({ index, name }) => ({ index, name }));
            setTabs((was) =>
              was.active === ctrl.activeTabIndex && JSON.stringify(was.list) === JSON.stringify(list)
                ? was
                : { list, active: ctrl.activeTabIndex },
            );
            if (baseRev === null) {
              baseRev = ctrl.revision;
            } else {
              updateDirty(ctrl.revision !== baseRev);
            }
            const sheet = ctrl.activeSheet?.name;
            const range = ctrl.selectedRangeAddress || ctrl.activeCellAddress;
            const now = `${sheet}!${range}@${ctrl.revision}`;
            if (now !== selected) {
              selected = now;
              exact = null;
              setSums(null);
              if (ctrl.selection)
                void readSelection(ctrl, ctrl.selection, () => !gone && selected === now).then(
                  (found) => {
                    if (!found || gone || selected !== now) return;
                    setSums(found.sums);
                    if (found.number === null) return;
                    const text = (exact = String(found.number));
                    setCell((c) => c && { ...c, value: text });
                  },
                  () => {},
                );
            }
            const next =
              sheet && ctrl.activeCellAddress
                ? {
                    sheet,
                    address: ctrl.activeCellAddress,
                    formula: ctrl.selectedFormula,
                    value: exact ?? ctrl.selectedValue,
                  }
                : null;
            setCell((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
            if (sheet && range) {
              const quote = (ctrl.selectedFormula || ctrl.selectedValue || "").trim();
              setSelectedAnchor({
                kind: "cell",
                sheet,
                range,
                ...(quote ? { quote: quote.slice(0, 400) } : {}),
              });
            } else {
              setSelectedAnchor(null);
            }
          });
          markXlsxReady();
          handleRef.current = {
            kind,
            destroy: () => {
              gone = true;
              viewer.destroy();
            },
            setEditable: (ed) => viewer.setOptions({ readOnly: !ed }),
            recalculate: () => viewer.getController()?.recalculate(),
            setDark: (dark) => viewer.setOptions({ isDark: dark }),
            showFormulas: (on) =>
              viewer.setOptions({ formatDisplayedCell: on ? (c) => c.formula ?? undefined : undefined }),
            openTab: (index) => viewer.getController()?.setActiveTabIndex(index),
            zoom: (step) => {
              const ctrl = viewer.getController();
              if (step > 0) ctrl?.zoomIn();
              else if (step < 0) ctrl?.zoomOut();
              else ctrl?.resetZoom();
            },
            enter: (address, text) => {
              const ctrl = viewer.getController();
              const at = mod.parseXlsxRange(address)?.range.start;
              if (ctrl && at && enterText(ctrl, at, text))
                toast.warning(`${address} was kept as text`, {
                  description: `${text.trim()} can be read month first or day first. Type it as year-month-day, such as 2025-03-31.`,
                });
            },
            goTo: (sheet, range) => {
              const ctrl = viewer.getController();
              if (!ctrl) return;
              const index = sheet
                ? ctrl.sheets.findIndex((s) => s.name.toLowerCase() === sheet.toLowerCase())
                : ctrl.activeSheetIndex;
              if (index < 0) return;
              goingTo = { index, range, tries: 0 };
              if (index === ctrl.activeSheetIndex) arrive();
              else ctrl.setActiveSheetIndex(index);
            },
            exportBytes: async () => {
              const ctrl = viewer.getController();
              if (!ctrl) return null;
              const arr = await ctrl.getXlsxBytes();
              if (!arr) return null;
              return new Blob([arr.slice()], {
                type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              });
            },
            highlightCells: (refs, autoScroll) => {
              const ctrl = viewer.getController();
              if (!ctrl || ctrl.isLoading) return;
              try {
                if (refs.length === 0) ctrl.clearHighlightedRanges();
                else ctrl.highlightRanges(refs, { autoScroll });
              } catch {}
            },
            focusAnchor: focusSpreadsheetCell(handleRef, viewer),
          };
        } else {
          const mod = loadedMod as typeof import("@extend-ai/react-pptx/vanilla");
          const initialHeight = Math.max(420, (el.clientHeight || 660) - 52);
          const viewer = mod.createPptxViewer(el, {
            source: bytes,
            height: initialHeight,
            showToolbar: true,
            showThumbnails: true,
            showNotes: true,
            onSlideChange: (idx) => {
              if (mountSeqRef.current === seq) setCurrentSlide(idx + 1);
            },
          });
          attachViewerHandle(kind, handleRef, viewer);
          const ready = () => {
            const ctrl = viewer.getController();
            if (mountSeqRef.current === seq && ctrl && !ctrl.isLoading && ctrl.hasPresentation)
              setViewerReady(true);
          };
          unsubRef.current = viewer.subscribe(ready);
          ready();
        }
        if (mountSeqRef.current === seq) setLoading(false);
      } catch (err) {
        if (mountSeqRef.current === seq) {
          setLoading(false);
          setInitError((err as Error).message || "Failed to load Office viewer.");
        }
      }
    })();

    return () => {
      if (mountSeqRef.current === seq) mountSeqRef.current++;
      cleanup();
    };
  }, [artifactId, kind, fileName]);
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
