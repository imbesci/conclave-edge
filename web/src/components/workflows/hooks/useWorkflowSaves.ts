import { api, type Space, type WorkflowAgent } from "@/lib/api";
import { formOf, triggersOf } from "../workflows-helpers";
import { EMPTY_WORKFLOW, type WorkflowForm } from "../workflows-types";
import { useSourceForm } from "./useSourceForm";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

export function changesTo(wf: WorkflowAgent, form: WorkflowForm): Record<string, unknown> {
  const was = formOf(wf);
  const now = { ...form, name: form.name.trim(), description: form.description.trim() };
  const changed = (keys: (keyof WorkflowForm)[]) => keys.filter((k) => now[k] !== was[k]);
  const body: Record<string, unknown> = {};
  for (const k of changed([
    "name",
    "description",
    "instructions",
    "write_policy",
    "approver_mode",
    "output_mode",
  ]))
    body[k] = now[k];
  if (changed(["cron_expr", "timezone", "event_pattern", "source_filter", "debounce_seconds"]).length)
    body.triggers = triggersOf(form, wf.triggers);
  return body;
}
type UseWorkflowSavesOptions = {
  isPlatformAdmin: boolean;
  setWfModalOpen: Dispatch<SetStateAction<boolean>>;
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  editing: WorkflowAgent | null;
  sourceForm: ReturnType<typeof useSourceForm>;
  loadAll: () => Promise<void>;
  wfSaving: boolean;
  setWfSaving: Dispatch<SetStateAction<boolean>>;
};
type UseSaveWorkflowOptions = {
  setWfModalOpen: Dispatch<SetStateAction<boolean>>;
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  editing: WorkflowAgent | null;
  loadAll: () => Promise<void>;
  wfSaving: boolean;
  setWfSaving: Dispatch<SetStateAction<boolean>>;
  divisionSpaces: Space[];
};

function useSaveWorkflow({
  setWfModalOpen,
  wfForm,
  setWfForm,
  editing,
  loadAll,
  wfSaving,
  setWfSaving,
  divisionSpaces,
}: UseSaveWorkflowOptions) {
  const handleSaveWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wfForm.name.trim() || wfSaving) return;
    setWfSaving(true);
    try {
      if (editing) {
        const body = changesTo(editing, wfForm);
        if (Object.keys(body).length) {
          await api.patchWorkflow(editing.workflow_id, body);
          toast.success(`Saved ${wfForm.name.trim()}`);
        }
        setWfModalOpen(false);
        await loadAll();
        return;
      }
      const chosenDivSpace = divisionSpaces.find((s) => s.space_id === wfForm.space_id);
      await api.createWorkflow({
        name: wfForm.name.trim(),
        description: wfForm.description.trim(),
        scope: wfForm.scope,
        space_id: wfForm.scope === "template" ? undefined : wfForm.space_id || undefined,
        division_id:
          wfForm.scope === "division"
            ? wfForm.division_id || chosenDivSpace?.division_id || undefined
            : undefined,
        instructions: wfForm.instructions,
        write_policy: wfForm.write_policy,
        approver_mode:
          wfForm.scope === "division"
            ? wfForm.approver_mode === "owner"
              ? "division_admin"
              : wfForm.approver_mode
            : "owner",
        output_mode: wfForm.output_mode,
        triggers: triggersOf(wfForm),
      });
      toast.success(`Created workflow agent "${wfForm.name.trim()}"`);
      setWfModalOpen(false);
      setWfForm(EMPTY_WORKFLOW);
      await loadAll();
    } catch (err) {
      toast.error(
        (err as Error).message ||
          (editing ? "Could not save the workflow" : "Could not create workflow agent"),
      );
    } finally {
      setWfSaving(false);
    }
  };
  return handleSaveWorkflow;
}

export function useWorkflowSaves({
  isPlatformAdmin,
  setWfModalOpen,
  wfForm,
  setWfForm,
  editing,
  sourceForm,
  loadAll,
  wfSaving,
  setWfSaving,
}: UseWorkflowSavesOptions) {
  const { defaultAdminDiv, srcForm, setSrcModalOpen, divisionSpaces } = sourceForm;

  const handleSaveWorkflow = useSaveWorkflow({
    setWfModalOpen,
    wfForm,
    setWfForm,
    editing,
    loadAll,
    wfSaving,
    setWfSaving,
    divisionSpaces,
  });
  const [srcSaving, setSrcSaving] = useState(false);
  const handleCreateSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srcForm.display_name.trim() || srcSaving) return;
    setSrcSaving(true);
    try {
      const mapping: Record<string, string> = {};
      if (srcForm.event_type_path.trim()) mapping.event_type_path = srcForm.event_type_path.trim();
      if (srcForm.default_event_type.trim()) mapping.default_event_type = srcForm.default_event_type.trim();
      if (srcForm.subject_path.trim()) mapping.subject_path = srcForm.subject_path.trim();
      if (srcForm.space_id_path.trim()) mapping.space_id_path = srcForm.space_id_path.trim();
      if (srcForm.default_space_id.trim()) mapping.default_space_id = srcForm.default_space_id.trim();
      if (srcForm.idempotency_path.trim()) mapping.idempotency_path = srcForm.idempotency_path.trim();

      const effectiveDiv = isPlatformAdmin
        ? srcForm.division_id.trim() || null
        : srcForm.division_id.trim() || defaultAdminDiv || null;
      const saved = await api.upsertEventSource({
        ...(srcForm.source_id.trim() ? { source_id: srcForm.source_id.trim().toLowerCase() } : {}),
        display_name: srcForm.display_name.trim(),
        kind: "webhook",
        auth_mode: srcForm.auth_mode,
        signature_header: srcForm.signature_header.trim() || "X-Conclave-Signature",
        timestamp_header: srcForm.timestamp_header.trim(),
        division_id: effectiveDiv,
        allowed_spaces: srcForm.allowed_spaces,
        mapping,
        enabled: true,
      });
      if (srcForm.secret.trim()) {
        await api.setEventSourceSecret(saved.source_id, srcForm.secret.trim());
      }
      toast.success(`Saved event source "${saved.display_name}"`);
      setSrcModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not save event source");
    } finally {
      setSrcSaving(false);
    }
  };
  return { handleSaveWorkflow, srcSaving, handleCreateSource };
}
