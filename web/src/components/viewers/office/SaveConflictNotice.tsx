import type { SaveConflictNoticeProps } from "./office-viewer-types";

export function SaveConflictNotice({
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
