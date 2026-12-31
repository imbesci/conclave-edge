import type { Division, Skill } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { ModeSelect } from "../ui/ModeSelect";
import { EMPTY_FORM } from "./skills-constants";
import { useSkillEditor } from "./useSkillEditor";
import { X } from "lucide-react";
import { Button } from "../ui/Button";
import { SkillParametersEditor } from "./SkillParametersEditor";

export type SkillEditorPanelProps = {
  isPlatform: boolean;
  adminDivisions: string[];
  divisions: Division[];
  editModal: { editing?: Skill };
  skillEditor: ReturnType<typeof useSkillEditor>;
  addParam: () => void;
};
type SkillNameFieldsProps = { form: typeof EMPTY_FORM; setForm: Dispatch<SetStateAction<typeof EMPTY_FORM>> };
export function SkillNameFields({ form, setForm }: SkillNameFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Name *</span>
        <input
          required
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="Credit Risk Teardown"
        />
      </label>
      <label className="form-field">
        <span className="lbl">Slash slug *</span>
        <input
          required
          value={form.slug}
          onChange={(e) =>
            setForm((f) => ({
              ...f,
              slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""),
            }))
          }
          placeholder="credit-teardown"
        />
      </label>
    </div>
  );
}
type SkillScopeFieldsProps = {
  isPlatform: boolean;
  adminDivisions: string[];
  form: typeof EMPTY_FORM;
  setForm: Dispatch<SetStateAction<typeof EMPTY_FORM>>;
};
export function SkillScopeFields({ isPlatform, adminDivisions, form, setForm }: SkillScopeFieldsProps) {
  return (
    <div className="form-row-3">
      <label className="form-field">
        <span className="lbl">Scope</span>
        <select value={form.scope} onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value as any }))}>
          <option value="personal">Personal</option>
          {(isPlatform || adminDivisions.length > 0) && <option value="division">Division</option>}
          {isPlatform && <option value="global">Global</option>}
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Kind</span>
        <select value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as any }))}>
          <option value="skill">Skill</option>
          <option value="template">Template</option>
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Agent mode</span>
        <ModeSelect
          value={form.preferred_role}
          onChange={(preferred_role) => setForm((f) => ({ ...f, preferred_role }))}
        />
      </label>
    </div>
  );
}
type SkillFormProps = {
  isPlatform: boolean;
  adminDivisions: string[];
  divisions: Division[];
  addParam: () => void;
  setEditModal: Dispatch<SetStateAction<{ editing?: Skill } | null>>;
  form: typeof EMPTY_FORM;
  setForm: Dispatch<SetStateAction<typeof EMPTY_FORM>>;
  saving: boolean;
  saveSkill: (e: React.FormEvent) => Promise<void>;
};

function SkillForm({
  isPlatform,
  adminDivisions,
  divisions,
  addParam,
  setEditModal,
  form,
  setForm,
  saving,
  saveSkill,
}: SkillFormProps) {
  return (
    <form onSubmit={(e) => void saveSkill(e)} className="modal-form">
      <SkillNameFields form={form} setForm={setForm} />

      <label className="form-field">
        <span className="lbl">Description</span>
        <input
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          placeholder="Short summary shown in autocomplete"
        />
      </label>

      <SkillScopeFields
        isPlatform={isPlatform}
        adminDivisions={adminDivisions}
        form={form}
        setForm={setForm}
      />

      {form.scope === "division" && (
        <label className="form-field">
          <span className="lbl">Division</span>
          <select
            value={form.division_id}
            onChange={(e) => setForm((f) => ({ ...f, division_id: e.target.value }))}
          >
            {divisions.map((d) => (
              <option key={d.division_id} value={d.division_id}>
                {d.display_name} ({d.division_id})
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="form-field">
        <span className="lbl">
          Agent instructions * (reference parameters with <code>{"{{param}}"}</code>)
        </span>
        <textarea
          rows={5}
          required
          value={form.instructions}
          onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
          placeholder="Analyze {{ticker}} focusing on covenant headroom, maturity wall, and EBITDA sensitivity…"
        />
      </label>

      <SkillParametersEditor form={form} setForm={setForm} addParam={addParam} />

      <div className="form-row-2">
        <label className="form-field">
          <span className="lbl">Tags (comma-separated)</span>
          <input
            value={form.tags}
            onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))}
            placeholder="credit, memo, quarterly"
          />
        </label>
        <label
          className="lbl"
          style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 18 }}
        >
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
          />
          Enabled in composer autocomplete
        </label>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button variant="outline" onClick={() => setEditModal(null)}>
          Cancel
        </Button>
        <Button type="submit" variant="accent" disabled={saving}>
          {saving ? "Saving…" : "Save skill"}
        </Button>
      </div>
    </form>
  );
}

export function SkillEditorPanel({
  isPlatform,
  adminDivisions,
  divisions,
  editModal,
  skillEditor,
  addParam,
}: SkillEditorPanelProps) {
  const { setEditModal, form, setForm, saving, saveSkill } = skillEditor;

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Skill editor"
      onClick={() => setEditModal(null)}
    >
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 16 }}>
            {editModal.editing ? `Edit /${editModal.editing.slug}` : "Create Skill"}
          </h2>
          <Button size="icon" variant="ghost" onClick={() => setEditModal(null)}>
            <X size={15} />
          </Button>
        </div>
        <SkillForm
          isPlatform={isPlatform}
          adminDivisions={adminDivisions}
          divisions={divisions}
          addParam={addParam}
          setEditModal={setEditModal}
          form={form}
          setForm={setForm}
          saving={saving}
          saveSkill={saveSkill}
        />
      </div>
    </div>
  );
}
