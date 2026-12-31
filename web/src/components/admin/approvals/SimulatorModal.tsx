import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { Division } from "@/lib/api";
import type { CatalogServer } from "@/lib/agents/tool-choice";
import { stageWords } from "@/lib/format/stages";
import { AlertTriangle, FlaskConical } from "lucide-react";
import { ToolSelect } from "../pickers/ToolSelect";
import { PickList, PickField } from "../pickers/AdmissionPicker";
import { AdminToggle } from "../shared/AdminToggle";
import { AdminField } from "../shared/AdminFields";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";
import { sizeInWords } from "./approvals-helpers";
import { SIZES, STAGE_NUM_CLS } from "./approvals-types";
import { useRuleActions } from "./hooks/useRuleActions";
import { useRuleEditor } from "./hooks/useRuleEditor";
import { MaybeNumber } from "./MaybeNumber";
import type { Dispatch, SetStateAction } from "react";

type SimulatorModalProps = {
  divisions: Division[];
  servers: CatalogServer[];
  groupOptions: (chosen: string[]) => { id: string; label: string }[];
  nameOfRole: (id?: string) => string | undefined;
  ruleEditor: ReturnType<typeof useRuleEditor>;
  ruleActions: ReturnType<typeof useRuleActions>;
};
type SimulatorFieldsProps = {
  divisions: Division[];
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
  setSim: Dispatch<
    SetStateAction<{
      tool: string;
      spaceKind: "personal" | "private" | "division";
      division: string;
      untrusted: boolean;
      labels: string[];
      to: string;
      subject: string;
      bytes: number | undefined;
    }>
  >;
};

function SimulatorFields({ divisions, sim, setSim }: SimulatorFieldsProps) {
  return (
    <div className="form-row-2">
      <AdminField label="Division">
        <select value={sim.division} onChange={(e) => setSim((s) => ({ ...s, division: e.target.value }))}>
          <option value="">None</option>
          {divisions.map((d) => (
            <option key={d.division_id} value={d.division_id}>
              {d.display_name}
            </option>
          ))}
        </select>
      </AdminField>
      <AdminField label="Size">
        <MaybeNumber
          none="Not given"
          presets={SIZES}
          words={sizeInWords}
          value={sim.bytes}
          onChange={(bytes) => setSim((s) => ({ ...s, bytes }))}
        />
      </AdminField>
      <AdminField label="Goes to (email addresses)">
        <input
          value={sim.to}
          onChange={(e) => setSim((s) => ({ ...s, to: e.target.value }))}
          placeholder="ana@example.com, ben@example.com"
        />
      </AdminField>
      <AdminField label="Subject">
        <input value={sim.subject} onChange={(e) => setSim((s) => ({ ...s, subject: e.target.value }))} />
      </AdminField>
    </div>
  );
}

type SimulatorOutcomeProps = {
  nameOfRole: (id?: string) => string | undefined;
  simResult: {
    required: boolean;
    matched_policies: { policy_id: string; name: string; owner_tier: string }[];
    stages: { role: string; division_id?: string; role_id?: string }[];
  };
};

function SimulatorOutcome({ nameOfRole, simResult }: SimulatorOutcomeProps) {
  return (
    <AdminAlertBanner tone={simResult.required ? "info" : "success"} className="flex-col items-start gap-1.5">
      <div className="flex flex-col gap-1.5">
        <strong>{simResult.required ? "Somebody has to approve this" : "This runs without approval"}</strong>
        {simResult.matched_policies.length > 0 && (
          <div className="flex flex-wrap gap-[5px]">
            {simResult.matched_policies.map((m) => (
              <Badge key={m.policy_id} variant="outline">
                {m.name}
              </Badge>
            ))}
          </div>
        )}
        {simResult.stages.length > 0 && (
          <div className="inline-flex flex-wrap items-center gap-[5px]">
            {simResult.stages.map((st, idx) => (
              <span
                key={idx}
                className="inline-flex items-center gap-[5px] rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text)]"
              >
                <span className={STAGE_NUM_CLS}>{idx + 1}</span>
                {stageWords(st, nameOfRole(st.role_id))}
              </span>
            ))}
          </div>
        )}
      </div>
    </AdminAlertBanner>
  );
}

export function SimulatorModal({
  divisions,
  servers,
  groupOptions,
  nameOfRole,
  ruleEditor,
  ruleActions,
}: SimulatorModalProps) {
  const { simOpen, setSimOpen, sim, setSim, simResult } = ruleEditor;
  const { simRunning, runSimulation, simKillSwitchWarning } = ruleActions;

  return (
    <Modal
      open={simOpen}
      onOpenChange={setSimOpen}
      portal={false}
      className="admin-modal"
      ariaLabel="Policy simulator"
      title={
        <>
          <FlaskConical size={16} className="mr-1.5 inline" />
          Try the approval rules
        </>
      }
      formId="policy-sim-form"
      onSubmit={(e) => void runSimulation(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setSimOpen(false)}>
            Close
          </Button>
          <Button type="submit" variant="accent" disabled={simRunning}>
            {simRunning ? "Checking…" : "Check"}
          </Button>
        </>
      }
    >
      {simKillSwitchWarning && (
        <AdminAlertBanner>
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle size={14} />
            {simKillSwitchWarning}
          </span>
        </AdminAlertBanner>
      )}
      <div className="form-row-2">
        <AdminField label="Tool">
          <ToolSelect
            required
            wholeServers={false}
            servers={servers}
            value={sim.tool}
            onChange={(tool) => setSim((s) => ({ ...s, tool }))}
          />
        </AdminField>
        <AdminField label="Kind of room">
          <select
            value={sim.spaceKind}
            onChange={(e) => setSim((s) => ({ ...s, spaceKind: e.target.value as typeof sim.spaceKind }))}
          >
            <option value="personal">Personal</option>
            <option value="private">Private</option>
            <option value="division">Division</option>
          </select>
        </AdminField>
      </div>
      <SimulatorFields divisions={divisions} sim={sim} setSim={setSim} />
      <AdminToggle
        checked={sim.untrusted}
        onChange={(untrusted) => setSim((s) => ({ ...s, untrusted }))}
        label="The agent has read something from outside the firm"
      />
      <PickField label="The agent has read content of">
        <PickList
          label="Groups"
          options={groupOptions(sim.labels)}
          value={sim.labels}
          onChange={(labels) => setSim((s) => ({ ...s, labels }))}
          empty="The directory has no groups to choose from."
        />
      </PickField>
      {simResult && <SimulatorOutcome nameOfRole={nameOfRole} simResult={simResult} />}
    </Modal>
  );
}
