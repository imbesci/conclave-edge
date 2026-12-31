import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { Division, DivisionChoices } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { AdmissionPicker, PickList, PickField } from "../pickers/AdmissionPicker";
import { AdminField } from "../shared/AdminFields";
import { ReadingRule } from "./ReadingRule";
import { useDivisionActions } from "./useDivisionActions";

type NewSpaceModalProps = {
  createSpaceDiv: Division | null;
  setCreateSpaceDiv: Dispatch<SetStateAction<Division | null>>;
  pick: DivisionChoices | null;
  roomGroups: (
    | {
        group_id: string;
        display_name: string;
        people: number;
        also_in: string[];
        known: boolean;
        rooms: string[];
      }
    | { group_id: string; display_name: string }
  )[];
  roomStrictOnly: boolean;
  divisionActions: ReturnType<typeof useDivisionActions>;
};
export function NewSpaceModal({
  createSpaceDiv,
  setCreateSpaceDiv,
  pick,
  roomGroups,
  roomStrictOnly,
  divisionActions,
}: NewSpaceModalProps) {
  const { spaceForm, setSpaceForm, creatingSpace, submitCreateSpace } = divisionActions;

  return (
    <Modal
      open={Boolean(createSpaceDiv)}
      onOpenChange={(v) => !v && setCreateSpaceDiv(null)}
      title={`New room in ${createSpaceDiv?.display_name ?? ""}`}
      ariaLabel="Create division space"
      formId="create-div-space-form"
      onSubmit={(e) => void submitCreateSpace(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setCreateSpaceDiv(null)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={creatingSpace}>
            {creatingSpace ? "Creating…" : "Create room"}
          </Button>
        </>
      }
    >
      <AdminField label="Name">
        <input
          required
          value={spaceForm.name}
          onChange={(e) => setSpaceForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="Credit special situations"
        />
      </AdminField>
      <AdmissionPicker
        rule={spaceForm.admission}
        groups={roomGroups}
        onChange={(admission) => setSpaceForm((f) => ({ ...f, admission }))}
      />
      <ReadingRule
        value={spaceForm.label_mode}
        onChange={(label_mode) => setSpaceForm((f) => ({ ...f, label_mode }))}
        strictOnly={roomStrictOnly}
      />
      {Boolean(pick?.barriers.length) && (
        <PickField label="Information barriers" hint="Leave all of them unticked to use your own.">
          <PickList
            label="Information barriers"
            options={pick!.barriers.map((b) => ({ id: b, label: b }))}
            value={spaceForm.barriers}
            onChange={(barriers) => setSpaceForm((f) => ({ ...f, barriers }))}
          />
        </PickField>
      )}
    </Modal>
  );
}
