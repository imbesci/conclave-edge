import type { Division, Space } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { AdminField } from "../shared/AdminFields";

type RuleEffectFieldsProps = {
  divisions: Division[];
  spaces: Space[];
  groups: { group_id: string; display_name: string }[];
  scopeKind: "space" | "division" | "global" | "user" | "group";
  setScopeKind: Dispatch<SetStateAction<"space" | "division" | "global" | "user" | "group">>;
  setScopeId: Dispatch<SetStateAction<string>>;
  effect: "allow" | "deny";
  setEffect: Dispatch<SetStateAction<"allow" | "deny">>;
};

export function RuleEffectFields({
  divisions,
  spaces,
  groups,
  scopeKind,
  setScopeKind,
  setScopeId,
  effect,
  setEffect,
}: RuleEffectFieldsProps) {
  return (
    <div className="form-row-2">
      <AdminField label="Effect">
        <select value={effect} onChange={(e) => setEffect(e.target.value as "allow" | "deny")}>
          <option value="allow">Allow</option>
          <option value="deny">Deny</option>
        </select>
      </AdminField>
      <AdminField label="Scope">
        <select
          value={scopeKind}
          onChange={(e) => {
            const next = e.target.value as typeof scopeKind;
            setScopeKind(next);
            setScopeId(
              next === "division"
                ? (divisions[0]?.division_id ?? "")
                : next === "space"
                  ? (spaces[0]?.space_id ?? "")
                  : next === "group"
                    ? (groups[0]?.group_id ?? "")
                    : next === "global"
                      ? "*"
                      : "",
            );
          }}
        >
          <option value="division">Division</option>
          <option value="space">Space / room</option>
          <option value="group">ACG / Entra group</option>
          <option value="user">Specific user</option>
          <option value="global">Global (firm-wide)</option>
        </select>
      </AdminField>
    </div>
  );
}
