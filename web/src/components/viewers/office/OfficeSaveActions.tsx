import { Minus, Plus, Save } from "lucide-react";
import type { RefObject } from "react";
import { useOfficeSave } from "./hooks/useOfficeSave";
import type { OfficeKind, MountedHandle } from "./office-viewer-types";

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

export function OfficeSaveActions({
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
