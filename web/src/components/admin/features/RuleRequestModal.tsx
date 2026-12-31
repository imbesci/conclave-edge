import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { Division, Space } from "@/lib/api";
import { type FeatureFlagItem, featureFlagsApi } from "@/lib/account/feature-flags";
import { useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { RuleEffectFields } from "./RuleEffectFields";
import { AdminField } from "../shared/AdminFields";

type UseRuleRequestOptions = {
  feature: FeatureFlagItem;
  onDone: () => void;
  setSaving: Dispatch<SetStateAction<boolean>>;
  scopeKind: "space" | "division" | "global" | "user" | "group";
  scopeId: string;
  effect: "allow" | "deny";
  reason: string;
  scheduledFor: string;
  expiresHours: string;
};
export function useRuleRequest({
  feature,
  onDone,
  setSaving,
  scopeKind,
  scopeId,
  effect,
  reason,
  scheduledFor,
  expiresHours,
}: UseRuleRequestOptions) {
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scopeKind !== "global" && !scopeId.trim()) return void toast.error("Choose a target scope");
    setSaving(true);
    try {
      const schedMs = scheduledFor ? Date.parse(scheduledFor) : NaN;
      const scheduled_for = Number.isFinite(schedMs) ? new Date(schedMs).toISOString() : undefined;
      const baseMs = Number.isFinite(schedMs) && schedMs > Date.now() ? schedMs : Date.now();
      const hrs = Number(expiresHours);
      const expires_at =
        Number.isFinite(hrs) && hrs > 0 ? new Date(baseMs + hrs * 3600000).toISOString() : undefined;
      const res = await featureFlagsApi.createRequest({
        feature_key: feature.feature_key,
        action: "set_rule",
        scope_kind: scopeKind,
        scope_id: scopeKind === "global" ? "*" : scopeId.trim(),
        effect,
        reason,
        scheduled_for,
        expires_at,
      });
      toast.success(
        res.applied
          ? `Rule applied immediately for ${feature.display_name}`
          : `Temporal approval workflow started for ${feature.display_name}`,
      );
      onDone();
    } catch (err) {
      toast.error((err as Error).message || "Could not submit rule");
    } finally {
      setSaving(false);
    }
  };
  return submit;
}
type RuleRequestModalProps = {
  feature: FeatureFlagItem;
  divisions: Division[];
  spaces: Space[];
  groups: { group_id: string; display_name: string }[];
  onClose: () => void;
  onDone: () => void;
};

type DivisionFieldProps = {
  divisions: Division[];
  scopeId: string;
  setScopeId: Dispatch<SetStateAction<string>>;
};

function DivisionField({ divisions, scopeId, setScopeId }: DivisionFieldProps) {
  return (
    <AdminField label="Division">
      <select value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
        {divisions.map((d) => (
          <option key={d.division_id} value={d.division_id}>
            {d.display_name}
          </option>
        ))}
      </select>
    </AdminField>
  );
}

type SpaceFieldProps = { spaces: Space[]; scopeId: string; setScopeId: Dispatch<SetStateAction<string>> };

function SpaceField({ spaces, scopeId, setScopeId }: SpaceFieldProps) {
  return (
    <AdminField label="Space">
      <select value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
        {spaces.map((s) => (
          <option key={s.space_id} value={s.space_id}>
            {s.name} ({s.kind})
          </option>
        ))}
      </select>
    </AdminField>
  );
}

type GroupFieldProps = {
  groups: { group_id: string; display_name: string }[];
  scopeId: string;
  setScopeId: Dispatch<SetStateAction<string>>;
};

function GroupField({ groups, scopeId, setScopeId }: GroupFieldProps) {
  return (
    <AdminField label="Group">
      <select value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
        {groups.map((g) => (
          <option key={g.group_id} value={g.group_id}>
            {g.display_name} ({g.group_id})
          </option>
        ))}
      </select>
    </AdminField>
  );
}

type ExpiryFieldProps = { expiresHours: string; setExpiresHours: Dispatch<SetStateAction<string>> };

function ExpiryField({ expiresHours, setExpiresHours }: ExpiryFieldProps) {
  return (
    <AdminField label="Optional time-box duration (hours — Temporal auto-reverts when elapsed)">
      <input
        type="number"
        min="1"
        max="8760"
        placeholder="Leave blank for permanent"
        value={expiresHours}
        onChange={(e) => setExpiresHours(e.target.value)}
      />
    </AdminField>
  );
}

export function RuleRequestModal({
  feature,
  divisions,
  spaces,
  groups,
  onClose,
  onDone,
}: RuleRequestModalProps) {
  const [saving, setSaving] = useState(false);
  const [scopeKind, setScopeKind] = useState<"division" | "space" | "group" | "user" | "global">("division");
  const [scopeId, setScopeId] = useState(divisions[0]?.division_id ?? "");
  const [effect, setEffect] = useState<"allow" | "deny">("allow");
  const [reason, setReason] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [expiresHours, setExpiresHours] = useState("");
  const submit = useRuleRequest({
    feature,
    onDone,
    setSaving,
    scopeKind,
    scopeId,
    effect,
    reason,
    scheduledFor,
    expiresHours,
  });
  return (
    <Modal
      open
      size="md"
      dismissOnOutside={false}
      onOpenChange={(v) => !v && onClose()}
      ariaLabel={`Add scoped rule for ${feature.display_name}`}
      title={`Scoped rule: ${feature.display_name}`}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Submitting…" : "Submit"}
          </Button>
        </>
      }
    >
      <RuleEffectFields
        divisions={divisions}
        spaces={spaces}
        groups={groups}
        scopeKind={scopeKind}
        setScopeKind={setScopeKind}
        setScopeId={setScopeId}
        effect={effect}
        setEffect={setEffect}
      />
      {scopeKind === "division" && (
        <DivisionField divisions={divisions} scopeId={scopeId} setScopeId={setScopeId} />
      )}
      {scopeKind === "space" && <SpaceField spaces={spaces} scopeId={scopeId} setScopeId={setScopeId} />}
      {scopeKind === "group" && <GroupField groups={groups} scopeId={scopeId} setScopeId={setScopeId} />}
      {scopeKind === "user" && (
        <AdminField label="User ID">
          <input placeholder="e.g. ana" value={scopeId} onChange={(e) => setScopeId(e.target.value)} />
        </AdminField>
      )}
      <AdminField label="Optional scheduled go-live (local time — leave blank for immediate)">
        <input type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} />
      </AdminField>
      <ExpiryField expiresHours={expiresHours} setExpiresHours={setExpiresHours} />
      <AdminField label="Justification">
        <input
          placeholder="Why is this change needed?"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </AdminField>
    </Modal>
  );
}
