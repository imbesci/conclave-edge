import type { Division, ApprovalPolicy } from "@/lib/api";
import { type Dispatch, type SetStateAction, useState } from "react";
import type { PolicyFormState, StageDraft } from "../approvals-types";

type UseRuleEditorOptions = {
  divisions: Division[];
  isPlatform: boolean;
  adminDivisions: string[];
  exampleOf: (pattern: string) => string;
  defaultTier: PolicyFormState["owner_tier"];
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
};
type UseRuleEditorStateOptions = {
  divisions: Division[];
  isPlatform: boolean;
  adminDivisions: string[];
  defaultTier: PolicyFormState["owner_tier"];
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
};

function useRuleEditorState({
  divisions,
  isPlatform,
  adminDivisions,
  defaultTier,
  setForm,
  setModalOpen,
}: UseRuleEditorStateOptions) {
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
  return { editing, openCreate, openEdit, simOpen, setSimOpen, sim, setSim, simResult, setSimResult };
}

export function useRuleEditor({
  divisions,
  isPlatform,
  adminDivisions,
  exampleOf,
  defaultTier,
  setForm,
  setModalOpen,
}: UseRuleEditorOptions) {
  const { editing, openCreate, openEdit, simOpen, setSimOpen, sim, setSim, simResult, setSimResult } =
    useRuleEditorState({ divisions, isPlatform, adminDivisions, defaultTier, setForm, setModalOpen });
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
