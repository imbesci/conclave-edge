import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Copy,
  FlaskConical,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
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
import { type CatalogServer, toolInWords } from "@/lib/tool-choice";
import { cn, humanToolName, stageWords } from "@/lib/utils";
import { Menu, MenuItem } from "../ui/Menu";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import { PickField, PickList, ToolSelect, useToolCatalog, type GroupOption } from "./AdminPickers";
import {
  AdminAlertBanner,
  AdminCard,
  AdminCardHeader,
  AdminEmptyState,
  AdminField,
  AdminFieldset,
  AdminFilterBar,
  AdminMetaGrid,
  AdminMetaItem,
  AdminShowMore,
  AdminToggle,
  ConfirmDeleteAction,
} from "./AdminPrimitives";

type StageDraft = ApprovalPolicy["stages"][number];
type PolicyFormState = {
  policy_id?: string;
  name: string;
  description: string;
  owner_tier: "platform" | "compliance" | "division";
  division_id: string;
  space_kind: "" | "personal" | "private" | "division";
  space_id: string;
  tool_pattern: string;
  require_when_untrusted_only: boolean;
  label_groups: string[];
  arg_rules: Record<string, unknown>;
  ttl_minutes: string;
  stages: StageDraft[];
  enabled: boolean;
};

const PAGE_SIZE = 30;
const STAGE_NUM_CLS =
  "inline-flex h-[15px] w-[15px] items-center justify-center rounded-full bg-[var(--primary)] text-[10px] font-bold text-[var(--primary-foreground)]";

const TTLS = [60, 240, 480, 1440, 4320, 10080];
const RECIPIENTS = [2, 3, 5, 10, 25, 50, 100];
const MB = 1024 * 1024;
const SIZES = [100 * 1024, MB, 10 * MB, 50 * MB];
const sizeInWords = (n: number) =>
  n % MB === 0 ? `${n / MB} MB` : n % 1024 === 0 ? `${n / 1024} KB` : `${n} bytes`;
const listOf = (raw: string) =>
  raw
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

const asPattern = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function wordsOf(pattern: unknown): string | null {
  if (typeof pattern !== "string") return "";
  const words = pattern.replace(/\\([.*+?^${}()|[\]\\])/g, "$1");
  return asPattern(words) === pattern ? words : null;
}

function MaybeNumber({
  none,
  presets,
  words,
  value,
  onChange,
}: {
  none: string;
  presets: number[];
  words: (n: number) => string;
  value: unknown;
  onChange: (n: number | undefined) => void;
}) {
  const now = value === undefined ? "" : String(value);
  const all = [...new Set([...presets, ...(now ? [Number(now)] : [])])].sort((a, b) => a - b);
  return (
    <select value={now} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : undefined)}>
      <option value="">{none}</option>
      {all.map((n) => (
        <option key={n} value={n}>
          {words(n)}
        </option>
      ))}
    </select>
  );
}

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

const canManagePolicy = (
  p: ApprovalPolicy,
  isPlatform: boolean,
  isCompliance: boolean,
  adminDivisions: string[],
) =>
  p.owner_tier === "platform"
    ? isPlatform
    : p.owner_tier === "compliance"
      ? isCompliance
      : isCompliance || Boolean(p.division_id && adminDivisions.includes(p.division_id));

function formatArgRulesBadges(rules?: Record<string, unknown>): string[] {
  if (!rules || typeof rules !== "object") return [];
  return Object.entries(rules).flatMap(([k, v]) => {
    if (k === "min_recipients") return [`Recipients ≥ ${v}`];
    if (k === "min_bytes") return [`${sizeInWords(Number(v))} or more`];
    if (k === "external_domain")
      return v ? [typeof v === "string" ? `To ${v.replace(/^@/, "")}` : "To an email address"] : [];
    if (k === "subject_regex") return [`Subject has “${wordsOf(v) ?? String(v)}”`];
    if (k === "max_recipients") return [`Recipients ≤ ${v}`];
    if (k === "external_only" || k === "external_recipient_only") return v ? ["External recipients"] : [];
    if (k === "min_amount") return [`Amount ≥ ${v}`];
    return [`${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`];
  });
}

function duration(minutes: number): string {
  const [n, unit] =
    minutes % 1440 === 0
      ? [minutes / 1440, "day"]
      : minutes % 60 === 0
        ? [minutes / 60, "hour"]
        : [minutes, "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

function useToolApprovals(): {
  toolRows: ToolApprovalEntry[];
  setToolRows: Dispatch<SetStateAction<ToolApprovalEntry[]>>;
  toolsLoading: boolean;
  toolCounts: { all: number; required: number; none: number; overridden: number };
  toolModeFilter: "required" | "none" | "all" | "overridden";
  setToolModeFilter: Dispatch<SetStateAction<"required" | "none" | "all" | "overridden">>;
  toolSearch: string;
  setToolSearch: Dispatch<SetStateAction<string>>;
  groupedTools: { server_id: string; server_label: string; items: ToolApprovalEntry[] }[];
} {
  const [toolRows, setToolRows] = useState<ToolApprovalEntry[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const loadToolApprovals = useCallback(async () => {
    setToolsLoading(true);
    try {
      const rows = await api.toolApprovals();
      setToolRows(Array.isArray(rows) ? rows : []);
    } catch {
    } finally {
      setToolsLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadToolApprovals();
  }, [loadToolApprovals]);
  const toolCounts = useMemo(() => {
    let required = 0,
      none = 0,
      overridden = 0;
    for (const r of toolRows) {
      if (r.effective_mode === "required") required++;
      else none++;
      if (r.overridden) overridden++;
    }
    return { all: toolRows.length, required, none, overridden };
  }, [toolRows]);
  const [toolModeFilter, setToolModeFilter] = useState<"all" | "required" | "none" | "overridden">("all");
  const [toolSearch, setToolSearch] = useState("");
  const groupedTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    const groups = new Map<string, { server_id: string; server_label: string; items: ToolApprovalEntry[] }>();
    for (const r of toolRows) {
      if (toolModeFilter === "required" && r.effective_mode !== "required") continue;
      if (toolModeFilter === "none" && r.effective_mode !== "none") continue;
      if (toolModeFilter === "overridden" && !r.overridden) continue;
      if (
        q &&
        ![r.tool, r.label, r.server_label, r.server_id, r.description].some((s) =>
          (s ?? "").toLowerCase().includes(q),
        )
      )
        continue;
      const g = groups.get(r.server_id) ?? {
        server_id: r.server_id,
        server_label: r.server_label,
        items: [],
      };
      g.items.push(r);
      groups.set(r.server_id, g);
    }
    return [...groups.values()];
  }, [toolRows, toolModeFilter, toolSearch]);
  return {
    toolRows,
    setToolRows,
    toolsLoading,
    toolCounts,
    toolModeFilter,
    setToolModeFilter,
    toolSearch,
    setToolSearch,
    groupedTools,
  };
}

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

type UseRuleFiltersOptions = {
  policies: ApprovalPolicy[];
  adminDivisions: string[];
  defaultTier: PolicyFormState["owner_tier"];
  statusFilter: "active" | "paused" | "all";
  tierFilter: "division" | "all" | "compliance" | "platform";
  divFilter: string;
  search: string;
  visibleLimit: number;
};

function useRuleFilters({
  policies,
  adminDivisions,
  defaultTier,
  statusFilter,
  tierFilter,
  divFilter,
  search,
  visibleLimit,
}: UseRuleFiltersOptions) {
  const counts = useMemo(() => {
    let active = 0,
      paused = 0;
    for (const p of policies) p.enabled ? active++ : paused++;
    return { active, paused, all: policies.length };
  }, [policies]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return policies.filter((p) => {
      if (statusFilter === "active" && !p.enabled) return false;
      if (statusFilter === "paused" && p.enabled) return false;
      if (tierFilter !== "all" && p.owner_tier !== tierFilter) return false;
      if (
        divFilter !== "all" &&
        (divFilter === "__firmwide__" ? Boolean(p.division_id) : p.division_id !== divFilter)
      )
        return false;
      return (
        !q ||
        [p.name, p.description, p.tool_pattern, p.division_id ?? ""].some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [policies, statusFilter, tierFilter, divFilter, search]);
  const shown = filtered.slice(0, visibleLimit);
  const [form, setForm] = useState<PolicyFormState>({
    name: "",
    description: "",
    owner_tier: defaultTier,
    division_id: adminDivisions[0] ?? "",
    space_kind: "",
    space_id: "",
    tool_pattern: "actions.email_send",
    require_when_untrusted_only: false,
    label_groups: [],
    arg_rules: {},
    ttl_minutes: "",
    stages: [{ role: "requester" }],
    enabled: true,
  });
  const setRule = (key: string, value: unknown) =>
    setForm((f) => {
      const { [key]: _, ...rest } = f.arg_rules;
      return { ...f, arg_rules: value === undefined ? rest : { ...rest, [key]: value } };
    });
  return { counts, filtered, shown, form, setForm, setRule };
}

type UseRuleEditorOptions = {
  divisions: Division[];
  isPlatform: boolean;
  adminDivisions: string[];
  exampleOf: (pattern: string) => string;
  defaultTier: PolicyFormState["owner_tier"];
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
};

function useRuleEditor({
  divisions,
  isPlatform,
  adminDivisions,
  exampleOf,
  defaultTier,
  setForm,
  setModalOpen,
}: UseRuleEditorOptions) {
  const [editing, setEditing] = useState<ApprovalPolicy | null>(null);
  const openCreate = () => {
    setEditing(null);
    const divId = adminDivisions[0] ?? divisions[0]?.division_id ?? "";
    setForm({
      name: "",
      description: "",
      owner_tier: defaultTier,
      division_id: defaultTier === "division" ? divId : "",
      space_kind: "",
      space_id: "",
      tool_pattern: "actions.email_send",
      require_when_untrusted_only: false,
      label_groups: [],
      arg_rules: {},
      ttl_minutes: "",
      enabled: true,
      stages: [
        {
          role:
            defaultTier === "compliance"
              ? "compliance"
              : defaultTier === "division"
                ? "division_admin"
                : "requester",
          ...(defaultTier === "division" && divId ? { division_id: divId } : {}),
        },
      ],
    });
    setModalOpen(true);
  };
  const openEdit = (p: ApprovalPolicy, duplicate = false) => {
    setEditing(duplicate ? null : p);
    const manageableTier =
      duplicate && !isPlatform && p.owner_tier === "platform" ? defaultTier : p.owner_tier;
    setForm({
      policy_id: duplicate ? undefined : p.policy_id,
      name: duplicate ? `${p.name} (copy)` : p.name,
      description: p.description || "",
      owner_tier: manageableTier,
      division_id: p.division_id ?? (manageableTier === "division" ? (adminDivisions[0] ?? "") : ""),
      space_kind: p.space_kind ?? "",
      space_id: p.space_id ?? "",
      tool_pattern: p.tool_pattern,
      require_when_untrusted_only: Boolean(p.require_when_untrusted_only),
      label_groups: p.label_groups ?? [],
      arg_rules: p.arg_rules ?? {},
      ttl_minutes: p.ttl_minutes ? String(p.ttl_minutes) : "",
      stages: (p.stages?.length ? p.stages : [{ role: "requester" as const }]).map((s): StageDraft => ({
        role: s.role,
        ...(s.division_id ? { division_id: s.division_id } : {}),
        ...(s.role_id ? { role_id: s.role_id } : {}),
      })),
      enabled: p.enabled,
    });
    setModalOpen(true);
  };
  const [simOpen, setSimOpen] = useState(false);
  const [sim, setSim] = useState({
    tool: "actions.email_send",
    spaceKind: "private" as "personal" | "private" | "division",
    division: "",
    untrusted: false,
    labels: [] as string[],
    to: "",
    subject: "",
    bytes: undefined as number | undefined,
  });
  const [simResult, setSimResult] = useState<{
    required: boolean;
    matched_policies: { policy_id: string; name: string; owner_tier: string }[];
    stages: { role: string; division_id?: string; role_id?: string }[];
  } | null>(null);
  const openSimulatorFor = (p?: ApprovalPolicy) => {
    setSimResult(null);
    if (p) {
      setSim((s) => ({
        ...s,
        tool: exampleOf(p.tool_pattern),
        spaceKind: p.space_kind || "private",
        division: p.division_id || "",
        untrusted: Boolean(p.require_when_untrusted_only),
        labels: p.label_groups ?? [],
      }));
    }
    setSimOpen(true);
  };
  return {
    editing,
    openCreate,
    openEdit,
    simOpen,
    setSimOpen,
    sim,
    setSim,
    simResult,
    setSimResult,
    openSimulatorFor,
  };
}

type UseRuleActionsOptions = {
  divisions: Division[];
  spaces: Space[];
  platform: PlatformConfig | undefined;
  onChanged: () => void;
  servers: CatalogServer[];
  nameOfTool: (pattern: string) => string;
  roles: ApprovalRole[] | null;
  nameOfRole: (id?: string) => string | undefined;
  form: PolicyFormState;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  sim: {
    tool: string;
    spaceKind: "personal" | "private" | "division";
    division: string;
    untrusted: boolean;
    labels: string[];
    to: string;
    subject: string;
    bytes: number | undefined;
  };
  setSimResult: Dispatch<
    SetStateAction<{
      required: boolean;
      matched_policies: { policy_id: string; name: string; owner_tier: string }[];
      stages: { role: string; division_id?: string; role_id?: string }[];
    } | null>
  >;
  setNotice: Dispatch<SetStateAction<string | null>>;
};

function useRuleActions({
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
}: UseRuleActionsOptions) {
  const [saving, setSaving] = useState(false);
  const savePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.tool_pattern || saving) return;
    if (form.stages.some((s) => s.role === "access_role" && !s.role_id))
      return void toast.error("Choose which role has to approve");
    if (form.owner_tier === "division" && !form.division_id) return void toast.error("Choose the division.");
    setSaving(true);
    try {
      const parsedTtl = form.ttl_minutes.trim() ? Number(form.ttl_minutes.trim()) : null;
      await api.saveApprovalPolicy({
        ...(form.policy_id ? { policy_id: form.policy_id } : {}),
        name: form.name.trim(),
        description: form.description.trim(),
        owner_tier: form.owner_tier,
        division_id: form.division_id || null,
        space_kind: form.space_kind || null,
        space_id: form.space_id || null,
        tool_pattern: form.tool_pattern,
        require_when_untrusted_only: form.require_when_untrusted_only,
        label_groups: form.label_groups,
        arg_rules: form.arg_rules,
        ...(parsedTtl && Number.isFinite(parsedTtl) && parsedTtl > 0
          ? { ttl_minutes: Math.round(parsedTtl) }
          : {}),
        stages: form.stages.map((st) => ({
          role: st.role,
          ...((st.role === "division_admin" || st.role === "access_role") && st.division_id
            ? { division_id: st.division_id }
            : {}),
          ...(st.role === "access_role" ? { role_id: st.role_id } : {}),
        })),
        enabled: form.enabled,
      });
      const msg = `Approval rule saved (${form.name.trim()})`;
      setNotice(msg);
      toast.success(msg);
      setModalOpen(false);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not save approval rule");
    } finally {
      setSaving(false);
    }
  };
  const [busyId, setBusyId] = useState<string | null>(null);
  const toggleEnabled = async (p: ApprovalPolicy) => {
    setBusyId(p.policy_id);
    try {
      await api.toggleApprovalPolicy(p.policy_id, !p.enabled);
      const msg = p.enabled ? `Paused "${p.name}"` : `Enabled "${p.name}"`;
      setNotice(msg);
      toast.success(msg);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not update policy");
    } finally {
      setBusyId(null);
    }
  };
  const deletePolicy = async (p: ApprovalPolicy) => {
    setBusyId(p.policy_id);
    try {
      await api.deleteApprovalPolicy(p.policy_id);
      toast.success(`Deleted "${p.name}"`);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete policy");
    } finally {
      setBusyId(null);
    }
  };
  const [simRunning, setSimRunning] = useState(false);
  const runSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sim.tool.trim() || simRunning) return;
    setSimRunning(true);
    try {
      setSimResult(
        await api.simulateApproval({
          tool: sim.tool.trim(),
          space_kind: sim.spaceKind,
          division_id: sim.division || null,
          untrusted: sim.untrusted,
          label_groups: sim.labels,
          args: {
            ...(sim.to.trim() ? { to: listOf(sim.to) } : {}),
            ...(sim.subject.trim() ? { subject: sim.subject.trim() } : {}),
            ...(sim.bytes ? { bytes: sim.bytes } : {}),
          },
        }),
      );
    } catch (err) {
      toast.error((err as Error).message || "Simulation failed");
    } finally {
      setSimRunning(false);
    }
  };
  const simKillSwitchWarning = useMemo(() => {
    if (!platform || !sim.tool.trim()) return null;
    const tool = sim.tool.trim();
    const srv = tool.split(".")[0] ?? "";
    if (platform.actions_frozen && srv === "actions")
      return "Outgoing actions are stopped for the whole firm right now, so this is refused before any rule is looked at.";
    if ((platform.disabled_servers ?? []).includes(srv))
      return `${nameOfTool(tool)} is turned off for the whole firm right now.`;
    for (const pat of platform.disabled_tools ?? []) {
      const re = new RegExp(`^${pat.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
      if (re.test(tool)) return `${nameOfTool(tool)} is turned off for the whole firm right now.`;
    }
    return null;
  }, [platform, sim.tool, servers]);
  const heldBy = (st: StageDraft): number | undefined => {
    const holders = roles?.find((r) => r.role_id === st.role_id)?.holders;
    if (!holders) return undefined;
    const division = st.division_id || form.division_id;
    if (!division) return Object.values(holders).reduce((a, b) => a + b, 0);
    return (holders["*"] ?? 0) + (holders[division] ?? 0);
  };
  const plainEnglishPreview = useMemo(() => {
    const where = form.space_id
      ? `in ${spaces.find((x) => x.space_id === form.space_id)?.name ?? form.space_id}`
      : form.division_id
        ? `in ${divisions.find((d) => d.division_id === form.division_id)?.display_name ?? form.division_id}`
        : "anywhere in the firm";
    const kind = form.space_kind ? ` (${form.space_kind} rooms only)` : "";
    const when = form.require_when_untrusted_only ? ", after reading something from outside" : "";
    const who = form.stages.map((s) => stageWords(s, nameOfRole(s.role_id))).join(", then ");
    return `When an agent wants to use “${nameOfTool(form.tool_pattern)}” ${where}${kind}${when}, these people approve first: ${who || "nobody"}.`;
  }, [form, roles, servers, spaces, divisions]);
  return {
    saving,
    savePolicy,
    busyId,
    toggleEnabled,
    deletePolicy,
    simRunning,
    runSimulation,
    simKillSwitchWarning,
    heldBy,
    plainEnglishPreview,
  };
}

type ApprovalsViewTabsProps = {
  toolCounts: { all: number; required: number; none: number; overridden: number };
  counts: { active: number; paused: number; all: number };
  section: "rules" | "tools";
  setSection: Dispatch<SetStateAction<"rules" | "tools">>;
};

function ApprovalsViewTabs({ toolCounts, counts, section, setSection }: ApprovalsViewTabsProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
      <div
        className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
        role="tablist"
        aria-label="Approval configuration view"
      >
        <button
          type="button"
          role="tab"
          aria-selected={section === "rules"}
          onClick={() => setSection("rules")}
          className={cn(
            "rounded px-3 py-1 text-xs font-medium transition-colors",
            section === "rules"
              ? "bg-[var(--surface-1)] text-[var(--foreground)] shadow-sm"
              : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
          )}
        >
          Conditional rules ({counts.active})
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-tool-approval-modes"
          aria-selected={section === "tools"}
          onClick={() => setSection("tools")}
          className={cn(
            "rounded px-3 py-1 text-xs font-medium transition-colors",
            section === "tools"
              ? "bg-[var(--surface-1)] text-[var(--foreground)] shadow-sm"
              : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
          )}
        >
          Tool approval modes ({toolCounts.required} gated · {toolCounts.overridden} overridden)
        </button>
      </div>
      {section === "tools" && (
        <span className="text-xs text-[var(--muted-foreground)]">
          Promote any tool to pause for Temporal confirmation, or unpromote to auto-run (explicit Compliance
          rules always stay enforced).
        </span>
      )}
    </div>
  );
}

type ToolFilterBarProps = {
  toolCounts: { all: number; required: number; none: number; overridden: number };
  toolModeFilter: "required" | "none" | "all" | "overridden";
  setToolModeFilter: Dispatch<SetStateAction<"required" | "none" | "all" | "overridden">>;
  toolSearch: string;
  setToolSearch: Dispatch<SetStateAction<string>>;
};

function ToolFilterBar({
  toolCounts,
  toolModeFilter,
  setToolModeFilter,
  toolSearch,
  setToolSearch,
}: ToolFilterBarProps) {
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

type ToolApprovalGroupsProps = {
  groupedTools: { server_id: string; server_label: string; items: ToolApprovalEntry[] }[];
  busyTool: string | null;
  toggleToolApproval: (row: ToolApprovalEntry) => Promise<void>;
  resetToolApproval: (row: ToolApprovalEntry) => Promise<void>;
};

function ToolApprovalGroups({
  groupedTools,
  busyTool,
  toggleToolApproval,
  resetToolApproval,
}: ToolApprovalGroupsProps) {
  return (
    <div className="flex flex-col gap-3">
      {groupedTools.map((group) => (
        <AdminCard key={group.server_id}>
          <AdminCardHeader
            title={group.server_label}
            badges={
              <span className="lbl">
                {group.server_id} · {group.items.length} tool{group.items.length === 1 ? "" : "s"}
              </span>
            }
          />
          <div className="divide-y divide-[var(--border)]">
            {group.items.map((row) => {
              const isReq = row.effective_mode === "required";
              const isBusy = busyTool === row.tool;
              return (
                <div
                  key={row.tool}
                  data-testid={`tool-approval-row-${row.tool}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-medium text-[var(--foreground)]">
                        {row.tool}
                      </span>
                      <span className="text-xs text-[var(--muted-foreground)]">— {row.label}</span>
                      <Badge variant={isReq ? "default" : "secondary"}>
                        {isReq ? "Approval needed (Temporal)" : "No approval"}
                      </Badge>
                      {row.overridden && (
                        <Badge variant="outline">
                          Overridden (default: {row.default_mode === "required" ? "approval" : "none"})
                        </Badge>
                      )}
                    </div>
                    {row.overridden && row.updated_by && (
                      <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                        Set by {row.updated_by}
                        {row.reason ? ` · ${row.reason}` : ""}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {row.can_toggle && row.overridden && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        title="Reset to built-in default"
                        data-testid={`tool-approval-reset-${row.tool}`}
                        onClick={() => void resetToolApproval(row)}
                      >
                        <RotateCcw size={13} /> Reset
                      </Button>
                    )}
                    {row.can_toggle ? (
                      <Button
                        size="sm"
                        variant={isReq ? "outline" : "accent"}
                        disabled={isBusy}
                        data-testid={`tool-approval-toggle-${row.tool}`}
                        onClick={() => void toggleToolApproval(row)}
                      >
                        {isReq ? (
                          <>
                            <ArrowDownCircle size={13} /> Unpromote to auto-run
                          </>
                        ) : (
                          <>
                            <ArrowUpCircle size={13} /> Promote to approval
                          </>
                        )}
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted-foreground)]">
                        <Zap size={12} /> Read-only
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </AdminCard>
      ))}
    </div>
  );
}

type RuleFilterBarProps = {
  divisions: Division[];
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  statusFilter: "active" | "paused" | "all";
  setStatusFilter: Dispatch<SetStateAction<"active" | "paused" | "all">>;
  tierFilter: "division" | "all" | "compliance" | "platform";
  setTierFilter: Dispatch<SetStateAction<"division" | "all" | "compliance" | "platform">>;
  divFilter: string;
  setDivFilter: Dispatch<SetStateAction<string>>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  counts: { active: number; paused: number; all: number };
  openCreate: () => void;
  openSimulatorFor: (p?: ApprovalPolicy) => void;
};

function RuleFilterBar({
  divisions,
  isPlatform,
  isCompliance,
  adminDivisions,
  statusFilter,
  setStatusFilter,
  tierFilter,
  setTierFilter,
  divFilter,
  setDivFilter,
  search,
  setSearch,
  counts,
  openCreate,
  openSimulatorFor,
}: RuleFilterBarProps) {
  return (
    <AdminFilterBar
      status={statusFilter}
      onStatusChange={setStatusFilter}
      statusLabel="Filter approval rules by status"
      statusTabs={[
        { id: "active", label: "Active", count: counts.active },
        { id: "paused", label: "Paused", count: counts.paused },
        { id: "all", label: "All", count: counts.all },
      ]}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search rules"
      searchAriaLabel="Search approval policies"
      filters={
        <>
          <select
            className="admin-select-compact"
            aria-label="Filter by policy tier"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as typeof tierFilter)}
          >
            <option value="all">All tiers</option>
            <option value="platform">Platform</option>
            <option value="compliance">Compliance</option>
            <option value="division">Division</option>
          </select>
          <select
            className="admin-select-compact"
            aria-label="Filter by division"
            value={divFilter}
            onChange={(e) => setDivFilter(e.target.value)}
          >
            <option value="all">All divisions</option>
            <option value="__firmwide__">Firmwide only</option>
            {divisions.map((d) => (
              <option key={d.division_id} value={d.division_id}>
                {d.display_name}
              </option>
            ))}
          </select>
        </>
      }
      actions={
        <>
          <Button size="sm" variant="outline" onClick={() => openSimulatorFor()}>
            Try the rules
          </Button>
          {(isPlatform || isCompliance || adminDivisions.length > 0) && (
            <Button size="sm" variant="accent" onClick={openCreate}>
              <Plus size={13} /> New approval rule
            </Button>
          )}
        </>
      }
    />
  );
}

type ApprovalRuleListProps = {
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  nameOfTool: (pattern: string) => string;
  nameOfRole: (id?: string) => string | undefined;
  visibleLimit: number;
  setVisibleLimit: Dispatch<SetStateAction<number>>;
  filtered: ApprovalPolicy[];
  shown: ApprovalPolicy[];
  openEdit: (p: ApprovalPolicy, duplicate?: boolean) => void;
  openSimulatorFor: (p?: ApprovalPolicy) => void;
  busyId: string | null;
  toggleEnabled: (p: ApprovalPolicy) => Promise<void>;
  deletePolicy: (p: ApprovalPolicy) => Promise<void>;
};

function ApprovalRuleList({
  isPlatform,
  isCompliance,
  adminDivisions,
  nameOfTool,
  nameOfRole,
  visibleLimit,
  setVisibleLimit,
  filtered,
  shown,
  openEdit,
  openSimulatorFor,
  busyId,
  toggleEnabled,
  deletePolicy,
}: ApprovalRuleListProps) {
  return (
    <div className="flex flex-col gap-2.5">
      {shown.map((p) => {
        const manageable = canManagePolicy(p, isPlatform, isCompliance, adminDivisions);
        const isBusy = busyId === p.policy_id;
        const argBadges = formatArgRulesBadges(p.arg_rules);
        return (
          <AdminCard key={p.policy_id} paused={!p.enabled}>
            <AdminCardHeader
              title={p.name}
              badges={
                <>
                  <span className={cn("state lbl", p.enabled && "is-ok")}>
                    {p.enabled ? "Active" : "Paused"}
                  </span>
                  <span className="lbl">
                    {[
                      `${p.owner_tier[0]!.toUpperCase()}${p.owner_tier.slice(1)} rule`,
                      p.division_id,
                      p.space_kind && `${p.space_kind} spaces only`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </>
              }
              subtitle={p.description || undefined}
              actions={
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Test this rule in the policy simulator"
                    onClick={() => openSimulatorFor(p)}
                  >
                    Test
                  </Button>
                  {manageable && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => void toggleEnabled(p)}
                      >
                        {p.enabled ? "Pause" : "Enable"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => openEdit(p, false)}>
                        Edit
                      </Button>
                      <ConfirmDeleteAction
                        busy={isBusy}
                        onConfirm={() => deletePolicy(p)}
                        renderIdle={(arm) => (
                          <Menu label={`More for ${p.name}`} align="end">
                            <MenuItem icon={<Copy size={14} />} onClick={() => openEdit(p, true)}>
                              Duplicate
                            </MenuItem>
                            <MenuItem
                              icon={<Trash2 size={14} />}
                              aria-label={`Delete ${p.name}`}
                              onClick={arm}
                            >
                              Delete
                            </MenuItem>
                          </Menu>
                        )}
                      />
                    </>
                  )}
                </>
              }
            />
            <AdminMetaGrid>
              <AdminMetaItem label="Tool">
                <span title={p.tool_pattern}>{nameOfTool(p.tool_pattern)}</span>
              </AdminMetaItem>
              <AdminMetaItem label="When">
                <span>
                  {p.require_when_untrusted_only ? "Only after reading untrusted content" : "Always"}
                </span>
              </AdminMetaItem>
              {p.ttl_minutes ? (
                <AdminMetaItem label="Expires after">
                  <span>{duration(p.ttl_minutes)}</span>
                </AdminMetaItem>
              ) : null}
              {(p.label_groups?.length ?? 0) > 0 && (
                <AdminMetaItem label="Labels">
                  <span>{p.label_groups.join(", ")}</span>
                </AdminMetaItem>
              )}
              {argBadges.length > 0 && (
                <AdminMetaItem label="Limits">
                  {argBadges.map((b, i) => (
                    <Badge key={i} variant="secondary">
                      {b}
                    </Badge>
                  ))}
                </AdminMetaItem>
              )}
              <AdminMetaItem label="Approved by">
                <span>{p.stages.map((st) => stageWords(st, nameOfRole(st.role_id))).join(", then ")}</span>
              </AdminMetaItem>
            </AdminMetaGrid>
          </AdminCard>
        );
      })}
      <AdminShowMore
        remaining={filtered.length - visibleLimit}
        onMore={() => setVisibleLimit((n) => n + PAGE_SIZE)}
      />
    </div>
  );
}

type RuleNameFieldsProps = {
  divisions: Division[];
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  form: PolicyFormState;
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
};

function RuleNameFields({
  divisions,
  isPlatform,
  isCompliance,
  adminDivisions,
  form,
  setForm,
}: RuleNameFieldsProps) {
  return (
    <div className="form-row-2">
      <AdminField label="Name">
        <input
          required
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="e.g. Dual-approve external email sends"
        />
      </AdminField>
      <AdminField label="Whose rule it is">
        <select
          value={form.owner_tier}
          onChange={(e) => {
            const nextTier = e.target.value as PolicyFormState["owner_tier"];
            setForm((f) => ({
              ...f,
              owner_tier: nextTier,
              division_id:
                nextTier === "division"
                  ? f.division_id || adminDivisions[0] || divisions[0]?.division_id || ""
                  : f.division_id,
              stages:
                nextTier === "division"
                  ? f.stages.map((s) => (s.role === "access_role" ? { ...s, division_id: "" } : s))
                  : f.stages,
            }));
          }}
        >
          {isPlatform && <option value="platform">Platform</option>}
          {isCompliance && <option value="compliance">Compliance</option>}
          {(adminDivisions.length > 0 || form.owner_tier === "division") && (
            <option value="division">Division</option>
          )}
        </select>
      </AdminField>
    </div>
  );
}

type RuleTargetFieldsetProps = {
  divisions: Division[];
  spaces: Space[];
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  noCatalog: boolean;
  servers: CatalogServer[];
  form: PolicyFormState;
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
};

function RuleTargetFieldset({
  divisions,
  spaces,
  isPlatform,
  isCompliance,
  adminDivisions,
  noCatalog,
  servers,
  form,
  setForm,
}: RuleTargetFieldsetProps) {
  return (
    <AdminFieldset title="What needs approval">
      <AdminField
        label="Tool"
        hint={noCatalog ? "The list of tools didn’t load. Refresh the page to choose another." : undefined}
      >
        <ToolSelect
          required
          servers={servers}
          value={form.tool_pattern}
          onChange={(tool_pattern) => setForm((f) => ({ ...f, tool_pattern }))}
        />
      </AdminField>
      <div className="form-row-3">
        <AdminField label="Division">
          <select
            value={form.division_id}
            onChange={(e) => setForm((f) => ({ ...f, division_id: e.target.value }))}
          >
            {form.owner_tier !== "division" && <option value="">The whole firm</option>}
            {divisions
              .filter(
                (d) =>
                  isPlatform ||
                  isCompliance ||
                  adminDivisions.includes(d.division_id) ||
                  d.division_id === form.division_id,
              )
              .map((d) => (
                <option key={d.division_id} value={d.division_id}>
                  {d.display_name}
                </option>
              ))}
          </select>
        </AdminField>
        <AdminField label="Kind of room">
          <select
            value={form.space_kind}
            onChange={(e) =>
              setForm((f) => ({ ...f, space_kind: e.target.value as PolicyFormState["space_kind"] }))
            }
          >
            <option value="">Any</option>
            <option value="personal">Personal</option>
            <option value="private">Private</option>
            <option value="division">Division</option>
          </select>
        </AdminField>
        <AdminField label="Room">
          <select
            value={form.space_id}
            onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}
          >
            <option value="">Any</option>
            {spaces.map((s) => (
              <option key={s.space_id} value={s.space_id}>
                {s.name}
              </option>
            ))}
          </select>
        </AdminField>
      </div>
    </AdminFieldset>
  );
}

type RuleConditionsFieldsetProps = {
  groupOptions: (chosen: string[]) => { id: string; label: string }[];
  form: PolicyFormState;
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
  setRule: (key: string, value: unknown) => void;
  domain: {} | undefined;
};

function RuleConditionsFieldset({
  groupOptions,
  form,
  setForm,
  setRule,
  domain,
}: RuleConditionsFieldsetProps) {
  return (
    <AdminFieldset title="Only when… (leave as is for every time)">
      <AdminToggle
        checked={form.require_when_untrusted_only}
        onChange={(require_when_untrusted_only) => setForm((f) => ({ ...f, require_when_untrusted_only }))}
        label="The agent has read something from outside the firm"
      />
      <div className="form-row-2">
        <AdminField label="It goes to">
          <MaybeNumber
            none="Any number of people"
            presets={RECIPIENTS}
            words={(n) => `${n} people or more`}
            value={form.arg_rules.min_recipients}
            onChange={(n) => setRule("min_recipients", n)}
          />
        </AdminField>
        <AdminField label="It is">
          <MaybeNumber
            none="Any size"
            presets={SIZES}
            words={(n) => `${sizeInWords(n)} or more`}
            value={form.arg_rules.min_bytes}
            onChange={(n) => setRule("min_bytes", n)}
          />
        </AdminField>
        <PickField label="Somebody it goes to">
          <select
            aria-label="Where it goes"
            value={domain === undefined ? "" : domain === true ? "any" : "one"}
            onChange={(e) => setRule("external_domain", { any: true, one: "" }[e.target.value])}
          >
            <option value="">Can be anybody</option>
            <option value="any">Has an email address</option>
            <option value="one">Has an address at…</option>
          </select>
          {typeof domain === "string" && (
            <input
              className="field-input"
              aria-label="Email domain"
              required
              value={domain}
              onChange={(e) => setRule("external_domain", e.target.value.trim())}
              placeholder="example.com"
            />
          )}
        </PickField>
        <AdminField
          label="The subject has the words"
          hint={
            wordsOf(form.arg_rules.subject_regex) === null
              ? `Now the pattern ${String(form.arg_rules.subject_regex)}. Typing here replaces it.`
              : undefined
          }
        >
          <input
            maxLength={90}
            value={wordsOf(form.arg_rules.subject_regex) ?? ""}
            onChange={(e) => setRule("subject_regex", e.target.value ? asPattern(e.target.value) : undefined)}
            placeholder="term sheet"
          />
        </AdminField>
      </div>
      <PickField label="The agent has read content of">
        <PickList
          label="Groups"
          options={groupOptions(form.label_groups)}
          value={form.label_groups}
          onChange={(label_groups) => setForm((f) => ({ ...f, label_groups }))}
          empty="The directory has no groups to choose from."
        />
      </PickField>
    </AdminFieldset>
  );
}

type RuleApproversFieldsetProps = {
  divisions: Division[];
  roles: ApprovalRole[] | null;
  form: PolicyFormState;
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
  heldBy: (st: StageDraft) => number | undefined;
};

function RuleApproversFieldset({ divisions, roles, form, setForm, heldBy }: RuleApproversFieldsetProps) {
  return (
    <AdminFieldset
      title="Who approves, in this order"
      action={
        <Button
          size="sm"
          variant="outline"
          onClick={() => setForm((f) => ({ ...f, stages: [...f.stages, { role: "compliance" }] }))}
        >
          <Plus size={12} /> Add a step
        </Button>
      }
    >
      {form.stages.map((st, idx) => (
        <div key={idx} className="flex flex-wrap items-center gap-2">
          <span className={STAGE_NUM_CLS}>{idx + 1}</span>
          <select
            className="admin-select-compact"
            value={st.role}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                stages: f.stages.map((s, i) =>
                  i === idx
                    ? {
                        role: e.target.value as StageDraft["role"],
                        ...(e.target.value === "division_admin"
                          ? { division_id: s.division_id || divisions[0]?.division_id }
                          : {}),
                      }
                    : s,
                ),
              }))
            }
          >
            <option value="requester">The person who asked</option>
            <option value="peer">Another room member</option>
            <option value="division_admin">A division admin</option>
            <option value="compliance">Compliance</option>
            <option value="access_role">Somebody with a role</option>
          </select>
          {st.role === "access_role" && (
            <>
              <select
                className="admin-select-compact"
                aria-label="Role that approves"
                value={st.role_id ?? ""}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    stages: f.stages.map((s, i) => (i === idx ? { ...s, role_id: e.target.value } : s)),
                  }))
                }
              >
                <option value="" disabled>
                  Choose a role
                </option>
                {(roles ?? []).map((r) => (
                  <option key={r.role_id} value={r.role_id}>
                    {r.name}
                  </option>
                ))}
              </select>
              {form.owner_tier !== "division" && (
                <select
                  className="admin-select-compact"
                  aria-label="Division of the role"
                  value={st.division_id ?? ""}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      stages: f.stages.map((s, i) =>
                        i === idx ? { ...s, division_id: e.target.value || undefined } : s,
                      ),
                    }))
                  }
                >
                  <option value="">In the division it comes from</option>
                  {divisions.map((d) => (
                    <option key={d.division_id} value={d.division_id}>
                      {d.display_name}
                    </option>
                  ))}
                </select>
              )}
              {st.role_id && heldBy(st) === 0 && (
                <span className="lbl">Nobody holds this role there yet, so requests will be refused.</span>
              )}
            </>
          )}
          {st.role === "division_admin" && (
            <select
              className="admin-select-compact"
              value={st.division_id ?? ""}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  stages: f.stages.map((s, i) => (i === idx ? { ...s, division_id: e.target.value } : s)),
                }))
              }
            >
              {divisions.map((d) => (
                <option key={d.division_id} value={d.division_id}>
                  {d.display_name}
                </option>
              ))}
            </select>
          )}
          {form.stages.length > 1 && (
            <button
              type="button"
              className="icon-tiny"
              aria-label="Remove this step"
              onClick={() => setForm((f) => ({ ...f, stages: f.stages.filter((_, i) => i !== idx) }))}
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      ))}
      {form.stages.some((s) => s.role === "access_role") && (
        <p className="lbl">
          The person who asked always confirms first. Then somebody else with the role approves.
        </p>
      )}
      <AdminToggle
        checked={form.enabled}
        onChange={(enabled) => setForm((f) => ({ ...f, enabled }))}
        label="In force as soon as it is saved"
      />
      <AdminField label="A request runs out after">
        <select
          value={form.ttl_minutes}
          onChange={(e) => setForm((f) => ({ ...f, ttl_minutes: e.target.value }))}
        >
          <option value="">3 days (the usual)</option>
          {[
            ...new Set([
              ...TTLS.filter((n) => n !== 4320),
              ...(form.ttl_minutes ? [Number(form.ttl_minutes)] : []),
            ]),
          ]
            .sort((a, b) => a - b)
            .map((n) => (
              <option key={n} value={n}>
                {duration(n)}
              </option>
            ))}
        </select>
      </AdminField>
    </AdminFieldset>
  );
}

type SimulatorModalProps = {
  divisions: Division[];
  servers: CatalogServer[];
  groupOptions: (chosen: string[]) => { id: string; label: string }[];
  nameOfRole: (id?: string) => string | undefined;
  simOpen: boolean;
  setSimOpen: Dispatch<SetStateAction<boolean>>;
  sim: {
    tool: string;
    spaceKind: "personal" | "private" | "division";
    division: string;
    untrusted: boolean;
    labels: string[];
    to: string;
    subject: string;
    bytes: number | undefined;
  };
  setSim: Dispatch<
    SetStateAction<{
      tool: string;
      spaceKind: "personal" | "private" | "division";
      division: string;
      untrusted: boolean;
      labels: string[];
      to: string;
      subject: string;
      bytes: number | undefined;
    }>
  >;
  simResult: {
    required: boolean;
    matched_policies: { policy_id: string; name: string; owner_tier: string }[];
    stages: { role: string; division_id?: string; role_id?: string }[];
  } | null;
  simRunning: boolean;
  runSimulation: (e: React.FormEvent) => Promise<void>;
  simKillSwitchWarning: string | null;
};

function SimulatorModal({
  divisions,
  servers,
  groupOptions,
  nameOfRole,
  simOpen,
  setSimOpen,
  sim,
  setSim,
  simResult,
  simRunning,
  runSimulation,
  simKillSwitchWarning,
}: SimulatorModalProps) {
  return (
    <Modal
      open={simOpen}
      onOpenChange={setSimOpen}
      portal={false}
      className="admin-modal"
      ariaLabel="Policy simulator"
      title={
        <>
          <FlaskConical size={16} className="mr-1.5 inline" />
          Try the approval rules
        </>
      }
      formId="policy-sim-form"
      onSubmit={(e) => void runSimulation(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setSimOpen(false)}>
            Close
          </Button>
          <Button type="submit" variant="accent" disabled={simRunning}>
            {simRunning ? "Checking…" : "Check"}
          </Button>
        </>
      }
    >
      {simKillSwitchWarning && (
        <AdminAlertBanner>
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle size={14} />
            {simKillSwitchWarning}
          </span>
        </AdminAlertBanner>
      )}
      <div className="form-row-2">
        <AdminField label="Tool">
          <ToolSelect
            required
            wholeServers={false}
            servers={servers}
            value={sim.tool}
            onChange={(tool) => setSim((s) => ({ ...s, tool }))}
          />
        </AdminField>
        <AdminField label="Kind of room">
          <select
            value={sim.spaceKind}
            onChange={(e) => setSim((s) => ({ ...s, spaceKind: e.target.value as typeof sim.spaceKind }))}
          >
            <option value="personal">Personal</option>
            <option value="private">Private</option>
            <option value="division">Division</option>
          </select>
        </AdminField>
      </div>
      <div className="form-row-2">
        <AdminField label="Division">
          <select value={sim.division} onChange={(e) => setSim((s) => ({ ...s, division: e.target.value }))}>
            <option value="">None</option>
            {divisions.map((d) => (
              <option key={d.division_id} value={d.division_id}>
                {d.display_name}
              </option>
            ))}
          </select>
        </AdminField>
        <AdminField label="Size">
          <MaybeNumber
            none="Not given"
            presets={SIZES}
            words={sizeInWords}
            value={sim.bytes}
            onChange={(bytes) => setSim((s) => ({ ...s, bytes }))}
          />
        </AdminField>
        <AdminField label="Goes to (email addresses)">
          <input
            value={sim.to}
            onChange={(e) => setSim((s) => ({ ...s, to: e.target.value }))}
            placeholder="ana@example.com, ben@example.com"
          />
        </AdminField>
        <AdminField label="Subject">
          <input value={sim.subject} onChange={(e) => setSim((s) => ({ ...s, subject: e.target.value }))} />
        </AdminField>
      </div>
      <AdminToggle
        checked={sim.untrusted}
        onChange={(untrusted) => setSim((s) => ({ ...s, untrusted }))}
        label="The agent has read something from outside the firm"
      />
      <PickField label="The agent has read content of">
        <PickList
          label="Groups"
          options={groupOptions(sim.labels)}
          value={sim.labels}
          onChange={(labels) => setSim((s) => ({ ...s, labels }))}
          empty="The directory has no groups to choose from."
        />
      </PickField>
      {simResult && (
        <AdminAlertBanner
          tone={simResult.required ? "info" : "success"}
          className="flex-col items-start gap-1.5"
        >
          <div className="flex flex-col gap-1.5">
            <strong>
              {simResult.required ? "Somebody has to approve this" : "This runs without approval"}
            </strong>
            {simResult.matched_policies.length > 0 && (
              <div className="flex flex-wrap gap-[5px]">
                {simResult.matched_policies.map((m) => (
                  <Badge key={m.policy_id} variant="outline">
                    {m.name}
                  </Badge>
                ))}
              </div>
            )}
            {simResult.stages.length > 0 && (
              <div className="inline-flex flex-wrap items-center gap-[5px]">
                {simResult.stages.map((st, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-[5px] rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text)]"
                  >
                    <span className={STAGE_NUM_CLS}>{idx + 1}</span>
                    {stageWords(st, nameOfRole(st.role_id))}
                  </span>
                ))}
              </div>
            )}
          </div>
        </AdminAlertBanner>
      )}
    </Modal>
  );
}

type ToolApprovalPanelProps = {
  toolRows: ToolApprovalEntry[];
  toolsLoading: boolean;
  toolCounts: { all: number; required: number; none: number; overridden: number };
  toolModeFilter: "required" | "none" | "all" | "overridden";
  setToolModeFilter: Dispatch<SetStateAction<"required" | "none" | "all" | "overridden">>;
  toolSearch: string;
  setToolSearch: Dispatch<SetStateAction<string>>;
  groupedTools: { server_id: string; server_label: string; items: ToolApprovalEntry[] }[];
  busyTool: string | null;
  toggleToolApproval: (row: ToolApprovalEntry) => Promise<void>;
  resetToolApproval: (row: ToolApprovalEntry) => Promise<void>;
};

function ToolApprovalPanel({
  toolRows,
  toolsLoading,
  toolCounts,
  toolModeFilter,
  setToolModeFilter,
  toolSearch,
  setToolSearch,
  groupedTools,
  busyTool,
  toggleToolApproval,
  resetToolApproval,
}: ToolApprovalPanelProps) {
  return (
    <div data-testid="conclave-tool-approval-modes" className="flex flex-col gap-3">
      <ToolFilterBar
        toolCounts={toolCounts}
        toolModeFilter={toolModeFilter}
        setToolModeFilter={setToolModeFilter}
        toolSearch={toolSearch}
        setToolSearch={setToolSearch}
      />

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

type RuleEditorModalProps = {
  divisions: Division[];
  spaces: Space[];
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  noCatalog: boolean;
  servers: CatalogServer[];
  groupOptions: (chosen: string[]) => { id: string; label: string }[];
  roles: ApprovalRole[] | null;
  form: PolicyFormState;
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
  setRule: (key: string, value: unknown) => void;
  domain: {} | undefined;
  modalOpen: boolean;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: ApprovalPolicy | null;
  saving: boolean;
  savePolicy: (e: React.FormEvent) => Promise<undefined>;
  heldBy: (st: StageDraft) => number | undefined;
  plainEnglishPreview: string;
};

function RuleEditorModal({
  divisions,
  spaces,
  isPlatform,
  isCompliance,
  adminDivisions,
  noCatalog,
  servers,
  groupOptions,
  roles,
  form,
  setForm,
  setRule,
  domain,
  modalOpen,
  setModalOpen,
  editing,
  saving,
  savePolicy,
  heldBy,
  plainEnglishPreview,
}: RuleEditorModalProps) {
  return (
    <Modal
      open={modalOpen}
      onOpenChange={setModalOpen}
      portal={false}
      className="admin-modal"
      title={editing ? `Edit ${editing.name}` : "New approval rule"}
      ariaLabel="Approval rule editor"
      formId="policy-editor-form"
      onSubmit={(e) => void savePolicy(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : editing ? "Save changes" : "Save approval rule"}
          </Button>
        </>
      }
    >
      <AdminAlertBanner tone="info" className="text-[12.5px] leading-relaxed">
        {plainEnglishPreview}
      </AdminAlertBanner>
      <RuleNameFields
        divisions={divisions}
        isPlatform={isPlatform}
        isCompliance={isCompliance}
        adminDivisions={adminDivisions}
        form={form}
        setForm={setForm}
      />
      <AdminField label="Description">
        <input
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          placeholder="Why this guardrail exists…"
        />
      </AdminField>
      <RuleTargetFieldset
        divisions={divisions}
        spaces={spaces}
        isPlatform={isPlatform}
        isCompliance={isCompliance}
        adminDivisions={adminDivisions}
        noCatalog={noCatalog}
        servers={servers}
        form={form}
        setForm={setForm}
      />

      <RuleConditionsFieldset
        groupOptions={groupOptions}
        form={form}
        setForm={setForm}
        setRule={setRule}
        domain={domain}
      />

      <RuleApproversFieldset
        divisions={divisions}
        roles={roles}
        form={form}
        setForm={setForm}
        heldBy={heldBy}
      />
    </Modal>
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
  const {
    toolRows,
    setToolRows,
    toolsLoading,
    toolCounts,
    toolModeFilter,
    setToolModeFilter,
    toolSearch,
    setToolSearch,
    groupedTools,
  } = useToolApprovals();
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
  const { counts, filtered, shown, form, setForm, setRule } = useRuleFilters({
    policies,
    adminDivisions,
    defaultTier,
    statusFilter,
    tierFilter,
    divFilter,
    search,
    visibleLimit,
  });
  const domain = form.arg_rules.external_domain || (form.arg_rules.external_domain === "" ? "" : undefined);
  const [modalOpen, setModalOpen] = useState(false);
  const {
    editing,
    openCreate,
    openEdit,
    simOpen,
    setSimOpen,
    sim,
    setSim,
    simResult,
    setSimResult,
    openSimulatorFor,
  } = useRuleEditor({ divisions, isPlatform, adminDivisions, exampleOf, defaultTier, setForm, setModalOpen });
  const [notice, setNotice] = useState<string | null>(null);
  const {
    saving,
    savePolicy,
    busyId,
    toggleEnabled,
    deletePolicy,
    simRunning,
    runSimulation,
    simKillSwitchWarning,
    heldBy,
    plainEnglishPreview,
  } = useRuleActions({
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
          toolRows={toolRows}
          toolsLoading={toolsLoading}
          toolCounts={toolCounts}
          toolModeFilter={toolModeFilter}
          setToolModeFilter={setToolModeFilter}
          toolSearch={toolSearch}
          setToolSearch={setToolSearch}
          groupedTools={groupedTools}
          busyTool={busyTool}
          toggleToolApproval={toggleToolApproval}
          resetToolApproval={resetToolApproval}
        />
      ) : (
        <>
          <RuleFilterBar
            divisions={divisions}
            isPlatform={isPlatform}
            isCompliance={isCompliance}
            adminDivisions={adminDivisions}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            tierFilter={tierFilter}
            setTierFilter={setTierFilter}
            divFilter={divFilter}
            setDivFilter={setDivFilter}
            search={search}
            setSearch={setSearch}
            counts={counts}
            openCreate={openCreate}
            openSimulatorFor={openSimulatorFor}
          />

          {shown.length === 0 ? (
            <AdminEmptyState
              icon={<ShieldCheck size={22} />}
              title={
                statusFilter === "active" && counts.active === 0
                  ? "No active approval rules"
                  : "No rules match these filters"
              }
              description={
                statusFilter === "active" && counts.paused > 0
                  ? `${counts.paused} paused rule(s) are hidden. Switch to Paused or All to inspect them.`
                  : "Adjust your search/tier filters or create a new approval rule."
              }
            />
          ) : (
            <ApprovalRuleList
              isPlatform={isPlatform}
              isCompliance={isCompliance}
              adminDivisions={adminDivisions}
              nameOfTool={nameOfTool}
              nameOfRole={nameOfRole}
              visibleLimit={visibleLimit}
              setVisibleLimit={setVisibleLimit}
              filtered={filtered}
              shown={shown}
              openEdit={openEdit}
              openSimulatorFor={openSimulatorFor}
              busyId={busyId}
              toggleEnabled={toggleEnabled}
              deletePolicy={deletePolicy}
            />
          )}

          <details className="page-more">
            <summary>How rules are applied</summary>
            <ol>
              <li>Anything the platform team froze or blocked is refused straight away.</li>
              <li>The division and the people in the space limit what an agent can see and use.</li>
              <li>Every active rule that matches adds its approvals, in order. Paused rules are skipped.</li>
              <li>Files leaving Conclave are checked for blocked content and written to the audit log.</li>
            </ol>
          </details>
        </>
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
        form={form}
        setForm={setForm}
        setRule={setRule}
        domain={domain}
        modalOpen={modalOpen}
        setModalOpen={setModalOpen}
        editing={editing}
        saving={saving}
        savePolicy={savePolicy}
        heldBy={heldBy}
        plainEnglishPreview={plainEnglishPreview}
      />

      <SimulatorModal
        divisions={divisions}
        servers={servers}
        groupOptions={groupOptions}
        nameOfRole={nameOfRole}
        simOpen={simOpen}
        setSimOpen={setSimOpen}
        sim={sim}
        setSim={setSim}
        simResult={simResult}
        simRunning={simRunning}
        runSimulation={runSimulation}
        simKillSwitchWarning={simKillSwitchWarning}
      />
    </div>
  );
}
