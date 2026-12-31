import { Button } from "@/components/ui/Button";
import type { SaveBarProps } from "./platform-types";

export function SaveBar({
  changedNames,
  reason,
  setReason,
  discard,
  savingConfig,
  savePlatformConfig,
}: SaveBarProps) {
  return (
    <div className="save-bar" role="region" aria-label="Unsaved changes">
      <span className="save-bar-text" title={changedNames.join(", ")}>
        <strong>Not saved yet:</strong> {changedNames.join(", ")}
      </span>
      <input
        aria-label="Why (optional)"
        value={reason}
        maxLength={500}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Why? (optional)"
      />
      <span className="flex gap-2">
        <Button variant="outline" disabled={savingConfig} onClick={discard}>
          Discard
        </Button>
        <Button variant="accent" disabled={savingConfig} onClick={() => void savePlatformConfig()}>
          {savingConfig ? "Saving…" : "Save changes"}
        </Button>
      </span>
    </div>
  );
}
