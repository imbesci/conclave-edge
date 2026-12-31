import {
  type Division,
  type Space,
  type PlatformConfig,
  type ApprovalRole,
  api,
  type ApprovalPolicy,
} from "@/lib/api";
import type { CatalogServer } from "@/lib/agents/tool-choice";
import { stageWords } from "@/lib/format/stages";
import { type Dispatch, type SetStateAction, useState, useMemo } from "react";
import { toast } from "sonner";
import type { PolicyFormState, StageDraft } from "../approvals-types";

export const listOf = (raw: string) =>
  raw
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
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
function useRuleSaving(
  onChanged: () => void,
  form: PolicyFormState,
  setModalOpen: Dispatch<SetStateAction<boolean>>,
  setNotice: Dispatch<SetStateAction<string | null>>,
) {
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
  return { saving, savePolicy, busyId, toggleEnabled, deletePolicy };
}

export function useRuleActions({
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
  const { saving, savePolicy, busyId, toggleEnabled, deletePolicy } = useRuleSaving(
    onChanged,
    form,
    setModalOpen,
    setNotice,
  );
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
