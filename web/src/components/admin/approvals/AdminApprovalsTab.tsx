import { ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  api,
  type ApprovalPolicy,
  type ApprovalRole,
  type Division,
  type PlatformConfig,
  type Space,
  type ToolApprovalEntry,
} from "@/lib/api";
import { type CatalogServer, toolInWords } from "@/lib/agents/tool-choice";
import { humanToolName } from "@/lib/format/tools";
import { type GroupOption } from "../pickers/AdmissionPicker";
import { useToolCatalog } from "../pickers/useToolCatalog";
import { AdminFilterBar } from "../shared/AdminPrimitives";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";
import { type PolicyFormState, PAGE_SIZE } from "./approvals-types";
import { useRuleActions } from "./hooks/useRuleActions";
import { useToolApprovals } from "./hooks/useToolApprovals";
import { useRuleFilters } from "./hooks/useRuleFilters";
import { useRuleEditor } from "./hooks/useRuleEditor";
import { ApprovalsViewTabs } from "./ApprovalsViewTabs";
import { ToolApprovalGroups } from "./ToolApprovalGroups";
import { RuleEditorModal } from "./RuleEditorModal";
import { SimulatorModal } from "./SimulatorModal";
import { ApprovalRulesPanel } from "./ApprovalRulesPanel";

type AdminApprovalsTabProps = {
  policies: ApprovalPolicy[];
  divisions: Division[];
  spaces: Space[];
  platform?: PlatformConfig;
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  onChanged: () => void;
};

function useRuleOptions(
  isPlatform: boolean,
  isCompliance: boolean,
  servers: CatalogServer[],
): {
  exampleOf: (pattern: string) => string;
  groupOptions: (chosen: string[]) => { id: string; label: string }[];
  defaultTier: PolicyFormState["owner_tier"];
  roles: ApprovalRole[] | null;
  nameOfRole: (id?: string) => string | undefined;
} {
  const exampleOf = (pattern: string) =>
    pattern.endsWith(".*")
      ? (servers.find((s) => pattern === `${s.server_id}.*`)?.tools[0]?.name ?? "actions.email_send")
      : pattern;
  const [groups, setGroups] = useState<GroupOption[]>([]);
  useEffect(() => {
    api
      .groupNames()
      .then(setGroups)
      .catch(() => undefined);
  }, []);
  const groupOptions = (chosen: string[]) => [
    ...groups.map((g) => ({ id: g.group_id, label: g.display_name })),
    ...chosen
      .filter((id) => !groups.some((g) => g.group_id === id))
      .map((id) => ({ id, label: id, about: "Not in the directory" })),
  ];
  const defaultTier: PolicyFormState["owner_tier"] = isPlatform
    ? "platform"
    : isCompliance
      ? "compliance"
      : "division";
  const [roles, setRoles] = useState<ApprovalRole[] | null>(null);
  const nameOfRole = (id?: string) => roles?.find((r) => r.role_id === id)?.name ?? id;
  useEffect(() => {
    api
      .approvalRoles()
      .then(setRoles)
      .catch(() => setRoles([]));
  }, []);
  return { exampleOf, groupOptions, defaultTier, roles, nameOfRole };
}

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

export function AdminApprovalsTab({
  policies,
  divisions,
  spaces,
  platform,
  isPlatform,
  isCompliance,
  adminDivisions,
  onChanged,
}: AdminApprovalsTabProps) {
  const toolApprovalsState = useToolApprovals();
  const { setToolRows, toolCounts } = toolApprovalsState;
  const [busyTool, setBusyTool] = useState<string | null>(null);
  const toggleToolApproval = async (row: ToolApprovalEntry) => {
    const nextMode = row.effective_mode === "required" ? "none" : "required";
    setBusyTool(row.tool);
    try {
      const updated = await api.setToolApproval(
        row.tool,
        nextMode,
        nextMode === "required"
          ? "Promoted to require Temporal approval"
          : "Unpromoted to auto-run without confirmation",
      );
      setToolRows((prev) => prev.map((x) => (x.tool === row.tool ? { ...x, ...updated } : x)));
      const msg =
        nextMode === "required"
          ? `Promoted "${row.tool}" to require approval (Temporal)`
          : `Unpromoted "${row.tool}" to run without confirmation`;
      setNotice(msg);
      toast.success(msg);
    } catch (err) {
      toast.error((err as Error).message || "Could not update tool approval mode");
    } finally {
      setBusyTool(null);
    }
  };
  const resetToolApproval = async (row: ToolApprovalEntry) => {
    setBusyTool(row.tool);
    try {
      const updated = await api.resetToolApproval(row.tool);
      setToolRows((prev) => prev.map((x) => (x.tool === row.tool ? { ...x, ...updated } : x)));
      const msg = `Reset "${row.tool}" back to default (${updated.default_mode === "required" ? "Approval needed" : "No approval"})`;
      setNotice(msg);
      toast.success(msg);
    } catch (err) {
      toast.error((err as Error).message || "Could not reset tool approval mode");
    } finally {
      setBusyTool(null);
    }
  };
  const { servers: catalog, failed: noCatalog } = useToolCatalog(platform);
  const servers = useMemo(() => catalog ?? [], [catalog]);
  const nameOfTool = (pattern: string) => toolInWords(servers, pattern) ?? humanToolName(pattern);
  const { exampleOf, groupOptions, defaultTier, roles, nameOfRole } = useRuleOptions(
    isPlatform,
    isCompliance,
    servers,
  );
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [tierFilter, setTierFilter] = useState<"all" | "platform" | "compliance" | "division">("all");
  const [divFilter, setDivFilter] = useState("all");
  const [search, setSearch] = useState("");
  useEffect(() => setVisibleLimit(PAGE_SIZE), [statusFilter, tierFilter, divFilter, search]);
  const ruleFilters = useRuleFilters({
    policies,
    adminDivisions,
    defaultTier,
    statusFilter,
    tierFilter,
    divFilter,
    search,
    visibleLimit,
  });
  const { counts, form, setForm } = ruleFilters;
  const domain = form.arg_rules.external_domain || (form.arg_rules.external_domain === "" ? "" : undefined);
  const [modalOpen, setModalOpen] = useState(false);
  const ruleEditor = useRuleEditor({
    divisions,
    isPlatform,
    adminDivisions,
    exampleOf,
    defaultTier,
    setForm,
    setModalOpen,
  });
  const { editing, openCreate, openEdit, sim, setSimResult, openSimulatorFor } = ruleEditor;
  const [notice, setNotice] = useState<string | null>(null);
  const ruleActions = useRuleActions({
    divisions,
    spaces,
    platform,
    onChanged,
    servers,
    nameOfTool,
    roles,
    nameOfRole,
    form,
    setModalOpen,
    sim,
    setSimResult,
    setNotice,
  });

  const [section, setSection] = useState<"rules" | "tools">("rules");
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
