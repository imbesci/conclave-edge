import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import type { DiagramDetail } from "@/lib/diagrams/diagram-types";
import type { Dispatch, SetStateAction } from "react";
import { DG_MODAL_BACKDROP, DG_MODAL_BOX } from "../card/diagram-constants";

type SaveDiagramDialogProps = {
  detail: DiagramDetail;
  setSaveOpen: Dispatch<SetStateAction<boolean>>;
  saveNote: string;
  setSaveNote: Dispatch<SetStateAction<string>>;
  postToRoom: boolean;
  setPostToRoom: Dispatch<SetStateAction<boolean>>;
  saving: boolean;
  handleSaveVersion: (overwriteNewer?: boolean) => Promise<void>;
};
export function SaveDiagramDialog({
  detail,
  setSaveOpen,
  saveNote,
  setSaveNote,
  postToRoom,
  setPostToRoom,
  saving,
  handleSaveVersion,
}: SaveDiagramDialogProps) {
  return (
    <div className={DG_MODAL_BACKDROP} onClick={() => !saving && setSaveOpen(false)}>
      <form
        className={DG_MODAL_BOX}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSaveVersion(false);
        }}
      >
        <strong className="text-[15.5px]">Save diagram as v{detail.version + 1}</strong>
        <div className="lbl text-[12.5px]">
          Saves an immutable version snapshot to {detail.space_name} with full provenance and version history.
        </div>
        <label className="flex flex-col gap-[5px] text-[12.5px]">
          <span>Version note (optional)</span>
          <Input
            value={saveNote}
            onChange={(e) => setSaveNote(e.target.value)}
            placeholder="e.g. Added Redis cache and failover path"
            autoFocus
          />
        </label>
        <label className="flex items-center gap-[7px] text-[12.5px]">
          <input type="checkbox" checked={postToRoom} onChange={(e) => setPostToRoom(e.target.checked)} />
          Post updated diagram card to room feed
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setSaveOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : `Save v${detail.version + 1}`}
          </Button>
        </div>
      </form>
    </div>
  );
}
