import { type WorkflowAgent, api } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { EMPTY_WORKFLOW } from "../workflows-types";
import { useSourceForm } from "./useSourceForm";
import { useWorkflowData } from "./useWorkflowData";
import { useWorkflowSaves } from "./useWorkflowSaves";

type UseWorkflowActionsOptions = {
  onOpenSpace: (spaceId: string) => void;
  isPlatformAdmin: boolean;
  setWfModalOpen: Dispatch<SetStateAction<boolean>>;
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  editing: WorkflowAgent | null;
  sourceForm: ReturnType<typeof useSourceForm>;
  workflowData: ReturnType<typeof useWorkflowData>;
};

function useWorkflowRunActions(
  onOpenSpace: (spaceId: string) => void,
  workflowData: ReturnType<typeof useWorkflowData>,
) {
  const { loadAll, setTab, inspectWf, setInspectWf } = workflowData;

  const [busyId, setBusyId] = useState<string | null>(null);
  const handleToggleEnabled = async (wf: WorkflowAgent) => {
    setBusyId(wf.workflow_id);
    try {
      await api.patchWorkflow(wf.workflow_id, { enabled: !wf.enabled });
      toast.success(wf.enabled ? `Paused ${wf.name}` : `Enabled ${wf.name}`);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not update workflow");
    } finally {
      setBusyId(null);
    }
  };
  const handleRunNow = async (wf: WorkflowAgent) => {
    setBusyId(wf.workflow_id);
    try {
      const run = await api.runWorkflow(wf.workflow_id);
      toast.success(`Started ${wf.name}`);
      if (run.space_id !== wf.space_id) return onOpenSpace(run.space_id);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not start workflow run");
    } finally {
      setBusyId(null);
    }
  };
  const handleDeleteWorkflow = async (wf: WorkflowAgent) => {
    const ok = await confirmDialog({
      title: `Delete "${wf.name}"?`,
      body: "Any queued or running executions will be cancelled and its triggers will stop firing.",
      confirm: "Delete workflow",
      danger: true,
    });
    if (!ok) return;
    setBusyId(wf.workflow_id);
    try {
      await api.deleteWorkflow(wf.workflow_id);
      toast.success(`Deleted ${wf.name}`);
      if (inspectWf?.workflow_id === wf.workflow_id) setInspectWf(null);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete workflow");
    } finally {
      setBusyId(null);
    }
  };
  const handleInstantiate = async (tpl: WorkflowAgent, scope: "user" | "space", spaceId?: string) => {
    setBusyId(tpl.workflow_id);
    try {
      await api.instantiateWorkflow(tpl.workflow_id, {
        scope,
        ...(spaceId ? { space_id: spaceId } : {}),
      });
      toast.success(`Enabled "${tpl.name}"`);
      setTab("agents");
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not enable template");
    } finally {
      setBusyId(null);
    }
  };
  return { loadAll, busyId, handleToggleEnabled, handleRunNow, handleDeleteWorkflow, handleInstantiate };
}

export function useWorkflowActions({
  onOpenSpace,
  isPlatformAdmin,
  setWfModalOpen,
  wfForm,
  setWfForm,
  editing,
  sourceForm,
  workflowData,
}: UseWorkflowActionsOptions) {
  const { loadAll, busyId, handleToggleEnabled, handleRunNow, handleDeleteWorkflow, handleInstantiate } =
    useWorkflowRunActions(onOpenSpace, workflowData);
  const [wfSaving, setWfSaving] = useState(false);
  const { handleSaveWorkflow, srcSaving, handleCreateSource } = useWorkflowSaves({
    isPlatformAdmin,
    setWfModalOpen,
    wfForm,
    setWfForm,
    editing,
    sourceForm,
    loadAll,
    wfSaving,
    setWfSaving,
  });
  const copyIngestUrl = (sourceId: string) => {
    const url = `${window.location.origin}/api/events/ingest/${encodeURIComponent(sourceId)}`;
    void navigator.clipboard.writeText(url).then(
      () => toast.success("Copied webhook ingest URL"),
      () => toast.info(url),
    );
  };
  return {
    busyId,
    handleToggleEnabled,
    handleRunNow,
    handleDeleteWorkflow,
    handleInstantiate,
    wfSaving,
    handleSaveWorkflow,
    srcSaving,
    handleCreateSource,
    copyIngestUrl,
  };
}
