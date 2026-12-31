import {
  type Person,
  type EventSource,
  type BusEvent,
  type WorkflowAgent,
  type WorkflowStateEntry,
  type WorkflowRun,
  api,
} from "@/lib/api";
import { type Dispatch, type SetStateAction, useState, useCallback, useEffect, useMemo } from "react";
import { toast } from "sonner";

export type WorkflowsTab = "agents" | "templates" | "events";
export function useWorkflowData(
  me: Person,
  focusWorkflowId: string | undefined,
): {
  loading: boolean;
  sources: EventSource[];
  busEvents: BusEvent[];
  loadAll: () => Promise<void>;
  tab: WorkflowsTab;
  setTab: Dispatch<SetStateAction<WorkflowsTab>>;
  activeAgents: WorkflowAgent[];
  templates: WorkflowAgent[];
  inspectState: WorkflowStateEntry[];
  inspectWf: WorkflowAgent | null;
  setInspectWf: Dispatch<SetStateAction<WorkflowAgent | null>>;
  inspectRuns: WorkflowRun[];
  openInspect: (wf: WorkflowAgent) => Promise<void>;
} {
  const [loading, setLoading] = useState(true);
  const [workflows, setWorkflows] = useState<WorkflowAgent[]>([]);
  const [sources, setSources] = useState<EventSource[]>([]);
  const [busEvents, setBusEvents] = useState<BusEvent[]>([]);
  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [wfs, srcs, evs] = await Promise.all([
        api.workflows(),
        api.eventSources().catch(() => []),
        api.busEvents({ limit: 30 }).catch(() => []),
      ]);
      setWorkflows(wfs);
      setSources(srcs);
      setBusEvents(evs);
    } catch (err) {
      toast.error((err as Error).message || "Could not load workflows");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadAll();
  }, [loadAll, me.principal_id]);
  const found = Boolean(focusWorkflowId) && workflows.some((w) => w.workflow_id === focusWorkflowId);
  const [tab, setTab] = useState<WorkflowsTab>("agents");
  useEffect(() => {
    if (!found || !focusWorkflowId) return;
    setTab("agents");
    document
      .querySelector(`[data-workflow-id="${CSS.escape(focusWorkflowId)}"]`)
      ?.scrollIntoView({ block: "center" });
  }, [found, focusWorkflowId]);
  const activeAgents = useMemo(() => workflows.filter((w) => w.scope !== "template"), [workflows]);
  const templates = useMemo(() => workflows.filter((w) => w.scope === "template"), [workflows]);
  const [inspectState, setInspectState] = useState<WorkflowStateEntry[]>([]);
  const [inspectWf, setInspectWf] = useState<WorkflowAgent | null>(null);
  const [inspectRuns, setInspectRuns] = useState<WorkflowRun[]>([]);
  const openInspect = async (wf: WorkflowAgent) => {
    setInspectWf(wf);
    setInspectRuns([]);
    setInspectState([]);
    try {
      const [runs, st] = await Promise.all([
        api.workflowRuns(wf.workflow_id, 20),
        api.workflowState(wf.workflow_id),
      ]);
      setInspectRuns(runs);
      setInspectState(st);
    } catch (err) {
      toast.error((err as Error).message || "Could not load workflow details");
    }
  };
  return {
    loading,
    sources,
    busEvents,
    loadAll,
    tab,
    setTab,
    activeAgents,
    templates,
    inspectState,
    inspectWf,
    setInspectWf,
    inspectRuns,
    openInspect,
  };
}
