import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import type { DiagramDetail } from "@/lib/diagrams/diagram-types";
import type { Dispatch, SetStateAction } from "react";
import { Modal } from "@/components/ui/Modal";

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
    <Modal
      open
      onOpenChange={(next) => {
        if (!saving) setSaveOpen(next);
      }}
      size="sm"
      title={`Save diagram as v${detail.version + 1}`}
      onSubmit={(e) => {
        e.preventDefault();
        void handleSaveVersion(false);
      }}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={() => setSaveOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : `Save v${detail.version + 1}`}
          </Button>
        </>
      }
    >
      <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">
        Saves an immutable version snapshot to {detail.space_name} with full provenance and version history.
      </p>
      <label className="flex flex-col gap-1.5 text-[12.5px] font-medium">
        <span>Version note (optional)</span>
        <Input
          value={saveNote}
          onChange={(e) => setSaveNote(e.target.value)}
          placeholder="e.g. Added Redis cache and failover path"
          autoFocus
        />
      </label>
      <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-foreground">
        <input type="checkbox" checked={postToRoom} onChange={(e) => setPostToRoom(e.target.checked)} />
        Post updated diagram card to space feed
      </label>
    </Modal>
  );
}
