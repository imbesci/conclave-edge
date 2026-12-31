import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import type { Space } from "@/lib/api";
import type { DiagramTemplate } from "@/lib/diagrams/diagram-types";
import type { Dispatch, SetStateAction } from "react";
import { DG_MODAL_BACKDROP, DG_MODAL_BOX } from "../card/diagram-constants";

type NewDiagramDialogProps = {
  memberSpaces: Space[];
  defaultSpaceId: string;
  newSpaceId: string;
  setNewSpaceId: Dispatch<SetStateAction<string>>;
  templates: DiagramTemplate[];
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  newTitle: string;
  setNewTitle: Dispatch<SetStateAction<string>>;
  newTemplateId: string;
  setNewTemplateId: Dispatch<SetStateAction<string>>;
  creating: boolean;
  handleCreateCustom: (e: React.FormEvent) => Promise<void>;
};
export function NewDiagramDialog({
  memberSpaces,
  defaultSpaceId,
  newSpaceId,
  setNewSpaceId,
  templates,
  setModalOpen,
  newTitle,
  setNewTitle,
  newTemplateId,
  setNewTemplateId,
  creating,
  handleCreateCustom,
}: NewDiagramDialogProps) {
  return (
    <div className={DG_MODAL_BACKDROP} onClick={() => !creating && setModalOpen(false)}>
      <form
        className={DG_MODAL_BOX}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void handleCreateCustom(e)}
      >
        <div className="flex items-center justify-between">
          <strong className="text-[15.5px]">New collaborative diagram</strong>
          <Button type="button" size="sm" variant="ghost" onClick={() => setModalOpen(false)}>
            Close
          </Button>
        </div>
        <label className="flex flex-col gap-[5px] text-[12.5px]">
          <span>Title</span>
          <Input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="e.g. Q3 Deal Structure or Payment Architecture"
            autoFocus
          />
        </label>
        <label className="flex flex-col gap-[5px] text-[12.5px]">
          <span>Room</span>
          <select
            className="version-select"
            value={newSpaceId || defaultSpaceId}
            onChange={(e) => setNewSpaceId(e.target.value)}
          >
            {memberSpaces.map((sp) => (
              <option key={sp.space_id} value={sp.space_id}>
                {sp.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-[5px] text-[12.5px]">
          <span>Template</span>
          <select
            className="version-select"
            value={newTemplateId}
            onChange={(e) => setNewTemplateId(e.target.value)}
          >
            {templates.map((t) => (
              <option key={t.template_id} value={t.template_id}>
                {t.title} ({t.category})
              </option>
            ))}
          </select>
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setModalOpen(false)} disabled={creating}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={creating}>
            {creating ? "Creating…" : "Create diagram"}
          </Button>
        </div>
      </form>
    </div>
  );
}
