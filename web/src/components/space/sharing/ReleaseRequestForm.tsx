import { Button } from "@/components/ui/Button";
import type { Dispatch, SetStateAction } from "react";
import { useShareRequest } from "./useShareRequest";

type ReleaseRequestFormProps = {
  redactedText: string;
  setRedactedText: Dispatch<SetStateAction<string>>;
  shareRequest: ReturnType<typeof useShareRequest>;
};
export function ReleaseRequestForm({ redactedText, setRedactedText, shareRequest }: ReleaseRequestFormProps) {
  const { justification, setJustification, requestingRelease, handleRequestRelease } = shareRequest;

  return (
    <form
      onSubmit={(e) => void handleRequestRelease(e)}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: 12,
        borderRadius: 10,
        border: "1px solid var(--warn-line)",
        background: "var(--warn-bg)",
      }}
    >
      <div style={{ fontWeight: 600, fontSize: 13, color: "var(--warn-ink)" }}>
        Request Compliance Redacted Release
      </div>
      <div className="lbl">
        Edit out restricted information below. Compliance will review original vs. redacted text before
        releasing it.
      </div>
      <label className="lbl" htmlFor="share-redacted-text">
        Redacted text
      </label>
      <textarea
        id="share-redacted-text"
        className="field-area"
        rows={5}
        required
        value={redactedText}
        onChange={(e) => setRedactedText(e.target.value)}
        style={{
          borderRadius: 6,
          border: "1px solid var(--input)",
          background: "var(--card)",
          color: "var(--text)",
          padding: "8px 10px",
          fontSize: 12.5,
          fontFamily: "inherit",
        }}
      />
      <label className="lbl" htmlFor="share-justification">
        Business justification
      </label>
      <input
        id="share-justification"
        required
        value={justification}
        onChange={(e) => setJustification(e.target.value)}
        placeholder="Why does the target space need this summary?"
        style={{
          height: 34,
          borderRadius: 6,
          border: "1px solid var(--input)",
          background: "var(--card)",
          color: "var(--text)",
          padding: "0 10px",
          fontSize: 12.5,
        }}
      />
      <Button
        type="submit"
        size="sm"
        variant="default"
        disabled={!redactedText.trim() || !justification.trim() || requestingRelease}
      >
        {requestingRelease ? "Submitting…" : "Submit to Compliance"}
      </Button>
    </form>
  );
}
