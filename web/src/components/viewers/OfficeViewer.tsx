import { MapPin, MessageSquarePlus, Pencil, RefreshCw, Save } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";

import { api, ApiError, type Artifact, type ArtifactComment } from "@/lib/api";
import { useSpace } from "@/lib/space-context";
import { findQuote } from "@/lib/quote";
import {
  formatAnchorLabel,
  type DocumentBlock,
  type ReviewAnchor,
} from "@/lib/review";
import { useTheme } from "@/lib/theme";
import { ifDiscardable, registerUnsavedSource } from "@/lib/unsaved-guard";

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
};

let pptxCssLoaded = false;
let docxWasmConfigured = false;
let xlsxWasmConfigured = false;
let pptxWasmConfigured = false;

function ensurePptxCss() {
  if (pptxCssLoaded || typeof document === "undefined") return;
  pptxCssLoaded = true;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/assets/office-wasm/pptx/index.css";
  document.head.appendChild(link);
}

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

export const OfficeViewer = forwardRef<OfficeViewerHandle, OfficeViewerProps>(
  function OfficeViewer(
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
    const mountRef = useRef<HTMLDivElement>(null);
    const handleRef = useRef<MountedHandle | undefined>(undefined);
    const unsubRef = useRef<(() => void) | undefined>(undefined);
    const mountSeqRef = useRef(0);
    const dirtyRef = useRef(false);
    const blocksRef = useRef<DocumentBlock[]>(blocks);
    blocksRef.current = blocks;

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
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saveNote, setSaveNote] = useState("");
    const [saveStatus, setSaveStatus] = useState<string | null>(null);

    // Selection anchor tracked from the live Office viewer
    const [selectedAnchor, setSelectedAnchor] = useState<ReviewAnchor | null>(null);
    const [currentSlide, setCurrentSlide] = useState<number>(1);

    const openComments = useMemo(
      () => comments.filter((c) => c.status === "open" && !c.deleted_at),
      [comments],
    );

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

    useEffect(() => {
      const el = mountRef.current;
      if (!artifactId || !el) return;

      const seq = ++mountSeqRef.current;
      const cleanup = () => {
        if (unsubRef.current) {
          try {
            unsubRef.current();
          } catch {
            /* ignore */
          }
          unsubRef.current = undefined;
        }
        if (handleRef.current) {
          try {
            handleRef.current.destroy();
          } catch {
            /* ignore */
          }
          handleRef.current = undefined;
        }
        if (el) el.innerHTML = "";
      };

      cleanup();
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

      void (async () => {
        try {
          const { bytes } = await api.artifactBytes(artifactId);
          if (mountSeqRef.current !== seq) return;

          if (kind === "docx") {
            const mod = await import("@extend-ai/react-docx/vanilla");
            if (mountSeqRef.current !== seq) return;
            if (!docxWasmConfigured) {
              mod.setWasmSource("/assets/office-wasm/docx_wasm_bg.wasm");
              docxWasmConfigured = true;
            }
            const viewer = mod.createDocxViewer(el, {
              file: bytes,
              fileName,
              mode: "read-only",
              height: "100%",
              showTrackedChanges: true,
              showComments: true,
            });
            let baseHistRev: number | null = null;
            let markedReady = false;
            unsubRef.current = viewer.subscribe(() => {
              if (mountSeqRef.current !== seq) return;
              const ctrl = viewer.getController();
              if (!ctrl || ctrl.isLoading) return;
              if (!markedReady) {
                markedReady = true;
                setViewerReady(true);
              }
              if (baseHistRev === null) {
                baseHistRev = ctrl.historyRevision;
              } else {
                updateDirty(ctrl.canUndo || ctrl.historyRevision !== baseHistRev);
              }
              // Track paragraph / range selection for anchored comments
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
            });
            handleRef.current = {
              kind,
              destroy: () => viewer.destroy(),
              setEditable: (ed) => viewer.setOptions({ mode: ed ? "edit" : "read-only" }),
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
                const pMatch = /^p(\d+)$/.exec(String(anc.ref));
                if (pMatch) {
                  try {
                    ctrl.selectParagraph(Number(pMatch[1]));
                  } catch {
                    /* ignore */
                  }
                  return;
                }
                const tMatch = /^t(\d+)r(\d+)c(\d+)p(\d+)$/.exec(String(anc.ref));
                if (tMatch) {
                  try {
                    ctrl.selectTableCell(Number(tMatch[1]), Number(tMatch[2]), Number(tMatch[3]));
                  } catch {
                    /* ignore */
                  }
                }
              },
            };
          } else if (kind === "xlsx") {
            const mod = await import("@extend-ai/react-xlsx/vanilla");
            if (mountSeqRef.current !== seq) return;
            if (!xlsxWasmConfigured) {
              mod.setWasmSource("/assets/office-wasm/duke_sheets_wasm_bg.wasm");
              xlsxWasmConfigured = true;
            }
            const viewer = mod.createXlsxViewer(el, {
              file: bytes,
              fileName,
              readOnly: true,
              isDark,
              height: "100%",
            });
            let baseRev: number | null = null;
            let markedReady = false;
            const markXlsxReady = () => {
              const ctrl = viewer.getController();
              if (!markedReady && ctrl && !ctrl.isLoading && Array.isArray(ctrl.sheets) && ctrl.sheets.length > 0) {
                markedReady = true;
                setViewerReady(true);
              }
            };
            unsubRef.current = viewer.subscribe(() => {
              if (mountSeqRef.current !== seq) return;
              const ctrl = viewer.getController();
              if (!ctrl || ctrl.isLoading) return;
              markXlsxReady();
              if (baseRev === null) {
                baseRev = ctrl.revision;
              } else {
                updateDirty(ctrl.revision !== baseRev);
              }
              const sheet = ctrl.activeSheet?.name;
              const range = ctrl.selectedRangeAddress || ctrl.activeCellAddress;
              if (sheet && range) {
                const quote = (ctrl.selectedFormula || ctrl.selectedValue || "").trim();
                setSelectedAnchor({
                  kind: "cell",
                  sheet,
                  range,
                  ...(quote ? { quote: quote.slice(0, 400) } : {}),
                });
              }
            });
            markXlsxReady();
            handleRef.current = {
              kind,
              destroy: () => viewer.destroy(),
              setEditable: (ed) => viewer.setOptions({ readOnly: !ed }),
              recalculate: () => viewer.getController()?.recalculate(),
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
                } catch {
                  /* ignore unresolvable ranges on older versions */
                }
              },
              focusAnchor: (anc) => {
                const ctrl = viewer.getController();
                if (!ctrl || ctrl.isLoading || anc.kind !== "cell") return;
                const cleanSheet = normalizeSheetName(anc.sheet);
                const cleanRange = anc.range ? String(anc.range).trim() : "";
                if (!cleanSheet && !cleanRange) return;
                try {
                  let targetSheetName = cleanSheet;
                  if (cleanSheet && Array.isArray(ctrl.sheets)) {
                    const idx = ctrl.sheets.findIndex(
                      (s) => s.name.toLowerCase() === cleanSheet.toLowerCase(),
                    );
                    if (idx >= 0) {
                      targetSheetName = ctrl.sheets[idx]!.name;
                      ctrl.setActiveSheetIndex(idx);
                    }
                  }
                  if (cleanRange) {
                    ctrl.highlightRanges([sheetQualifiedRef(targetSheetName, cleanRange)], {
                      autoScroll: true,
                    });
                  }
                } catch {
                  /* ignore */
                }
              },
            };
          } else {
            ensurePptxCss();
            const mod = await import("@extend-ai/react-pptx/vanilla");
            if (mountSeqRef.current !== seq) return;
            if (!pptxWasmConfigured) {
              mod.setWasmSource("/assets/office-wasm/pptx_wasm_bg.wasm");
              pptxWasmConfigured = true;
            }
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
                      if (hits[0]) void ctrl.highlightSearchResult(hits[0]);
                    } catch {
                      /* ignore */
                    }
                  }
                });
              },
            };
            setViewerReady(true);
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
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [artifactId, kind, fileName]);

    // Sync Excel highlighted comment ranges (do not clear an active cited-cell focus)
    useEffect(() => {
      if (kind !== "xlsx" || loading || !viewerReady) return;
      if (focusAnchor?.kind === "cell" && (focusAnchor.range || focusAnchor.sheet)) return;
      const refs = openComments
        .filter((c) => c.anchor?.kind === "cell" && c.anchor.range)
        .map((c) => sheetQualifiedRef(c.anchor.sheet, String(c.anchor.range)));
      handleRef.current?.highlightCells?.(refs, false);
    }, [kind, loading, viewerReady, openComments, focusAnchor]);

    // Jump to focused comment or cited cell once the underlying viewer has finished loading
    useEffect(() => {
      if (!focusAnchor || loading || !viewerReady) return;
      handleRef.current?.focusAnchor?.(focusAnchor);
    }, [focusAnchor, loading, viewerReady]);

    // Capture DOM text selection inside DOCX/PPTX in read-only mode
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

    const anchorPillText = formatAnchorLabel(effectiveCommentAnchor);

    return (
      <div className="office-wrap">
        <div className="office-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span
              className="lbl truncate"
              style={{
                fontWeight: 600,
                color: "var(--text)",
                fontSize: 12.5,
                minWidth: 0,
                flex: "1 1 120px",
                maxWidth: "100%",
              }}
              title={fileName}
            >
              {fileName}
            </span>
            {onRequestComment && !loading && !initError && (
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
            )}
            {!closed && (kind === "docx" || kind === "xlsx") && (
              <button
                className="btn small"
                type="button"
                disabled={loading || saving || Boolean(initError)}
                onClick={toggleEditMode}
              >
                <Pencil size={13} />
                {editMode ? "Editing enabled" : "Enable live editing"}
              </button>
            )}
            {kind === "xlsx" && !loading && !initError && (
              <button
                className="btn small"
                type="button"
                onClick={() => handleRef.current?.recalculate?.()}
              >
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
          </div>
        </div>

        {/* Open comment pills for current slide in PowerPoint */}
        {kind === "pptx" && currentSlideComments.length > 0 && onClickCommentMark && (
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
        )}

        {saveStatus && (
          <div className="safe-note" style={{ margin: "8px 10px 0" }}>
            {saveStatus}
          </div>
        )}
        {saveConflict && (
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
                <button
                  className="btn small"
                  type="button"
                  onClick={() => onOpenVersion(saveConflict.artifactId!)}
                >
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
        )}
        {saveError && (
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
        )}
        {initError && (
          <div className="alert-box" role="alert" style={{ margin: 10 }}>
            <div>
              <b>Could not initialize interactive Office viewer:</b> {initError}
            </div>
            <div className="lbl" style={{ marginTop: 6 }}>
              Switch to the <b>Extracted text</b> tab above to read indexed passages, or download the
              original file.
            </div>
          </div>
        )}
        {loading && (
          <div className="office-loading">
            <span className="dot running" />
            <span>Loading {fileName}…</span>
          </div>
        )}
        <div
          ref={mountRef}
          onMouseUp={handleCanvasMouseUp}
          className={`office-canvas kind-${kind}`}
          style={{ display: initError ? "none" : kind === "pptx" ? "flex" : "block" }}
        />
      </div>
    );
  },
);
