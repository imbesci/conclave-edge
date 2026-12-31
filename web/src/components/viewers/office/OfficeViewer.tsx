import { forwardRef, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api, type Artifact, type ArtifactComment } from "@/lib/api";
import { useFeature } from "@/lib/account/feature-flags";
import { preloadOfficeViewer } from "@/lib/files/viewer-preload";
import { useSpace } from "@/lib/rooms/space-context";
import type { SelectionSum } from "@/lib/calculators/formula-refs";
import { rowTexts } from "@/lib/files/doc-blocks";
import { goToWords, paintWords } from "@/lib/citations/mark-in-page";
import { formatAnchorLabel } from "@/lib/review/anchors";
import { type DocumentBlock, type ReviewAnchor } from "@/lib/review/review-types";
import { useTheme } from "@/lib/interface/theme";
import { enterText, readSelection } from "@/lib/files/sheet-cells";
import { SheetFoot, type SheetCell } from "./SheetBar";
import type { OfficeKind, OfficeViewerHandle, MountedHandle } from "./office-viewer-types";
import { attachViewerHandle, buildCleanup, focusSpreadsheetCell } from "./office-viewer-helpers";
import { useDirtyState } from "./hooks/useDirtyState";
import { readTextSelection } from "./logic/read-text-selection";
import { OfficeBar } from "./OfficeBar";
import { OfficeFormulaBar } from "./OfficeFormulaBar";
import { ReviewSelectBar } from "./ReviewSelectBar";
import { SaveConflictNotice } from "./SaveConflictNotice";
import { SaveErrorNotice } from "./SaveErrorNotice";
import { PreviewProblemNotice } from "./PreviewProblemNotice";
import { OfficeStage } from "./OfficeStage";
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
