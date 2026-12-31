import type { Division, Space } from "@/lib/api";
import type { CatalogServer } from "@/lib/agents/tool-choice";
import type { Dispatch, SetStateAction } from "react";
import { ToolSelect } from "../pickers/ToolSelect";
import { AdminFieldset, AdminField } from "../shared/AdminFields";
import type { PolicyFormState } from "./approvals-types";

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

export function RuleTargetFieldset({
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
