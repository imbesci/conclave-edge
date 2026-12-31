import { type Space, type Playbook, api } from "@/lib/api";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { EMPTY_PLAYBOOK } from "./playbooks-constants";

type UsePlaybookEditorOptions = {
  isPlatform: boolean;
  adminDivisions: string[];
  onChanged: () => void;
  matchingDivSpaces: (divId: string) => Space[];
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: Playbook | null;
  setEditing: Dispatch<SetStateAction<Playbook | null>>;
  form: typeof EMPTY_PLAYBOOK;
  setForm: Dispatch<SetStateAction<typeof EMPTY_PLAYBOOK>>;
};
export function usePlaybookEditor({
  isPlatform,
  adminDivisions,
  onChanged,
  matchingDivSpaces,
  setModalOpen,
  editing,
  setEditing,
  form,
  setForm,
}: UsePlaybookEditorOptions) {
  const openCreate = () => {
    setEditing(null);
    const defaultDiv = isPlatform ? "" : (adminDivisions[0] ?? "");
    const compatibleSpace = matchingDivSpaces(defaultDiv)[0]?.space_id ?? "";
    setForm({
      name: "",
      slug: "",
      description: "",
      division_id: defaultDiv,
      space_id: compatibleSpace,
      role: "researcher",
      prompt_template: "",
      allowed_tools: "store1.search, docs.search",
      schedule_cron: compatibleSpace ? "30 7 * * 1-5" : "",
      schedule_timezone: "America/New_York",
      schedule_enabled: Boolean(compatibleSpace),
      diff_threshold_pct: 5,
    });
    setModalOpen(true);
  };
  const openEdit = (pb: Playbook) => {
    setEditing(pb);
    setForm({
      name: pb.name,
      slug: pb.slug,
      description: pb.description || "",
      division_id: pb.division_id ?? "",
      space_id: pb.space_id ?? "",
      role: pb.role || "researcher",
      prompt_template: pb.prompt_template || "",
      allowed_tools: (pb.allowed_tools ?? []).join(", "),
      schedule_cron: pb.schedule_cron ?? "",
      schedule_timezone: pb.schedule_timezone || "America/New_York",
      schedule_enabled: Boolean(pb.schedule_enabled),
      diff_threshold_pct: pb.diff_threshold_pct ?? 5,
    });
    setModalOpen(true);
  };
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savePlaybook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.prompt_template.trim() || saving) return;
    setSaving(true);
    try {
      const slug =
        form.slug.trim() ||
        form.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
      await api.createPlaybook({
        name: form.name.trim(),
        slug,
        description: form.description.trim(),
        division_id: form.division_id || null,
        space_id: form.space_id || null,
        role: form.role,
        prompt_template: form.prompt_template.trim(),
        allowed_tools: form.allowed_tools
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        schedule_cron: form.schedule_cron.trim() || null,
        schedule_timezone: form.schedule_timezone.trim() || "UTC",
        schedule_enabled: Boolean(form.schedule_cron.trim()) && form.schedule_enabled,
        diff_threshold_pct: Number.isFinite(Number(form.diff_threshold_pct))
          ? Number(form.diff_threshold_pct)
          : 5,
      });
      const msg = editing
        ? `Playbook saved (v${editing.version + 1})`
        : `Playbook saved (${form.name.trim()})`;
      setNotice(msg);
      toast.success(msg);
      setModalOpen(false);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not save playbook");
    } finally {
      setSaving(false);
    }
  };
  return { openCreate, openEdit, notice, setNotice, saving, savePlaybook };
}
