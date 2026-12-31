import type { GridDetail } from "@/lib/grids/grid-types";
import { AddFilesDialog } from "./AddFilesDialog";
import { AddQuestionDialog } from "./AddQuestionDialog";
import { EditQuestionDialog } from "./EditQuestionDialog";
import type { GridWorkspaceProps } from "./GridWorkspace";
import { SaveQuestionSetDialog } from "./SaveQuestionSetDialog";

type AddFilesSectionProps = {
  gridState: GridWorkspaceProps["gridState"];
  grid: GridDetail;
  gridCommands: GridWorkspaceProps["gridCommands"];
  existingArtifactIds: Set<string>;
};
function AddFilesSection({ gridState, grid, gridCommands, existingArtifactIds }: AddFilesSectionProps) {
  const { addFilesOpen, setAddFilesOpen } = gridState;
  const { pickedArtifacts, setPickedArtifacts, filesReload, setFilesReload, gridEdits } = gridCommands;
  const { addingFiles, handleConfirmAddFiles } = gridEdits;
  return (
    <AddFilesDialog
      addFilesOpen={addFilesOpen}
      setAddFilesOpen={setAddFilesOpen}
      grid={grid}
      pickedArtifacts={pickedArtifacts}
      setPickedArtifacts={setPickedArtifacts}
      addingFiles={addingFiles}
      handleConfirmAddFiles={handleConfirmAddFiles}
      filesReload={filesReload}
      setFilesReload={setFilesReload}
      existingArtifactIds={existingArtifactIds}
    />
  );
}
type GridDialogsProps = {
  gridState: GridWorkspaceProps["gridState"];
  grid: GridDetail;
  gridCommands: GridWorkspaceProps["gridCommands"];
  existingArtifactIds: Set<string>;
};

export function GridDialogs({ gridState, grid, gridCommands, existingArtifactIds }: GridDialogsProps) {
  const { saveSetOpen, setSaveSetOpen, addColOpen, setAddColOpen, editCol, setEditCol, columns } = gridState;
  const { gridEdits, gridRemovals, questionSets } = gridCommands;
  const { savingCol, handleSaveEditCol } = gridEdits;
  return (
    <>
      <AddFilesSection
        gridState={gridState}
        grid={grid}
        gridCommands={gridCommands}
        existingArtifactIds={existingArtifactIds}
      />

      <AddQuestionDialog
        addColOpen={addColOpen}
        setAddColOpen={setAddColOpen}
        gridEdits={gridEdits}
        questionSets={questionSets}
      />

      <EditQuestionDialog
        editCol={editCol}
        setEditCol={setEditCol}
        savingCol={savingCol}
        handleSaveEditCol={handleSaveEditCol}
      />

      <SaveQuestionSetDialog
        saveSetOpen={saveSetOpen}
        setSaveSetOpen={setSaveSetOpen}
        grid={grid}
        columns={columns}
        gridRemovals={gridRemovals}
      />
    </>
  );
}
