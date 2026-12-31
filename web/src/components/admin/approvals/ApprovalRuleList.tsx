import type { ApprovalPolicy } from "@/lib/api";
import { duration, sizeInWords, wordsOf } from "./approvals-helpers";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { stageWords } from "@/lib/format/stages";
import { Copy, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { AdminShowMore } from "../shared/AdminRows";
import { AdminMetaGrid, AdminMetaItem } from "../shared/AdminMeta";
import { AdminCardHeader } from "../shared/AdminCardHeader";
import { AdminCard } from "../shared/AdminCard";
import { ConfirmDeleteAction } from "../shared/ConfirmDeleteAction";
import { PAGE_SIZE } from "./approvals-types";
import { useRuleActions } from "./hooks/useRuleActions";

export const canManagePolicy = (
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
export function formatArgRulesBadges(rules?: Record<string, unknown>): string[] {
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
  ruleActions: ReturnType<typeof useRuleActions>;
};
type ApprovalRuleCardProps = {
  openEdit: (p: ApprovalPolicy, duplicate?: boolean) => void;
  openSimulatorFor: (p?: ApprovalPolicy) => void;
  toggleEnabled: (p: ApprovalPolicy) => Promise<void>;
  deletePolicy: (p: ApprovalPolicy) => Promise<void>;
  p: ApprovalPolicy;
  manageable: boolean;
  isBusy: boolean;
};

function ApprovalRuleCard({
  openEdit,
  openSimulatorFor,
  toggleEnabled,
  deletePolicy,
  p,
  manageable,
  isBusy,
}: ApprovalRuleCardProps) {
  return (
    <AdminCardHeader
      title={p.name}
      badges={
        <>
          <span className={cn("state lbl", p.enabled && "is-ok")}>{p.enabled ? "Active" : "Paused"}</span>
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
              <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => void toggleEnabled(p)}>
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
                    <MenuItem icon={<Trash2 size={14} />} aria-label={`Delete ${p.name}`} onClick={arm}>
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
  );
}

export function ApprovalRuleList({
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
  ruleActions,
}: ApprovalRuleListProps) {
  const { busyId, toggleEnabled, deletePolicy } = ruleActions;

  return (
    <div className="flex flex-col gap-2.5">
      {shown.map((p) => {
        const manageable = canManagePolicy(p, isPlatform, isCompliance, adminDivisions);
        const isBusy = busyId === p.policy_id;
        const argBadges = formatArgRulesBadges(p.arg_rules);
        return (
          <AdminCard key={p.policy_id} paused={!p.enabled}>
            <ApprovalRuleCard
              openEdit={openEdit}
              openSimulatorFor={openSimulatorFor}
              toggleEnabled={toggleEnabled}
              deletePolicy={deletePolicy}
              p={p}
              manageable={manageable}
              isBusy={isBusy}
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
