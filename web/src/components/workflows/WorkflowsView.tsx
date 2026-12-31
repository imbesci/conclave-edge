import { Plus, RefreshCw } from "lucide-react";
import { type Dispatch, type SetStateAction, useMemo, useState } from "react";

import { type Person, type Space, type WorkflowAgent } from "@/lib/api";
import { can, divisionsWith } from "@/lib/account/access";
import { Button } from "../ui/Button";
import { Page } from "../ui/Page";
import { EMPTY_WORKFLOW } from "./workflows-types";
import { formOf } from "./workflows-helpers";
import { useWorkflowData } from "./hooks/useWorkflowData";
import { useSourceForm } from "./hooks/useSourceForm";
import { useWorkflowActions } from "./hooks/useWorkflowActions";
import { WorkflowList } from "./WorkflowList";
import { WorkflowTemplateList } from "./WorkflowTemplateList";
import { EventSourcesPanel } from "./EventSourcesPanel";
import { WorkflowRunsModal } from "./WorkflowRunsModal";
import { WorkflowEditorModal } from "./WorkflowEditorModal";
import { NewSourceModal } from "./NewSourceModal";

type WorkflowsViewProps = {
  me: Person;
  spaces: Space[];
  focusWorkflowId?: string;
  onOpenSpace: (spaceId: string) => void;
};

type RefreshButtonProps = {
  canManageAdmin: boolean;
  openNewWorkflow: () => void;
  openNewSourceModal: () => void;
  workflowData: ReturnType<typeof useWorkflowData>;
};

function RefreshButton({
  canManageAdmin,
  openNewWorkflow,
  openNewSourceModal,
  workflowData,
}: RefreshButtonProps) {
  const { loading, loadAll, tab } = workflowData;

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        title="Refresh"
        aria-label="Refresh"
        disabled={loading}
        onClick={() => void loadAll()}
      >
        <RefreshCw size={14} className={loading ? "animate-spin" : undefined} />
      </Button>
      {tab === "events" && canManageAdmin ? (
        <Button variant="accent" onClick={openNewSourceModal}>
          <Plus size={14} /> New event source
        </Button>
      ) : (
        <Button variant="accent" onClick={openNewWorkflow}>
          <Plus size={14} /> New workflow
        </Button>
      )}
    </>
  );
}

type WorkflowSectionTabsProps = {
  workflowData: ReturnType<typeof useWorkflowData>;
};

function WorkflowSectionTabs({ workflowData }: WorkflowSectionTabsProps) {
  const { sources, tab, setTab, activeAgents, templates } = workflowData;

  return (
    <div className="page-filters">
      <div className="seg" role="tablist" aria-label="Workflow sections">
        {(
          [
            ["agents", "Running", activeAgents.length],
            ["templates", "Templates", templates.length],
            ["events", "Event sources", sources.length],
          ] as const
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "on" : undefined}
            onClick={() => setTab(id)}
          >
            {label}
            {count > 0 && <span className="seg-count">{count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

type WorkflowsPageProps = {
  props: WorkflowsViewProps;
  isPlatformAdmin: boolean;
  canManageAdmin: boolean;
  spaceName: (id?: string | null) => string;
  editing: WorkflowAgent | null;
  wfModalOpen: boolean;
  setWfModalOpen: Dispatch<SetStateAction<boolean>>;
  wfForm: {
    name: string;
    description: string;
    scope: WorkflowAgent["scope"];
    space_id: string;
    division_id: string;
    instructions: string;
    write_policy: WorkflowAgent["write_policy"];
    approver_mode: WorkflowAgent["approver_mode"];
    output_mode: WorkflowAgent["output_mode"];
    cron_expr: string;
    timezone: string;
    event_pattern: string;
    source_filter: string;
    debounce_seconds: number;
  };
  setWfForm: Dispatch<
    SetStateAction<{
      name: string;
      description: string;
      scope: WorkflowAgent["scope"];
      space_id: string;
      division_id: string;
      instructions: string;
      write_policy: WorkflowAgent["write_policy"];
      approver_mode: WorkflowAgent["approver_mode"];
      output_mode: WorkflowAgent["output_mode"];
      cron_expr: string;
      timezone: string;
      event_pattern: string;
      source_filter: string;
      debounce_seconds: number;
    }>
  >;
  openNewWorkflow: () => void;
  openEditWorkflow: (wf: WorkflowAgent) => void;
  sourceForm: ReturnType<typeof useSourceForm>;
  workflowData: ReturnType<typeof useWorkflowData>;
  workflowActions: ReturnType<typeof useWorkflowActions>;
};

function WorkflowsPage({
  props,
  isPlatformAdmin,
  canManageAdmin,
  spaceName,
  editing,
  wfModalOpen,
  setWfModalOpen,
  wfForm,
  setWfForm,
  openNewWorkflow,
  openEditWorkflow,
  sourceForm,
  workflowData,
  workflowActions,
}: WorkflowsPageProps) {
  const { spaces, focusWorkflowId, onOpenSpace } = props;
  const { openNewSourceModal, memberSpaces, divisionSpaces } = sourceForm;
  const { tab, activeAgents, templates, openInspect } = workflowData;
  const {
    busyId,
    handleInstantiate,
    wfSaving,
    handleSaveWorkflow,
    srcSaving,
    handleCreateSource,
    copyIngestUrl,
  } = workflowActions;
  return (
    <Page
      hub="workflows"
      testId="workflows-view"
      actions={
        <RefreshButton
          canManageAdmin={canManageAdmin}
          openNewWorkflow={openNewWorkflow}
          openNewSourceModal={openNewSourceModal}
          workflowData={workflowData}
        />
      }
    >
      <WorkflowSectionTabs workflowData={workflowData} />

      {tab === "agents" && (
        <WorkflowList
          spaces={spaces}
          focusWorkflowId={focusWorkflowId}
          openNewWorkflow={openNewWorkflow}
          openEditWorkflow={openEditWorkflow}
          activeAgents={activeAgents}
          openInspect={openInspect}
          workflowActions={workflowActions}
        />
      )}

      {tab === "templates" && (
        <WorkflowTemplateList
          openEditWorkflow={openEditWorkflow}
          templates={templates}
          busyId={busyId}
          handleInstantiate={handleInstantiate}
        />
      )}

      {tab === "events" && (
        <EventSourcesPanel
          canManageAdmin={canManageAdmin}
          workflowData={workflowData}
          copyIngestUrl={copyIngestUrl}
        />
      )}

      <WorkflowRunsModal spaces={spaces} onOpenSpace={onOpenSpace} workflowData={workflowData} />

      <WorkflowEditorModal
        canManageAdmin={canManageAdmin}
        spaceName={spaceName}
        wfModalOpen={wfModalOpen}
        setWfModalOpen={setWfModalOpen}
        wfForm={wfForm}
        setWfForm={setWfForm}
        editing={editing}
        memberSpaces={memberSpaces}
        divisionSpaces={divisionSpaces}
        wfSaving={wfSaving}
        handleSaveWorkflow={handleSaveWorkflow}
      />

      <NewSourceModal
        isPlatformAdmin={isPlatformAdmin}
        sourceForm={sourceForm}
        srcSaving={srcSaving}
        handleCreateSource={handleCreateSource}
      />
    </Page>
  );
}

export function WorkflowsView(props: WorkflowsViewProps) {
  const { me, spaces, focusWorkflowId, onOpenSpace } = props;
  const isPlatformAdmin = can(me, "automations.manage");
  const adminDivisions = useMemo(() => new Set(divisionsWith(me, "automations.manage")), [me]);
  const canManageAdmin = isPlatformAdmin || adminDivisions.size > 0;
  const spaceName = (id?: string | null) => spaces.find((s) => s.space_id === id)?.name || id || "";
  const [editing, setEditing] = useState<WorkflowAgent | null>(null);
  const [wfModalOpen, setWfModalOpen] = useState(false);
  const [wfForm, setWfForm] = useState(EMPTY_WORKFLOW);
  const openNewWorkflow = () => {
    if (editing) setWfForm(EMPTY_WORKFLOW);
    setEditing(null);
    setWfModalOpen(true);
  };
  const openEditWorkflow = (wf: WorkflowAgent) => {
    setWfForm(formOf(wf));
    setEditing(wf);
    setWfModalOpen(true);
  };
  const sourceForm = useSourceForm(spaces, isPlatformAdmin, adminDivisions);
  const workflowData = useWorkflowData(me, focusWorkflowId);
  const workflowActions = useWorkflowActions({
    onOpenSpace,
    isPlatformAdmin,
    setWfModalOpen,
    wfForm,
    setWfForm,
    editing,
    sourceForm,
    workflowData,
  });
  return (
    <WorkflowsPage
      props={props}
      isPlatformAdmin={isPlatformAdmin}
      canManageAdmin={canManageAdmin}
      spaceName={spaceName}
      editing={editing}
      wfModalOpen={wfModalOpen}
      setWfModalOpen={setWfModalOpen}
      wfForm={wfForm}
      setWfForm={setWfForm}
      openNewWorkflow={openNewWorkflow}
      openEditWorkflow={openEditWorkflow}
      sourceForm={sourceForm}
      workflowData={workflowData}
      workflowActions={workflowActions}
    />
  );
}
