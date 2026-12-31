import type { PreviewProblemNoticeProps } from "./office-viewer-types";

export function PreviewProblemNotice({ fileName, initError }: PreviewProblemNoticeProps) {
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
