import { Button } from "@/components/ui/Button";
import type { Dispatch, SetStateAction } from "react";
import { useGridWizard } from "./useGridWizard";

type WizardFooterProps = {
  wizardStep: 2 | 1 | 3;
  setWizardStep: Dispatch<SetStateAction<2 | 1 | 3>>;
  selectedFileIds: string[];
  gridWizard: ReturnType<typeof useGridWizard>;
  creatingGrid: boolean;
  handleCreateGrid: () => Promise<void>;
};

export function WizardFooter({
  wizardStep,
  setWizardStep,
  selectedFileIds,
  gridWizard,
  creatingGrid,
  handleCreateGrid,
}: WizardFooterProps) {
  const { gridTitle, wizardQuestions, creatingRoom, handleWizardStep1Next } = gridWizard;

  return (
    <>
      <div className="lbl">
        {wizardStep === 2 &&
          "Files still reading in the background can be added now — answers begin as each finishes."}
        {wizardStep === 3 &&
          `${selectedFileIds.length} file${selectedFileIds.length === 1 ? "" : "s"} · ${wizardQuestions.length} question${wizardQuestions.length === 1 ? "" : "s"}`}
      </div>
      <div className="flex gap-2">
        {wizardStep > 1 && (
          <Button variant="ghost" onClick={() => setWizardStep((wizardStep - 1) as 1 | 2)}>
            Back
          </Button>
        )}
        {wizardStep === 1 && (
          <Button variant="accent" disabled={creatingRoom} onClick={() => void handleWizardStep1Next()}>
            {creatingRoom ? "Creating room…" : "Continue"}
          </Button>
        )}
        {wizardStep === 2 && (
          <Button variant="accent" onClick={() => setWizardStep(3)}>
            Choose questions
          </Button>
        )}
        {wizardStep === 3 && (
          <Button
            variant="accent"
            disabled={creatingGrid || !gridTitle.trim() || wizardQuestions.length === 0}
            onClick={() => void handleCreateGrid()}
          >
            {creatingGrid ? "Starting grid…" : "Start review grid"}
          </Button>
        )}
      </div>
    </>
  );
}
