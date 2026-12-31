import type { ApprovalPolicy, ApprovalRole, Division, Space } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { AdminField } from "../shared/AdminFields";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";
import type { PolicyFormState } from "./approvals-types";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { CatalogServer } from "@/lib/agents/tool-choice";
import { RuleTargetFieldset } from "./RuleTargetFieldset";
import { useRuleActions } from "./hooks/useRuleActions";
import { useRuleFilters } from "./hooks/useRuleFilters";
import { RuleApproversFieldset } from "./RuleApproversFieldset";
import { RuleConditionsFieldset } from "./RuleConditionsFieldset";

type RuleNameFieldsProps = {
  divisions: Division[];
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  form: PolicyFormState;
  setForm: Dispatch<SetStateAction<PolicyFormState>>;
};
export function RuleNameFields({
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
  ruleFilters: ReturnType<typeof useRuleFilters>;
  domain: {} | undefined;
  modalOpen: boolean;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: ApprovalPolicy | null;
  ruleActions: ReturnType<typeof useRuleActions>;
};
export function RuleEditorModal({
  divisions,
  spaces,
  isPlatform,
  isCompliance,
  adminDivisions,
  noCatalog,
  servers,
  groupOptions,
  roles,
  ruleFilters,
  domain,
  modalOpen,
  setModalOpen,
  editing,
  ruleActions,
}: RuleEditorModalProps) {
  const { form, setForm } = ruleFilters;
  const { saving, savePolicy, heldBy, plainEnglishPreview } = ruleActions;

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

      <RuleConditionsFieldset groupOptions={groupOptions} ruleFilters={ruleFilters} domain={domain} />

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
