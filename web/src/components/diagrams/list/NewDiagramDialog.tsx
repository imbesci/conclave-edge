import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import type { Space } from "@/lib/api";
import type { DiagramTemplate } from "@/lib/diagrams/diagram-types";
import type { Dispatch, SetStateAction } from "react";
import { Modal } from "@/components/ui/Modal";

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
    <Modal
      open
      onOpenChange={(next) => {
        if (!creating) setModalOpen(next);
      }}
      size="sm"
      title="New collaborative diagram"
      onSubmit={(e) => void handleCreateCustom(e)}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={() => setModalOpen(false)} disabled={creating}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={creating}>
            {creating ? "Creating…" : "Create diagram"}
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-1.5 text-[12.5px] font-medium">
        <span>Title</span>
        <Input
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="e.g. Q3 Deal Structure or Payment Architecture"
          autoFocus
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[12.5px] font-medium">
        <span>Space</span>
        <select
          className="version-select !max-w-none w-full"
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
      <label className="flex flex-col gap-1.5 text-[12.5px] font-medium">
        <span>Template</span>
        <select
          className="version-select !max-w-none w-full"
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
    </Modal>
  );
}
