import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import {
  type FeatureTarget,
  type FeatureFlagItem,
  type PrivateRoomPolicy,
  type FeatureApprovalPolicy,
  featureFlagsApi,
} from "@/lib/account/feature-flags";
import { X } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { AdminToggle } from "../shared/AdminToggle";
import { AdminField } from "../shared/AdminFields";
import { targetLabel } from "./features-helpers";
import { TargetPicker } from "./TargetPicker";

type FeatureOwnersProps = {
  roles: { role_id: string; name: string; built_in: boolean }[];
  groups: { group_id: string; display_name: string }[];
  owners: FeatureTarget[];
  setOwners: Dispatch<SetStateAction<FeatureTarget[]>>;
  pillCls: "inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-[3px] text-[11px] font-semibold tabular-nums text-[var(--muted-text)]";
};
function FeatureOwners({ roles, groups, owners, setOwners, pillCls }: FeatureOwnersProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <strong className="text-[12.5px]">Feature owners</strong>
      <div className="flex flex-wrap gap-1.5">
        {owners.map((o, idx) => (
          <span key={`${o.kind}:${o.id}:${idx}`} className={pillCls}>
            {targetLabel(o)}
            <button
              type="button"
              className="icon-tiny"
              onClick={() => setOwners((p) => p.filter((_, i) => i !== idx))}
            >
              <X size={10} />
            </button>
          </span>
        ))}
      </div>
      <TargetPicker
        defaultRoleId={roles[0]?.role_id ?? "platform_admin"}
        roles={roles}
        groups={groups}
        addLabel="Add owner"
        onAdd={(t) => setOwners((p) => [...p, t])}
      />
    </div>
  );
}
type ApprovalStagesFieldProps = {
  roles: { role_id: string; name: string; built_in: boolean }[];
  groups: { group_id: string; display_name: string }[];
  stages: FeatureTarget[];
  setStages: Dispatch<SetStateAction<FeatureTarget[]>>;
  pillCls: "inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-[3px] text-[11px] font-semibold tabular-nums text-[var(--muted-text)]";
};
function ApprovalStagesField({ roles, groups, stages, setStages, pillCls }: ApprovalStagesFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <strong className="text-[12.5px]">Temporal approval stages (for enabling / widening)</strong>
      {stages.length === 0 ? (
        <span className="lbl">No approval stages — owners can toggle directly.</span>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {stages.map((st, idx) => (
            <span key={`${st.kind}:${st.id}:${idx}`} className={pillCls}>
              {idx + 1}. {targetLabel(st)}
              <button
                type="button"
                className="icon-tiny"
                onClick={() => setStages((p) => p.filter((_, i) => i !== idx))}
              >
                <X size={10} />
              </button>
            </span>
          ))}
        </div>
      )}
      <TargetPicker
        allowOwnerOption
        defaultRoleId="compliance_admin"
        roles={roles}
        groups={groups}
        addLabel="Add stage"
        disabled={stages.length >= 4}
        onAdd={(t) => setStages((p) => (p.length >= 4 ? p : [...p, t]))}
      />
    </div>
  );
}
type UseGovernanceSavingOptions = {
  feature: FeatureFlagItem;
  onDone: () => void;
  setSaving: Dispatch<SetStateAction<boolean>>;
  owners: FeatureTarget[];
  stages: FeatureTarget[];
  disableNeedsApproval: boolean;
  allowSelfApprove: boolean;
  reminderHours: string;
  ttlHours: string;
};

function useGovernanceSaving({
  feature,
  onDone,
  setSaving,
  owners,
  stages,
  disableNeedsApproval,
  allowSelfApprove,
  reminderHours,
  ttlHours,
}: UseGovernanceSavingOptions): {
  privateRoomPolicy: "inherit" | PrivateRoomPolicy;
  setPrivateRoomPolicy: Dispatch<SetStateAction<"inherit" | PrivateRoomPolicy>>;
  save: (e: React.FormEvent) => Promise<undefined>;
} {
  const [privateRoomPolicy, setPrivateRoomPolicy] = useState<"inherit" | PrivateRoomPolicy>(
    feature.private_room_policy ?? "inherit",
  );
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!owners.length) return void toast.error("At least one feature owner is required");
    setSaving(true);
    try {
      const approval_policy: FeatureApprovalPolicy = {
        enable_stages: stages,
        disable_requires_approval: disableNeedsApproval,
        allow_owner_self_approve: allowSelfApprove,
        reminder_hours: Math.max(1, Number(reminderHours) || 24),
        ttl_hours: Math.max(1, Number(ttlHours) || 168),
      };
      await featureFlagsApi.updateGovernance(feature.feature_key, {
        owners,
        approval_policy,
        private_room_policy: privateRoomPolicy,
      });
      toast.success(`Updated ownership & approval rules for ${feature.display_name}`);
      onDone();
    } catch (err) {
      toast.error((err as Error).message || "Could not save governance");
    } finally {
      setSaving(false);
    }
  };
  return { privateRoomPolicy, setPrivateRoomPolicy, save };
}

type ReminderFieldsProps = {
  reminderHours: string;
  setReminderHours: Dispatch<SetStateAction<string>>;
  ttlHours: string;
  setTtlHours: Dispatch<SetStateAction<string>>;
};

function ReminderFields({ reminderHours, setReminderHours, ttlHours, setTtlHours }: ReminderFieldsProps) {
  return (
    <div className="form-row-2">
      <AdminField label="Reminder every (hours)">
        <input
          type="number"
          min="1"
          max="720"
          value={reminderHours}
          onChange={(e) => setReminderHours(e.target.value)}
        />
      </AdminField>
      <AdminField label="Expire request after (hours)">
        <input
          type="number"
          min="1"
          max="2160"
          value={ttlHours}
          onChange={(e) => setTtlHours(e.target.value)}
        />
      </AdminField>
    </div>
  );
}

export function GovernanceModal({
  feature,
  roles,
  groups,
  onClose,
  onDone,
}: {
  feature: FeatureFlagItem;
  roles: { role_id: string; name: string; built_in: boolean }[];
  groups: { group_id: string; display_name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [owners, setOwners] = useState<FeatureTarget[]>(feature.owners);
  const [stages, setStages] = useState<FeatureTarget[]>(feature.approval_policy.enable_stages);
  const [disableNeedsApproval, setDisableNeedsApproval] = useState(
    feature.approval_policy.disable_requires_approval,
  );
  const [allowSelfApprove, setAllowSelfApprove] = useState(feature.approval_policy.allow_owner_self_approve);
  const [reminderHours, setReminderHours] = useState(String(feature.approval_policy.reminder_hours ?? 24));
  const [ttlHours, setTtlHours] = useState(String(feature.approval_policy.ttl_hours ?? 168));
  const { privateRoomPolicy, setPrivateRoomPolicy, save } = useGovernanceSaving({
    feature,
    onDone,
    setSaving,
    owners,
    stages,
    disableNeedsApproval,
    allowSelfApprove,
    reminderHours,
    ttlHours,
  });
  const pillCls =
    "inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-[3px] text-[11px] font-semibold tabular-nums text-[var(--muted-text)]";
  return (
    <Modal
      open
      size="md"
      dismissOnOutside={false}
      onOpenChange={(v) => !v && onClose()}
      ariaLabel={`Governance for ${feature.display_name}`}
      title={`Owners & approval workflow: ${feature.display_name}`}
      onSubmit={(e) => void save(e)}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : "Save governance"}
          </Button>
        </>
      }
    >
      <FeatureOwners roles={roles} groups={groups} owners={owners} setOwners={setOwners} pillCls={pillCls} />
      <ApprovalStagesField
        roles={roles}
        groups={groups}
        stages={stages}
        setStages={setStages}
        pillCls={pillCls}
      />
      <AdminToggle
        checked={disableNeedsApproval}
        onChange={setDisableNeedsApproval}
        label="Require approval workflow when disabling (emergency kill switch always remains immediate)"
      />
      <AdminToggle
        checked={allowSelfApprove}
        onChange={setAllowSelfApprove}
        label="Allow feature owner to self-approve single-stage requests"
      />
      <ReminderFields
        reminderHours={reminderHours}
        setReminderHours={setReminderHours}
        ttlHours={ttlHours}
        setTtlHours={setTtlHours}
      />
      <AdminField label="Private room mixed-entitlement policy (override for this feature)">
        <select
          value={privateRoomPolicy}
          onChange={(e) => setPrivateRoomPolicy(e.target.value as "inherit" | PrivateRoomPolicy)}
        >
          <option value="inherit">Inherit firm default</option>
          <option value="acting_user">Acting user&apos;s flags</option>
          <option value="intersection">Room intersection (all members)</option>
        </select>
      </AdminField>
    </Modal>
  );
}
