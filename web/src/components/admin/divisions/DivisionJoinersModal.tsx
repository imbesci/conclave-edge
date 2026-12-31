import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { Space } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { useAdmissionPreview } from "./useAdmissionPreview";
import { AdmissionPicker } from "../pickers/AdmissionPicker";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";
import { people } from "./divisions-helpers";
import type { Mode } from "./divisions-types";
import { ReadingRule } from "./ReadingRule";

type DivisionJoinersModalProps = {
  admSpace: Space | null;
  setAdmSpace: Dispatch<SetStateAction<Space | null>>;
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
  adm: { rule: string[][]; mode: Mode };
  setAdm: Dispatch<SetStateAction<{ rule: string[][]; mode: Mode }>>;
  admissionPreview: ReturnType<typeof useAdmissionPreview>;
};
export function DivisionJoinersModal({
  admSpace,
  setAdmSpace,
  roomGroups,
  roomStrictOnly,
  adm,
  setAdm,
  admissionPreview,
}: DivisionJoinersModalProps) {
  const { admPreview, setAdmPreview, admBusy, runAdmission } = admissionPreview;

  return (
    <Modal
      open={Boolean(admSpace)}
      onOpenChange={(v) => !v && setAdmSpace(null)}
      title={`Who can join ${admSpace?.name ?? ""}`}
      ariaLabel="Edit space admission"
      formId="adm-edit-form"
      onSubmit={(e) => {
        e.preventDefault();
        void runAdmission(true);
      }}
      footer={
        <>
          <Button variant="outline" onClick={() => setAdmSpace(null)}>
            Cancel
          </Button>
          <Button variant="outline" disabled={admBusy} onClick={() => void runAdmission(false)}>
            Check the effect
          </Button>
          <Button type="submit" variant="accent" disabled={admBusy}>
            Save
          </Button>
        </>
      }
    >
      <AdmissionPicker
        rule={adm.rule}
        groups={roomGroups}
        onChange={(rule) => {
          setAdm((a) => ({ ...a, rule }));
          setAdmPreview(null);
        }}
      />
      <ReadingRule
        value={adm.mode}
        onChange={(mode) => {
          setAdm((a) => ({ ...a, mode }));
          setAdmPreview(null);
        }}
        strictOnly={roomStrictOnly}
      />
      {Boolean(admSpace?.barriers?.length) && (
        <span className="lbl">
          Information barriers: {admSpace!.barriers!.join(", ")}. They are set when a room is made and can’t
          be changed after.
        </span>
      )}
      <span className="lbl">
        Saving restarts the agents at work in this room, and removes members who no longer match.
      </span>
      {admPreview && (
        <AdminAlertBanner tone="info" className="text-[12.5px] leading-relaxed">
          Of {people(admPreview.current_members)} in the room, <b>{admPreview.would_remove_count}</b> would be
          removed. <b>{admPreview.running_tasks_to_cancel}</b> running{" "}
          {admPreview.running_tasks_to_cancel === 1 ? "task" : "tasks"} would be cancelled. Agents could read{" "}
          {admPreview.permitted_labels_after} kinds of content (now {admPreview.permitted_labels_before}).
        </AdminAlertBanner>
      )}
    </Modal>
  );
}
