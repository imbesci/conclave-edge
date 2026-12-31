import type { Division, Space, Playbook } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { EMPTY_PLAYBOOK } from "./playbooks-constants";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { PlaybookScopeFields } from "./PlaybookScopeFields";
import { AdminToggleChip } from "../shared/AdminToggleChip";
import { AdminField, AdminFieldset } from "../shared/AdminFields";

export const CRON_PRESETS = [
  { label: "Weekdays 7:30am", cron: "30 7 * * 1-5" },
  { label: "Daily 8:00am", cron: "0 8 * * *" },
  { label: "Mondays 9:00am", cron: "0 9 * * 1" },
  { label: "Manual only", cron: "" },
];
export type PlaybookEditorModalProps = {
  divisions: Division[];
  isPlatform: boolean;
  adminDivisions: string[];
  matchingDivSpaces: (divId: string) => Space[];
  modalOpen: boolean;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: Playbook | null;
  form: typeof EMPTY_PLAYBOOK;
  setForm: Dispatch<SetStateAction<typeof EMPTY_PLAYBOOK>>;
  saving: boolean;
  savePlaybook: (e: React.FormEvent) => Promise<void>;
};
type ScheduleDiffAlertingProps = {
  form: typeof EMPTY_PLAYBOOK;
  setForm: Dispatch<SetStateAction<typeof EMPTY_PLAYBOOK>>;
};

function ScheduleDiffAlerting({ form, setForm }: ScheduleDiffAlertingProps) {
  return (
    <AdminFieldset title="Schedule & Diff Alerting">
      <div className="flex flex-wrap gap-[5px]">
        {CRON_PRESETS.map((pr) => (
          <AdminToggleChip
            key={pr.label}
            selected={form.schedule_cron === pr.cron}
            onClick={() =>
              setForm((f) => ({ ...f, schedule_cron: pr.cron, schedule_enabled: Boolean(pr.cron) }))
            }
          >
            {pr.label}
          </AdminToggleChip>
        ))}
      </div>
      <div className="form-row-3">
        <AdminField label="Cron expression">
          <input
            value={form.schedule_cron}
            onChange={(e) => setForm((f) => ({ ...f, schedule_cron: e.target.value }))}
            placeholder="30 7 * * 1-5"
          />
        </AdminField>
        <AdminField label="Timezone">
          <input
            value={form.schedule_timezone}
            onChange={(e) => setForm((f) => ({ ...f, schedule_timezone: e.target.value }))}
          />
        </AdminField>
        <AdminField label="Alert threshold (%)">
          <input
            type="number"
            min={0}
            max={100}
            value={form.diff_threshold_pct}
            onChange={(e) => setForm((f) => ({ ...f, diff_threshold_pct: Number(e.target.value) || 0 }))}
          />
        </AdminField>
      </div>
    </AdminFieldset>
  );
}

export function PlaybookEditorModal({
  divisions,
  isPlatform,
  adminDivisions,
  matchingDivSpaces,
  modalOpen,
  setModalOpen,
  editing,
  form,
  setForm,
  saving,
  savePlaybook,
}: PlaybookEditorModalProps) {
  return (
    <Modal
      open={modalOpen}
      onOpenChange={setModalOpen}
      portal={false}
      className="admin-modal"
      title={editing ? `Edit Playbook (creates v${editing.version + 1})` : "New Scheduled Playbook"}
      ariaLabel="Playbook editor"
      formId="playbook-editor-form"
      onSubmit={(e) => void savePlaybook(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : "Save playbook"}
          </Button>
        </>
      }
    >
      <div className="form-row-2">
        <AdminField label="Name *">
          <input
            required
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Morning Brief"
          />
        </AdminField>
        <AdminField label="Slug">
          <input
            value={form.slug}
            onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
            placeholder="morning-brief"
          />
        </AdminField>
      </div>
      <AdminField label="Description">
        <input
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
        />
      </AdminField>
      <PlaybookScopeFields
        divisions={divisions}
        isPlatform={isPlatform}
        adminDivisions={adminDivisions}
        matchingDivSpaces={matchingDivSpaces}
        form={form}
        setForm={setForm}
      />
      <ScheduleDiffAlerting form={form} setForm={setForm} />
      <AdminField label="Prompt template *">
        <textarea
          className="field-area"
          rows={4}
          required
          value={form.prompt_template}
          onChange={(e) => setForm((f) => ({ ...f, prompt_template: e.target.value }))}
          placeholder="Summarize overnight rating changes, spreads, and top movers…"
        />
      </AdminField>
      <AdminField label="Allowed tools (comma-separated)">
        <input
          value={form.allowed_tools}
          onChange={(e) => setForm((f) => ({ ...f, allowed_tools: e.target.value }))}
        />
      </AdminField>
    </Modal>
  );
}
