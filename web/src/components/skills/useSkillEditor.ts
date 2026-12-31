import { type Space, type Division, type Skill, api } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { EMPTY_FORM } from "./skills-constants";

type UseSkillSavingOptions = {
  load: () => Promise<void>;
  editModal: { editing?: Skill } | null;
  setEditModal: Dispatch<SetStateAction<{ editing?: Skill } | null>>;
  form: typeof EMPTY_FORM;
  setForm: Dispatch<SetStateAction<typeof EMPTY_FORM>>;
};

function useSkillSaving({ load, editModal, setEditModal, form, setForm }: UseSkillSavingOptions) {
  const openEdit = (sk: Skill) => {
    setForm({
      slug: sk.slug,
      name: sk.name,
      description: sk.description,
      kind: sk.kind,
      scope: sk.scope,
      division_id: sk.division_id ?? "",
      preferred_role: sk.preferred_role,
      instructions: sk.instructions,
      tags: sk.tags.join(", "),
      enabled: sk.enabled,
      parameters: sk.parameters.map((p) => ({ ...p })),
    });
    setEditModal({ editing: sk });
  };
  const [saving, setSaving] = useState(false);
  const saveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.instructions.trim() || saving) return;
    setSaving(true);
    try {
      const payload = {
        slug:
          form.slug.trim() ||
          form.name
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-"),
        name: form.name.trim(),
        description: form.description.trim(),
        kind: form.kind,
        scope: form.scope,
        division_id: form.scope === "division" ? form.division_id || null : null,
        preferred_role: form.preferred_role,
        instructions: form.instructions.trim(),
        tags: form.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        enabled: form.enabled,
        parameters: form.parameters.filter((p) => p.name.trim()),
      };
      if (editModal?.editing) {
        await api.patchSkill(editModal.editing.skill_id, payload);
        toast.success(`Updated /${payload.slug}`);
      } else {
        await api.createSkill(payload);
        toast.success(`Created /${payload.slug}`);
      }
      setEditModal(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not save skill");
    } finally {
      setSaving(false);
    }
  };
  const deleteSkill = async (sk: Skill) => {
    if (!(await confirmDialog({ title: `Delete skill /${sk.slug}?`, confirm: "Delete", danger: true })))
      return;
    try {
      await api.deleteSkill(sk.skill_id);
      toast.success(`Deleted /${sk.slug}`);
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete skill");
    }
  };
  return { openEdit, saving, saveSkill, deleteSkill };
}

export function useSkillEditor(
  adminDivisions: string[],
  memberSpaces: Space[],
  divisions: Division[],
  load: () => Promise<void>,
) {
  const [editModal, setEditModal] = useState<{ editing?: Skill } | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const openCreate = () => {
    setForm({
      ...EMPTY_FORM,
      division_id: adminDivisions[0] ?? divisions[0]?.division_id ?? "",
    });
    setEditModal({});
  };
  const { openEdit, saving, saveSkill, deleteSkill } = useSkillSaving({
    load,
    editModal,
    setEditModal,
    form,
    setForm,
  });
  const spacesFor = (sk: Skill) =>
    memberSpaces.filter(
      (s) =>
        sk.scope === "global" ||
        (sk.scope === "personal"
          ? s.kind === "personal"
          : s.kind === "division" && s.division_id === sk.division_id),
    );
  return {
    editModal,
    setEditModal,
    form,
    setForm,
    openCreate,
    openEdit,
    saving,
    saveSkill,
    deleteSkill,
    spacesFor,
  };
}
