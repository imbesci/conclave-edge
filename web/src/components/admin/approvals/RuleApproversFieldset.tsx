import { Button } from "@/components/ui/Button";
import type { Division, ApprovalRole } from "@/lib/api";
import { Plus, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { duration } from "./approvals-helpers";
import { AdminToggle } from "../shared/AdminToggle";
import { AdminFieldset, AdminField } from "../shared/AdminFields";
import { type PolicyFormState, type StageDraft, STAGE_NUM_CLS } from "./approvals-types";

export const TTLS = [60, 240, 480, 1440, 4320, 10080];
type RuleApproversFieldsetProps = {
  divisions: Division[];
  roles: ApprovalRole[] | null;
  form: PolicyFormState;
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
  heldBy: (st: StageDraft) => number | undefined;
};
type ApproverStageRowProps = {
  divisions: Division[];
  roles: ApprovalRole[] | null;
  form: PolicyFormState;
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
  heldBy: (st: StageDraft) => number | undefined;
  st: {
    role: "requester" | "peer" | "division_admin" | "compliance" | "access_role";
    division_id?: string;
    role_id?: string;
  };
  idx: number;
};

type ApproverFieldsProps = {
  divisions: Division[];
  roles: ApprovalRole[] | null;
  form: PolicyFormState;
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
  heldBy: (st: StageDraft) => number | undefined;
  st: {
    role: "requester" | "peer" | "division_admin" | "compliance" | "access_role";
    division_id?: string;
    role_id?: string;
  };
  idx: number;
};

function ApproverFields({ divisions, roles, form, setForm, heldBy, st, idx }: ApproverFieldsProps) {
  return (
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
  );
}

function ApproverStageRow({ divisions, roles, form, setForm, heldBy, st, idx }: ApproverStageRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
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
        <ApproverFields
          divisions={divisions}
          roles={roles}
          form={form}
          setForm={setForm}
          heldBy={heldBy}
          st={st}
          idx={idx}
        />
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
  );
}

export function RuleApproversFieldset({
  divisions,
  roles,
  form,
  setForm,
  heldBy,
}: RuleApproversFieldsetProps) {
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
        <ApproverStageRow
          key={idx}
          divisions={divisions}
          roles={roles}
          form={form}
          setForm={setForm}
          heldBy={heldBy}
          st={st}
          idx={idx}
        />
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
