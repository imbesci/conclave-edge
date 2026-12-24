import { Pencil, RefreshCw, Save } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

import { api, type Artifact } from "@/lib/api";
import { useTheme } from "@/lib/theme";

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

type OfficeViewerProps = {
  spaceId: string;
  artifactId: string;
  fileName: string;
  kind: OfficeKind;
  version?: number;
  onSaved: (created: Artifact) => void;
};

export const OfficeViewer = forwardRef<OfficeViewerHandle, OfficeViewerProps>(
  function OfficeViewer({ spaceId, artifactId, fileName, kind, version = 1, onSaved }, ref) {
    const { isDark } = useTheme();
    const mountRef = useRef<HTMLDivElement>(null);
    const handleRef = useRef<MountedHandle | undefined>(undefined);
    const unsubRef = useRef<(() => void) | undefined>(undefined);
    const mountSeqRef = useRef(0);
    const dirtyRef = useRef(false);

    const [loading, setLoading] = useState(true);
    const [initError, setInitError] = useState<string | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [editMode, setEditMode] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saveNote, setSaveNote] = useState("");
    const [saveStatus, setSaveStatus] = useState<string | null>(null);

    const updateDirty = (val: boolean) => {
      dirtyRef.current = val;
      setDirty(val);
    };

    useImperativeHandle(ref, () => ({
      hasUnsavedChanges: () => dirtyRef.current,
    }));

    useEffect(() => {
      const onBeforeUnload = (e: BeforeUnloadEvent) => {
        if (dirtyRef.current) {
          e.preventDefault();
          e.returnValue = "";
        }
      };
      window.addEventListener("beforeunload", onBeforeUnload);
      return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, []);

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
      setInitError(null);
      setSaveError(null);
      setEditMode(false);
      updateDirty(false);
      setSaveStatus(null);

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
            });
            let baseHistRev: number | null = null;
            unsubRef.current = viewer.subscribe(() => {
              if (mountSeqRef.current !== seq) return;
              const ctrl = viewer.getController();
              if (ctrl && !ctrl.isLoading) {
                if (baseHistRev === null) {
                  baseHistRev = ctrl.historyRevision;
                } else {
                  updateDirty(ctrl.canUndo || ctrl.historyRevision !== baseHistRev);
                }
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
            unsubRef.current = viewer.subscribe(() => {
              if (mountSeqRef.current !== seq) return;
              const ctrl = viewer.getController();
              if (ctrl && !ctrl.isLoading) {
                if (baseRev === null) {
                  baseRev = ctrl.revision;
                } else {
                  updateDirty(ctrl.revision !== baseRev);
                }
              }
            });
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
            });
            handleRef.current = {
              kind,
              destroy: () => viewer.destroy(),
            };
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
      // Note: intentionally NOT depending on `isDark` so toggling theme does not reload & wipe unsaved edits.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [artifactId, kind, fileName]);

    const toggleEditMode = () => {
      const next = !editMode;
      if (!next && kind === "xlsx" && dirtyRef.current) {
        if (
          !window.confirm(
            "Turning off live editing reloads the spreadsheet and discards your unsaved edits. Discard changes?",
          )
        ) {
          return;
        }
        updateDirty(false);
      }
      setEditMode(next);
      setSaveStatus(null);
      setSaveError(null);
      handleRef.current?.setEditable?.(next);
    };

    const saveNewVersion = async () => {
      if (!handleRef.current?.exportBytes || saving) return;
      setSaving(true);
      setSaveError(null);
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
        );
        setSaveNote("");
        updateDirty(false);
        setSaveStatus(`Saved as v${created.version ?? version + 1}.`);
        setEditMode(false);
        onSaved(created);
      } catch (err) {
        setSaveError((err as Error).message || "Could not save new version.");
      } finally {
        mountRef.current?.toggleAttribute("inert", false);
        setSaving(false);
      }
    };

    return (
      <div className="office-wrap">
        <div className="office-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span
              className="lbl truncate"
              style={{ fontWeight: 600, color: "var(--text)", fontSize: 12.5, minWidth: 0, flex: "1 1 120px", maxWidth: "100%" }}
              title={fileName}
            >
              {fileName}
            </span>
            {(kind === "docx" || kind === "xlsx") && (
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
                  onClick={() => void saveNewVersion()}
                >
                  <Save size={13} />
                  {saving ? "Saving…" : `Save as v${(version || 1) + 1}`}
                </button>
              </>
            )}
          </div>
        </div>

        {saveStatus && (
          <div className="safe-note" style={{ margin: "8px 10px 0" }}>
            {saveStatus}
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
          className={`office-canvas kind-${kind}`}
          style={{ display: initError ? "none" : kind === "pptx" ? "flex" : "block" }}
        />
      </div>
    );
  },
);
