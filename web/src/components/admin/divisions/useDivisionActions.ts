import { type Division, api } from "@/lib/api";
import { changedFields, rebaseForm } from "@/lib/interface/form-merge";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { divisionForm } from "./divisions-helpers";
import type { DivisionForm, Mode } from "./divisions-types";

type UseDivisionActionsOptions = {
  onChanged: () => void;
  editDiv: Division | null;
  setEditDiv: Dispatch<SetStateAction<Division | null>>;
  createSpaceDiv: Division | null;
  setCreateSpaceDiv: Dispatch<SetStateAction<Division | null>>;
  divForm: DivisionForm;
  setDivForm: Dispatch<SetStateAction<DivisionForm>>;
  setDivChanged: Dispatch<SetStateAction<boolean>>;
};
export function useDivisionActions({
  onChanged,
  editDiv,
  setEditDiv,
  createSpaceDiv,
  setCreateSpaceDiv,
  divForm,
  setDivForm,
  setDivChanged,
}: UseDivisionActionsOptions) {
  const [savingDiv, setSavingDiv] = useState(false);
  const saveDiv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDiv || savingDiv) return;
    const base = divisionForm(editDiv);
    const changed = changedFields(base, divForm);
    if (changed.length === 0) return void toast.info("Nothing has changed.");
    if (divForm.limit_tools && divForm.enabled_tools.length === 0)
      return void toast.error("Tick at least one tool, or allow all of them.");

    const body: Record<string, unknown> = {};
    for (const field of changed) {
      const value = divForm[field];
      if (field === "limit_tools" || field === "enabled_tools") {
        const tools = divForm.limit_tools ? divForm.enabled_tools : [];
        if (tools.length || base.enabled_tools.length) body.enabled_tools = tools;
      } else if (field === "token_budget_per_task" || field === "max_concurrent_tasks_per_room")
        body[field] = Number(value);
      else body[field] = typeof value === "string" ? value.trim() : value;
    }
    if (Object.keys(body).length === 0) return void toast.info("Nothing has changed.");
    setSavingDiv(true);
    try {
      const latest = (await api.divisions()).find((d) => d.division_id === editDiv.division_id);
      if (latest && changedFields(base, divisionForm(latest)).length > 0) {
        setDivForm(rebaseForm(base, divForm, divisionForm(latest)));
        setEditDiv(latest);
        setDivChanged(true);
        toast.error("Someone else changed this division. Check it, then save again.");
        return;
      }
      await api.patchDivision(editDiv.division_id, body);
      toast.success(`Updated ${divForm.display_name.trim()}`);
      setEditDiv(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not update division");
    } finally {
      setSavingDiv(false);
    }
  };
  const [spaceForm, setSpaceForm] = useState({
    name: "",
    admission: [] as string[][],
    barriers: [] as string[],
    label_mode: "per_person" as Mode,
  });
  const [creatingSpace, setCreatingSpace] = useState(false);
  const submitCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createSpaceDiv || !spaceForm.name.trim() || creatingSpace) return;
    const admission = spaceForm.admission.filter((line) => line.length > 0);
    if (admission.length === 0) return void toast.error("Choose who can join.");
    setCreatingSpace(true);
    try {
      await api.createDivisionSpace(createSpaceDiv.division_id, {
        name: spaceForm.name.trim(),
        admission,
        label_mode: spaceForm.label_mode,
        ...(spaceForm.barriers.length ? { barriers: spaceForm.barriers } : {}),
      });
      toast.success(`Created ${spaceForm.name.trim()}`);
      setCreateSpaceDiv(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not create the room");
    } finally {
      setCreatingSpace(false);
    }
  };
  return { savingDiv, saveDiv, spaceForm, setSpaceForm, creatingSpace, submitCreateSpace };
}
