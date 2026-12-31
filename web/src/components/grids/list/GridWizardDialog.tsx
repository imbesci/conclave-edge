import { Button } from "@/components/ui/Button";
import type { QuestionSet } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { Plus, Check } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { BulkUploader } from "../files/BulkUploader";
import { QuestionListBuilder } from "../questions/QuestionListBuilder";
import { RoomFilePicker } from "../files/RoomFilePicker";
import { GridDialog } from "../shared/GridDialog";
import { GRID_INPUT } from "../shared/grid-styles";
import { useGridWizard } from "./useGridWizard";
import type { Space, Person } from "@/lib/api";
import { WizardFilesStep } from "./WizardFilesStep";
import { WizardFooter } from "./WizardFooter";

type WizardStepsProps = {
  wizardStep: 2 | 1 | 3;
  setWizardStep: Dispatch<SetStateAction<2 | 1 | 3>>;
  chosenSpaceId: string;
};
export function WizardSteps({ wizardStep, setWizardStep, chosenSpaceId }: WizardStepsProps) {
  return (
    <div className="flex items-center gap-2 flex-wrap mt-2">
      {(
        [
          [1, "1. Choose space"],
          [2, "2. Load files"],
          [3, "3. Questions"],
        ] as const
      ).map(([n, label]) => (
        <button
          key={n}
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 text-[12.5px] px-2.5 py-1 rounded-full border cursor-pointer",
            wizardStep === n
              ? "border-[var(--brand-accent)] bg-[var(--accent-bg)] text-[var(--accent-ink)] font-semibold"
              : wizardStep > n
                ? "border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok-ink)]"
                : "border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted-text)]",
          )}
          disabled={n > 1 && !chosenSpaceId}
          onClick={() => setWizardStep(n)}
        >
          {wizardStep > n && <Check size={12} />}
          {label}
        </button>
      ))}
    </div>
  );
}
type WizardUploaderProps = {
  chosenSpaceId: string;
  selectedFileIds: string[];
  setSelectedFileIds: Dispatch<SetStateAction<string[]>>;
  filesReload: number;
  setFilesReload: Dispatch<SetStateAction<number>>;
};
export function WizardUploader({
  chosenSpaceId,
  selectedFileIds,
  setSelectedFileIds,
  filesReload,
  setFilesReload,
}: WizardUploaderProps) {
  return (
    <>
      <BulkUploader
        spaceId={chosenSpaceId}
        onArtifactsAdded={(ids) => {
          setSelectedFileIds((prev) => [...new Set([...prev, ...ids])]);
          setFilesReload((n) => n + 1);
        }}
      />
      <RoomFilePicker
        spaceId={chosenSpaceId}
        heading="Files in this room"
        selected={selectedFileIds}
        onChange={setSelectedFileIds}
        emptyText="No files in this room yet. Drop files above to start."
        reloadKey={filesReload}
      />
    </>
  );
}
type WizardQuestionsStepProps = {
  sets: QuestionSet[];
  gridWizard: ReturnType<typeof useGridWizard>;
};
export function WizardQuestionsStep({ sets, gridWizard }: WizardQuestionsStepProps) {
  const { gridTitle, setGridTitle, wizardQuestions, setWizardQuestions, applyQuestionSetToWizard } =
    gridWizard;

  return (
    <>
      <div>
        <label className="lbl block mb-1">Review grid title</label>
        <input
          className={GRID_INPUT}
          value={gridTitle}
          maxLength={160}
          placeholder="e.g. Credit agreements — Q4 diligence"
          onChange={(e) => setGridTitle(e.target.value)}
        />
      </div>
      <div>
        <div className="lbl mb-1.5">Load a starter or saved question set</div>
        <div className="flex gap-1.5 flex-wrap">
          {sets.map((s) => (
            <Button key={s.set_id} size="sm" variant="outline" onClick={() => applyQuestionSetToWizard(s)}>
              <Plus size={12} /> {s.name} ({s.questions.length})
            </Button>
          ))}
        </div>
      </div>
      <div>
        <div className="text-[13px] font-semibold mb-1.5">Questions ({wizardQuestions.length} / 40)</div>
        <QuestionListBuilder questions={wizardQuestions} onChange={setWizardQuestions} />
      </div>
    </>
  );
}
type GridWizardDialogProps = {
  activeSpaces: Space[];
  sets: QuestionSet[];
  peopleList: Person[];
  wizardOpen: boolean;
  setWizardOpen: Dispatch<SetStateAction<boolean>>;
  roomMode: "existing" | "new";
  setRoomMode: Dispatch<SetStateAction<"existing" | "new">>;
  memberSearch: string;
  setMemberSearch: Dispatch<SetStateAction<string>>;
  selectedFileIds: string[];
  setSelectedFileIds: Dispatch<SetStateAction<string[]>>;
  wizardStep: 2 | 1 | 3;
  setWizardStep: Dispatch<SetStateAction<2 | 1 | 3>>;
  chosenSpaceId: string;
  setChosenSpaceId: Dispatch<SetStateAction<string>>;
  newRoomName: string;
  setNewRoomName: Dispatch<SetStateAction<string>>;
  newRoomMembers: string[];
  setNewRoomMembers: Dispatch<SetStateAction<string[]>>;
  gridWizard: ReturnType<typeof useGridWizard>;
  creatingGrid: boolean;
  handleCreateGrid: () => Promise<void>;
  filesReload: number;
  setFilesReload: Dispatch<SetStateAction<number>>;
};
export function GridWizardDialog({
  activeSpaces,
  sets,
  peopleList,
  wizardOpen,
  setWizardOpen,
  roomMode,
  setRoomMode,
  memberSearch,
  setMemberSearch,
  selectedFileIds,
  setSelectedFileIds,
  wizardStep,
  setWizardStep,
  chosenSpaceId,
  setChosenSpaceId,
  newRoomName,
  setNewRoomName,
  newRoomMembers,
  setNewRoomMembers,
  gridWizard,
  creatingGrid,
  handleCreateGrid,
  filesReload,
  setFilesReload,
}: GridWizardDialogProps) {
  return (
    <GridDialog
      open={wizardOpen}
      onClose={() => setWizardOpen(false)}
      title="New data room"
      ariaLabel="New data room"
      headerExtra={
        <WizardSteps wizardStep={wizardStep} setWizardStep={setWizardStep} chosenSpaceId={chosenSpaceId} />
      }
      footer={
        <WizardFooter
          wizardStep={wizardStep}
          setWizardStep={setWizardStep}
          selectedFileIds={selectedFileIds}
          gridWizard={gridWizard}
          creatingGrid={creatingGrid}
          handleCreateGrid={handleCreateGrid}
        />
      }
    >
      {wizardStep === 1 && (
        <WizardFilesStep
          activeSpaces={activeSpaces}
          roomMode={roomMode}
          setRoomMode={setRoomMode}
          memberSearch={memberSearch}
          setMemberSearch={setMemberSearch}
          peopleList={peopleList}
          chosenSpaceId={chosenSpaceId}
          setChosenSpaceId={setChosenSpaceId}
          newRoomName={newRoomName}
          setNewRoomName={setNewRoomName}
          newRoomMembers={newRoomMembers}
          setNewRoomMembers={setNewRoomMembers}
        />
      )}

      {wizardStep === 2 && chosenSpaceId && (
        <WizardUploader
          chosenSpaceId={chosenSpaceId}
          selectedFileIds={selectedFileIds}
          setSelectedFileIds={setSelectedFileIds}
          filesReload={filesReload}
          setFilesReload={setFilesReload}
        />
      )}

      {wizardStep === 3 && <WizardQuestionsStep sets={sets} gridWizard={gridWizard} />}
    </GridDialog>
  );
}
