import { Button } from "@/components/ui/Button";
import type { FeatureTarget, FeatureTargetKind } from "@/lib/account/feature-flags";
import { cn } from "@/lib/utils";
import { useState } from "react";

export function TargetPicker({
  allowOwnerOption = false,
  defaultRoleId,
  roles,
  groups,
  addLabel,
  disabled,
  onAdd,
}: {
  allowOwnerOption?: boolean;
  defaultRoleId: string;
  roles: { role_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
  addLabel: string;
  disabled?: boolean;
  onAdd: (t: FeatureTarget) => void;
}) {
  const [kind, setKind] = useState<FeatureTargetKind>("role");
  const [id, setId] = useState(defaultRoleId);
  const inputCls =
    "h-[34px] rounded-lg border border-[var(--input)] bg-[var(--card)] px-2 text-[13px] text-[var(--text)]";

  return (
    <div className="flex flex-wrap gap-1.5">
      <select
        className={cn(inputCls, "w-[130px]")}
        value={kind}
        onChange={(e) => {
          const k = e.target.value as FeatureTargetKind;
          setKind(k);
          setId(
            k === "role"
              ? (roles[0]?.role_id ?? defaultRoleId)
              : k === "group"
                ? (groups[0]?.group_id ?? "")
                : "",
          );
        }}
      >
        {allowOwnerOption && <option value="owner">Feature owner</option>}
        <option value="role">Role</option>
        <option value="user">User</option>
        <option value="group">Group</option>
        <option value="permission">Permission</option>
      </select>
      {kind === "role" && (
        <select className={cn(inputCls, "flex-1")} value={id} onChange={(e) => setId(e.target.value)}>
          {roles.map((r) => (
            <option key={r.role_id} value={r.role_id}>
              {r.name}
            </option>
          ))}
        </select>
      )}
      {kind === "group" && (
        <select className={cn(inputCls, "flex-1")} value={id} onChange={(e) => setId(e.target.value)}>
          {groups.map((g) => (
            <option key={g.group_id} value={g.group_id}>
              {g.display_name}
            </option>
          ))}
        </select>
      )}
      {(kind === "user" || kind === "permission") && (
        <input
          className={cn(inputCls, "flex-1")}
          placeholder={kind === "user" ? "principal_id (e.g. ana)" : "permission id"}
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => {
          if (kind === "owner") onAdd({ kind: "owner", label: "Feature owner" });
          else if (id.trim()) onAdd({ kind, id: id.trim() });
        }}
      >
        {addLabel}
      </Button>
    </div>
  );
}
