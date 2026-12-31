import type { SaveErrorNoticeProps } from "./office-viewer-types";

export function SaveErrorNotice({ saveError, setSaveError }: SaveErrorNoticeProps) {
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
