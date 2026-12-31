import { ShieldCheck } from "lucide-react";

import {
  type ApprovalPolicy,
  type Division,
  type PlatformConfig,
  type Space,
  type ToolApprovalEntry,
} from "@/lib/api";
import { AdminFilterBar } from "../shared/AdminPrimitives";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";
import { useToolApprovals } from "./hooks/useToolApprovals";
import { ApprovalsViewTabs } from "./ApprovalsViewTabs";
import { ToolApprovalGroups } from "./ToolApprovalGroups";
import { RuleEditorModal } from "./RuleEditorModal";
import { SimulatorModal } from "./SimulatorModal";
import { ApprovalRulesPanel } from "./ApprovalRulesPanel";
import { useRuleList } from "./useRuleList";
import { useToolApprovalRules } from "./useToolApprovalRules";

export type AdminApprovalsTabProps = {
  policies: ApprovalPolicy[];
  divisions: Division[];
  spaces: Space[];
  platform?: PlatformConfig;
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  onChanged: () => void;
};

type ToolFilterBarProps = {
  toolApprovalsState: ReturnType<typeof useToolApprovals>;
};

function ToolFilterBar({ toolApprovalsState }: ToolFilterBarProps) {
  const { toolCounts, toolModeFilter, setToolModeFilter, toolSearch, setToolSearch } = toolApprovalsState;

  return (
    <AdminFilterBar
      status={toolModeFilter}
      onStatusChange={setToolModeFilter}
      statusLabel="Filter tools by approval mode"
      statusTabs={[
        { id: "all", label: "All tools", count: toolCounts.all },
        { id: "required", label: "Approval needed (Temporal)", count: toolCounts.required },
        { id: "none", label: "No approval", count: toolCounts.none },
        { id: "overridden", label: "Overridden", count: toolCounts.overridden },
      ]}
      search={toolSearch}
      onSearchChange={setToolSearch}
      searchPlaceholder="Search tools (e.g. monitors, grids, email)"
      searchAriaLabel="Search tool approval modes"
    />
  );
}

type ToolApprovalPanelProps = {
  toolApprovalsState: ReturnType<typeof useToolApprovals>;
  busyTool: string | null;
  toggleToolApproval: (row: ToolApprovalEntry) => Promise<void>;
  resetToolApproval: (row: ToolApprovalEntry) => Promise<void>;
};

function ToolApprovalPanel({
  toolApprovalsState,
  busyTool,
  toggleToolApproval,
  resetToolApproval,
}: ToolApprovalPanelProps) {
  const { toolRows, toolsLoading, groupedTools } = toolApprovalsState;

  return (
    <div data-testid="conclave-tool-approval-modes" className="flex flex-col gap-3">
      <ToolFilterBar toolApprovalsState={toolApprovalsState} />

      {toolsLoading && toolRows.length === 0 ? (
        <div className="py-8 text-center text-sm text-[var(--muted-foreground)]">
          Loading tool approval settings…
        </div>
      ) : groupedTools.length === 0 ? (
        <AdminEmptyState
          icon={<ShieldCheck size={22} />}
          title="No tools match these filters"
          description="Try clearing the search query or switching to All tools."
        />
      ) : (
        <ToolApprovalGroups
          groupedTools={groupedTools}
          busyTool={busyTool}
          toggleToolApproval={toggleToolApproval}
          resetToolApproval={resetToolApproval}
        />
      )}
    </div>
  );
}

type ApprovalSettingsProps = {
  props: AdminApprovalsTabProps;
  toolApprovalRules: ReturnType<typeof useToolApprovalRules>;
  toolCounts: { all: number; required: number; none: number; overridden: number };
  ruleList: ReturnType<typeof useRuleList>;
  counts: { active: number; paused: number; all: number };
};

type RulesSectionProps = {
  props: ApprovalSettingsProps["props"];
  ruleList: ApprovalSettingsProps["ruleList"];
  nameOfTool: (pattern: string) => string;
  nameOfRole: (id?: string) => string | undefined;
};

function RulesSection({ props, ruleList, nameOfTool, nameOfRole }: RulesSectionProps) {
  const { divisions, isPlatform, isCompliance, adminDivisions } = props;
  const {
    visibleLimit,
    setVisibleLimit,
    statusFilter,
    setStatusFilter,
    tierFilter,
    setTierFilter,
    divFilter,
    setDivFilter,
    search,
    setSearch,
    ruleFilters,
    ruleActions,
    ruleEditor,
  } = ruleList;
  const { openCreate, openEdit, openSimulatorFor } = ruleEditor;
  return (
    <ApprovalRulesPanel
      divisions={divisions}
      isPlatform={isPlatform}
      isCompliance={isCompliance}
      adminDivisions={adminDivisions}
      nameOfTool={nameOfTool}
      nameOfRole={nameOfRole}
      visibleLimit={visibleLimit}
      setVisibleLimit={setVisibleLimit}
      statusFilter={statusFilter}
      setStatusFilter={setStatusFilter}
      tierFilter={tierFilter}
      setTierFilter={setTierFilter}
      divFilter={divFilter}
      setDivFilter={setDivFilter}
      search={search}
      setSearch={setSearch}
      ruleFilters={ruleFilters}
      openCreate={openCreate}
      openEdit={openEdit}
      openSimulatorFor={openSimulatorFor}
      ruleActions={ruleActions}
    />
  );
}

function ApprovalSettings({ props, toolApprovalRules, toolCounts, ruleList, counts }: ApprovalSettingsProps) {
  const { divisions, spaces, isPlatform, isCompliance, adminDivisions } = props;
  const {
    toolApprovalsState,
    busyTool,
    toggleToolApproval,
    resetToolApproval,
    notice,
    setNotice,
    noCatalog,
    servers,
    nameOfTool,
    ruleOptions,
  } = toolApprovalRules;
  const { groupOptions, roles, nameOfRole } = ruleOptions;
  const { ruleFilters, domain, modalOpen, setModalOpen, ruleEditor, ruleActions, section, setSection } =
    ruleList;
  const { editing } = ruleEditor;
  return (
    <div data-testid="conclave-admin-approvals-tab" className="flex flex-col gap-3">
      {notice && (
        <AdminAlertBanner tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </AdminAlertBanner>
      )}

      <ApprovalsViewTabs toolCounts={toolCounts} counts={counts} section={section} setSection={setSection} />

      {section === "tools" ? (
        <ToolApprovalPanel
          toolApprovalsState={toolApprovalsState}
          busyTool={busyTool}
          toggleToolApproval={toggleToolApproval}
          resetToolApproval={resetToolApproval}
        />
      ) : (
        <RulesSection props={props} ruleList={ruleList} nameOfTool={nameOfTool} nameOfRole={nameOfRole} />
      )}

      <RuleEditorModal
        divisions={divisions}
        spaces={spaces}
        isPlatform={isPlatform}
        isCompliance={isCompliance}
        adminDivisions={adminDivisions}
        noCatalog={noCatalog}
        servers={servers}
        groupOptions={groupOptions}
        roles={roles}
        ruleFilters={ruleFilters}
        domain={domain}
        modalOpen={modalOpen}
        setModalOpen={setModalOpen}
        editing={editing}
        ruleActions={ruleActions}
      />

      <SimulatorModal
        divisions={divisions}
        servers={servers}
        groupOptions={groupOptions}
        nameOfRole={nameOfRole}
        ruleEditor={ruleEditor}
        ruleActions={ruleActions}
      />
    </div>
  );
}

export function AdminApprovalsTab(props: AdminApprovalsTabProps) {
  const { platform, isPlatform, isCompliance } = props;
  const toolApprovalRules = useToolApprovalRules(platform, isPlatform, isCompliance);
  const { toolApprovalsState } = toolApprovalRules;
  const { toolCounts } = toolApprovalsState;
  const ruleList = useRuleList(props, toolApprovalRules);
  const { ruleFilters } = ruleList;
  const { counts } = ruleFilters;
  return (
    <ApprovalSettings
      props={props}
      toolApprovalRules={toolApprovalRules}
      toolCounts={toolCounts}
      ruleList={ruleList}
      counts={counts}
    />
  );
}
