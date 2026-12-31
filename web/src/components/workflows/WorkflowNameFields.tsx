import type { WorkflowAgent } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { EMPTY_WORKFLOW } from "./workflows-types";

type WorkflowNameFieldsProps = {
  canManageAdmin: boolean;
  spaceName: (id?: string | null) => string;
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  editing: WorkflowAgent | null;
};

export function WorkflowNameFields({
  canManageAdmin,
  spaceName,
  wfForm,
  setWfForm,
  editing,
}: WorkflowNameFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Name</span>
        <input
          required
          value={wfForm.name}
          onChange={(e) => setWfForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="Competitor watch"
        />
      </label>
      <label className="form-field">
        <span className="lbl">Runs in</span>
        <select
          disabled={Boolean(editing)}
          title={editing ? "To run it somewhere else, make a new workflow" : undefined}
          value={wfForm.scope}
          onChange={(e) => {
            const sc = e.target.value as typeof wfForm.scope;
            setWfForm((f) => ({
              ...f,
              scope: sc,
              space_id: "",
              approver_mode: sc === "division" ? "division_admin" : "owner",
            }));
          }}
        >
          <option value="user">A private session of mine</option>
          <option value="space">
            {editing?.scope === "space" ? spaceName(editing.space_id) : "A space I belong to"}
          </option>
          {canManageAdmin && <option value="division">A division, for everyone in it</option>}
          {canManageAdmin && <option value="template">A template others can start from</option>}
        </select>
      </label>
    </div>
  );
}
