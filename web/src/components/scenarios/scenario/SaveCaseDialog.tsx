import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import type { ScenarioDetail, ScenarioVersionConflict } from "@/lib/calculators/scenario-types";
import { Calculator } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ScDialog } from "../shared/ScDialog";
import { ScBanner } from "../shared/ScBanner";
import { ScField } from "../shared/ScField";
import type { PendingSave } from "./scenario-types";

type SaveCaseDialogProps = {
  detail: ScenarioDetail;
  saveModalMode: "base" | "closed" | "case";
  setSaveModalMode: Dispatch<SetStateAction<"base" | "closed" | "case">>;
  versionConflict: { conflict: ScenarioVersionConflict; pending: PendingSave } | null;
  caseName: string;
  setCaseName: Dispatch<SetStateAction<string>>;
  saveNote: string;
  setSaveNote: Dispatch<SetStateAction<string>>;
  postToRoom: boolean;
  setPostToRoom: Dispatch<SetStateAction<boolean>>;
  saving: boolean;
  handleSaveVersion: () => Promise<undefined>;
  isOlderVersion: boolean;
};
export function SaveCaseDialog({
  detail,
  saveModalMode,
  setSaveModalMode,
  versionConflict,
  caseName,
  setCaseName,
  saveNote,
  setSaveNote,
  postToRoom,
  setPostToRoom,
  saving,
  handleSaveVersion,
  isOlderVersion,
}: SaveCaseDialogProps) {
  return (
    <ScDialog
      open={saveModalMode !== "closed" && !versionConflict}
      onClose={() => setSaveModalMode("closed")}
      title={saveModalMode === "case" ? "Save named case" : "Save as new starting values"}
      ariaLabel={saveModalMode === "case" ? "Save named case" : "Save starting values"}
      widthClass="max-w-[440px]"
    >
      <p className="lbl mt-1.5">
        {saveModalMode === "case"
          ? "Creates a new version of this calculator with your current slider positions saved as a named case everyone in the room can compare."
          : "Creates a new version of this calculator using your current slider values as the default base case."}
      </p>
      {isOlderVersion && (
        <ScBanner tone="warn" className="mt-2.5">
          <span>You are saving from an earlier version (v{detail.version}).</span>
        </ScBanner>
      )}
      <div className="flex flex-col gap-3 mt-3">
        {saveModalMode === "case" && (
          <ScField label="Case name" htmlFor="sc-case-name">
            <Input
              id="sc-case-name"
              autoFocus
              value={caseName}
              onChange={(e) => setCaseName(e.target.value)}
              placeholder="e.g. Downside, Upside, Committee stress"
              maxLength={60}
            />
          </ScField>
        )}
        <ScField label="Note (optional)" htmlFor="sc-save-note">
          <Input
            id="sc-save-note"
            value={saveNote}
            onChange={(e) => setSaveNote(e.target.value)}
            placeholder="Short rationale recorded with this version"
            maxLength={300}
          />
        </ScField>
        <label className="lbl inline-flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={postToRoom} onChange={(e) => setPostToRoom(e.target.checked)} />
          Post a summary card in {detail.space_name}
        </label>
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="ghost" onClick={() => setSaveModalMode("closed")}>
          Cancel
        </Button>
        <Button variant="accent" disabled={saving} onClick={() => void handleSaveVersion()}>
          <Calculator size={13} />
          {saving
            ? "Saving…"
            : isOlderVersion
              ? `Save from v${detail.version}`
              : `Save v${detail.version + 1}`}
        </Button>
      </div>
    </ScDialog>
  );
}
