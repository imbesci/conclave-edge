import { Button } from "@/components/ui/Button";
import type { GridDetail } from "@/lib/grids/grid-types";
import type { Dispatch, SetStateAction } from "react";
import { BulkUploader } from "../files/BulkUploader";
import { RoomFilePicker } from "../files/RoomFilePicker";
import { GridDialog } from "../shared/GridDialog";

type AddFilesDialogProps = {
  addFilesOpen: boolean;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  pickedArtifacts: string[];
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  addingFiles: boolean;
  handleConfirmAddFiles: () => Promise<void>;
  filesReload: number;
  setFilesReload: Dispatch<SetStateAction<number>>;
  existingArtifactIds: Set<string>;
};
export function AddFilesDialog({
  addFilesOpen,
  setAddFilesOpen,
  grid,
  pickedArtifacts,
  setPickedArtifacts,
  addingFiles,
  handleConfirmAddFiles,
  filesReload,
  setFilesReload,
  existingArtifactIds,
}: AddFilesDialogProps) {
  return (
    <GridDialog
      open={addFilesOpen}
      onClose={() => setAddFilesOpen(false)}
      title={`Add files to ${grid.title}`}
      ariaLabel="Add files to grid"
      footer={
        <>
          <span className="lbl">
            {pickedArtifacts.length} file{pickedArtifacts.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setAddFilesOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="accent"
              disabled={!pickedArtifacts.length || addingFiles}
              onClick={() => void handleConfirmAddFiles()}
            >
              {addingFiles ? "Adding…" : "Add to grid"}
            </Button>
          </div>
        </>
      }
    >
      <BulkUploader
        spaceId={grid.space_id}
        onArtifactsAdded={(ids) => {
          setPickedArtifacts((prev) => [...new Set([...prev, ...ids])]);
          setFilesReload((n) => n + 1);
        }}
      />
      <RoomFilePicker
        spaceId={grid.space_id}
        heading="Room files not yet in this grid"
        selected={pickedArtifacts}
        onChange={setPickedArtifacts}
        exclude={existingArtifactIds}
        emptyText={`Every usable file in ${grid.space_name} is already in this grid. Upload more above.`}
        reloadKey={filesReload}
      />
    </GridDialog>
  );
}
