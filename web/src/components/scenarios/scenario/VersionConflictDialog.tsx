import { Button } from "@/components/ui/Button";
import type { ScenarioVersionConflict } from "@/lib/calculators/scenario-types";
import { dateTime } from "@/lib/format/times";
import { AlertTriangle, Calculator } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ScDialog } from "../shared/ScDialog";
import { useScenarioSave } from "./hooks/useScenarioSave";
import type { PendingSave } from "./scenario-types";

type VersionConflictDialogProps = {
  versionConflict: { conflict: ScenarioVersionConflict; pending: PendingSave } | null;
  setVersionConflict: Dispatch<
    SetStateAction<{ conflict: ScenarioVersionConflict; pending: PendingSave } | null>
  >;
  scenarioSave: ReturnType<typeof useScenarioSave>;
  executeSave: (pending: PendingSave, overwriteNewer?: boolean) => Promise<void>;
};
export function VersionConflictDialog({
  versionConflict,
  setVersionConflict,
  scenarioSave,
  executeSave,
}: VersionConflictDialogProps) {
  const { saving, openingConflictVersion, handleOpenConflictVersion } = scenarioSave;

  return (
    <ScDialog
      open={Boolean(versionConflict)}
      onClose={() => setVersionConflict(null)}
      title="Newer version saved"
      ariaLabel="Newer calculator version exists"
      testId="scenario-version-conflict-dialog"
      widthClass="max-w-[460px]"
      icon={<AlertTriangle size={16} className="text-[var(--warn-ink)]" />}
    >
      {versionConflict && (
        <>
          <p className="mt-2.5 text-[13.5px] leading-normal text-[var(--text)]">
            {versionConflict.conflict.message}
          </p>
          {versionConflict.conflict.saved_at && (
            <p className="lbl mt-1">Saved {dateTime(versionConflict.conflict.saved_at)}</p>
          )}
          <p className="lbl mt-2 leading-[1.45]">
            Your adjustments are still on screen. You can open version {versionConflict.conflict.version} to
            review it, or save your version on top as version {versionConflict.conflict.version + 1}.
          </p>
          <div className="flex justify-end gap-2 mt-4 flex-wrap">
            <Button
              variant="ghost"
              disabled={saving || openingConflictVersion}
              onClick={() => setVersionConflict(null)}
            >
              Keep editing
            </Button>
            <Button
              variant="outline"
              disabled={saving || openingConflictVersion}
              onClick={() => void handleOpenConflictVersion()}
            >
              {openingConflictVersion ? "Opening…" : `Open version ${versionConflict.conflict.version}`}
            </Button>
            <Button
              variant="accent"
              disabled={saving || openingConflictVersion}
              onClick={() => void executeSave(versionConflict.pending, true)}
            >
              <Calculator size={13} />
              {saving ? "Saving…" : `Save mine as version ${versionConflict.conflict.version + 1}`}
            </Button>
          </div>
        </>
      )}
    </ScDialog>
  );
}
