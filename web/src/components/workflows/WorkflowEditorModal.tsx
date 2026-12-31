import type { WorkflowAgent, Space } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { EMPTY_WORKFLOW } from "./workflows-types";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { WorkflowNameFields } from "./WorkflowNameFields";

import { triggersOf } from "./workflows-helpers";

export type WorkflowEditorModalProps = {
  canManageAdmin: boolean;
  spaceName: (id?: string | null) => string;
  wfModalOpen: boolean;
  setWfModalOpen: Dispatch<SetStateAction<boolean>>;
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  editing: WorkflowAgent | null;
  memberSpaces: Space[];
  divisionSpaces: Space[];
  wfSaving: boolean;
  handleSaveWorkflow: (e: React.FormEvent) => Promise<void>;
};
type WorkflowInstructionsFieldProps = {
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
};
function WorkflowInstructionsField({ wfForm, setWfForm }: WorkflowInstructionsFieldProps) {
  return (
    <label className="form-field">
      <span className="lbl">What it should do</span>
      <textarea
        rows={4}
        value={wfForm.instructions}
        onChange={(e) => setWfForm((f) => ({ ...f, instructions: e.target.value }))}
        placeholder="Watch these three competitors and tell me about pricing changes"
        style={{
          width: "100%",
          borderRadius: 6,
          border: "1px solid var(--input)",
          background: "var(--card)",
          color: "var(--text)",
          padding: "8px 10px",
          fontSize: 12.5,
        }}
      />
    </label>
  );
}
type WorkflowPermissionFieldsProps = {
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
};
function WorkflowPermissionFields({ wfForm, setWfForm }: WorkflowPermissionFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Changes outside Conclave</span>
        <select
          value={wfForm.write_policy}
          onChange={(e) =>
            setWfForm((f) => ({ ...f, write_policy: e.target.value as WorkflowAgent["write_policy"] }))
          }
        >
          <option value="propose_writes">Ask me before each one</option>
          <option value="read_only">Never make any</option>
          <option value="auto_internal">Only internal ones, without asking</option>
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Results go to</span>
        <select
          value={wfForm.output_mode}
          onChange={(e) =>
            setWfForm((f) => ({ ...f, output_mode: e.target.value as WorkflowAgent["output_mode"] }))
          }
        >
          <option value="room">The space it runs in</option>
          <option value="digest">My digest</option>
          <option value="inbox">My inbox</option>
        </select>
      </label>
    </div>
  );
}
type WorkflowEventFieldsProps = {
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
};
function WorkflowEventFields({ wfForm, setWfForm }: WorkflowEventFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Only from this source (optional)</span>
        <input
          value={wfForm.source_filter}
          onChange={(e) => setWfForm((f) => ({ ...f, source_filter: e.target.value }))}
          placeholder="internal or docusign_deals"
        />
      </label>
      <label className="form-field">
        <span className="lbl">Wait before running (seconds)</span>
        <input
          type="number"
          min={0}
          max={3600}
          value={wfForm.debounce_seconds}
          onChange={(e) => setWfForm((f) => ({ ...f, debounce_seconds: Number(e.target.value) || 0 }))}
        />
      </label>
    </div>
  );
}
type WorkflowSpaceFieldProps = {
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  memberSpaces: Space[];
};

function WorkflowSpaceField({ wfForm, setWfForm, memberSpaces }: WorkflowSpaceFieldProps) {
  return (
    <label className="form-field">
      <span className="lbl">Space</span>
      <select
        required
        value={wfForm.space_id}
        onChange={(e) => setWfForm((f) => ({ ...f, space_id: e.target.value }))}
      >
        <option value="">Choose a space</option>
        {memberSpaces.map((s) => (
          <option key={s.space_id} value={s.space_id}>
            {s.name} ({s.kind})
          </option>
        ))}
      </select>
    </label>
  );
}

type WorkflowDivisionFieldProps = {
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  divisionSpaces: Space[];
};

function WorkflowDivisionField({ wfForm, setWfForm, divisionSpaces }: WorkflowDivisionFieldProps) {
  return (
    <label className="form-field">
      <span className="lbl">Division space</span>
      <select
        required
        value={wfForm.space_id}
        onChange={(e) => setWfForm((f) => ({ ...f, space_id: e.target.value }))}
      >
        <option value="">Choose a division space</option>
        {divisionSpaces.map((s) => (
          <option key={s.space_id} value={s.space_id}>
            {s.name} ({s.division_id})
          </option>
        ))}
      </select>
    </label>
  );
}

type WorkflowScheduleFieldsProps = {
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
};

function WorkflowScheduleFields({ wfForm, setWfForm }: WorkflowScheduleFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Schedule (cron, optional)</span>
        <input
          value={wfForm.cron_expr}
          onChange={(e) => setWfForm((f) => ({ ...f, cron_expr: e.target.value }))}
          placeholder="0 8 * * 1-5"
        />
      </label>
      <label className="form-field">
        <span className="lbl">Or when this happens (optional)</span>
        <input
          value={wfForm.event_pattern}
          onChange={(e) => setWfForm((f) => ({ ...f, event_pattern: e.target.value }))}
          placeholder="room.file_uploaded, engagement_letter.*"
        />
      </label>
    </div>
  );
}

export function WorkflowEditorModal({
  canManageAdmin,
  spaceName,
  wfModalOpen,
  setWfModalOpen,
  wfForm,
  setWfForm,
  editing,
  memberSpaces,
  divisionSpaces,
  wfSaving,
  handleSaveWorkflow,
}: WorkflowEditorModalProps) {
  return (
    <Modal
      open={wfModalOpen}
      onOpenChange={setWfModalOpen}
      title={editing ? `Edit ${editing.name}` : "New workflow"}
      formId="wf-create-form"
      onSubmit={(e) => void handleSaveWorkflow(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setWfModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={wfSaving}>
            {editing ? (wfSaving ? "Saving…" : "Save changes") : wfSaving ? "Creating…" : "Create workflow"}
          </Button>
        </>
      }
    >
      <WorkflowNameFields
        canManageAdmin={canManageAdmin}
        spaceName={spaceName}
        wfForm={wfForm}
        setWfForm={setWfForm}
        editing={editing}
      />

      {!editing && wfForm.scope === "space" && (
        <WorkflowSpaceField wfForm={wfForm} setWfForm={setWfForm} memberSpaces={memberSpaces} />
      )}

      {!editing && wfForm.scope === "division" && (
        <WorkflowDivisionField wfForm={wfForm} setWfForm={setWfForm} divisionSpaces={divisionSpaces} />
      )}

      <label className="form-field">
        <span className="lbl">Description</span>
        <input
          value={wfForm.description}
          onChange={(e) => setWfForm((f) => ({ ...f, description: e.target.value }))}
          placeholder="One line others will understand"
        />
      </label>

      <WorkflowInstructionsField wfForm={wfForm} setWfForm={setWfForm} />

      <WorkflowPermissionFields wfForm={wfForm} setWfForm={setWfForm} />

      {wfForm.scope === "division" && (
        <label className="form-field">
          <span className="lbl">Who approves changes</span>
          <select
            value={wfForm.approver_mode}
            onChange={(e) =>
              setWfForm((f) => ({ ...f, approver_mode: e.target.value as WorkflowAgent["approver_mode"] }))
            }
          >
            <option value="division_admin">A division admin</option>
            <option value="space_member">Anyone in the space</option>
          </select>
        </label>
      )}

      <WorkflowScheduleFields wfForm={wfForm} setWfForm={setWfForm} />

      {editing && triggersOf(EMPTY_WORKFLOW, editing.triggers).length > 0 && (
        <p className="lbl">Its other schedules and events are not shown here and stay as they are.</p>
      )}

      {wfForm.event_pattern.trim() && <WorkflowEventFields wfForm={wfForm} setWfForm={setWfForm} />}
    </Modal>
  );
}
