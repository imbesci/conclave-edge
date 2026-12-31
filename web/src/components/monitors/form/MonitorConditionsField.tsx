import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Plus } from "lucide-react";
import { CheckItem } from "../shared/CheckItem";
import { FieldRow } from "../shared/SectionCard";
import { makeCondition } from "./monitor-form-helpers";
import type { FormState, ConditionDraftRow } from "./monitor-form-types";
import { MonitorConditionRow } from "./MonitorConditionRow";

type MonitorConditionsFieldProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  cleanSubjects: string[];
  cleanFigures: { name: string; note: string }[];
  missingName: (c: ConditionDraftRow, field: "subject" | "figure") => string;
};

type MonitorConditionCardProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  cleanSubjects: string[];
  cleanFigures: { name: string; note: string }[];
  c: ConditionDraftRow;
  idx: number;
  updateCond: (patch: Partial<ConditionDraftRow>) => void;
  missSub: string;
  missFig: string;
};

function MonitorConditionCard({
  form,
  touch,
  cleanSubjects,
  cleanFigures,
  c,
  idx,
  updateCond,
  missSub,
  missFig,
}: MonitorConditionCardProps) {
  return (
    <div className="flex flex-col gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2.5">
      <MonitorConditionRow
        form={form}
        touch={touch}
        cleanSubjects={cleanSubjects}
        cleanFigures={cleanFigures}
        c={c}
        idx={idx}
        updateCond={updateCond}
        missSub={missSub}
        missFig={missFig}
      />

      {(c.type === "below" || c.type === "above" || c.type === "crosses") && (
        <div className="flex items-center gap-2 flex-wrap">
          <Input
            aria-label={`Condition ${idx + 1} limit`}
            value={c.limit}
            maxLength={40}
            placeholder="Limit (e.g. 10%, 4.5x, $250m, BB-)"
            className="flex-[1_1_180px]"
            onChange={(e) => updateCond({ limit: e.target.value })}
          />
          <Input
            aria-label={`Condition ${idx + 1} margin`}
            value={c.margin}
            maxLength={40}
            placeholder="Margin (optional)"
            className="flex-[0_1_165px]"
            onChange={(e) => updateCond({ margin: e.target.value })}
          />
        </div>
      )}

      {c.type === "change" && (
        <div className="flex items-center gap-2 flex-wrap">
          <Input
            aria-label={`Condition ${idx + 1} change amount`}
            value={c.by}
            maxLength={40}
            placeholder="Amount (e.g. 5%, 0.25x, $10m)"
            className="flex-[1_1_160px]"
            onChange={(e) => updateCond({ by: e.target.value })}
          />
          <select
            aria-label={`Condition ${idx + 1} direction`}
            className="mon-select"
            value={c.direction}
            onChange={(e) => updateCond({ direction: e.target.value as "either" | "up" | "down" })}
          >
            <option value="either">Either direction</option>
            <option value="up">Rises only</option>
            <option value="down">Falls only</option>
          </select>
          <select
            aria-label={`Condition ${idx + 1} comparison base`}
            className="mon-select"
            value={c.since}
            onChange={(e) => updateCond({ since: e.target.value as "last" | "baseline" })}
          >
            <option value="last">Since last check</option>
            <option value="baseline">Since start</option>
          </select>
          <CheckItem checked={c.relative} onChange={(v) => updateCond({ relative: v })} label="% of value" />
        </div>
      )}

      {c.type === "becomes" && (
        <Input
          aria-label={`Condition ${idx + 1} target value`}
          value={c.value}
          maxLength={120}
          placeholder="Value (e.g. BB-, Negative, Default)"
          onChange={(e) => updateCond({ value: e.target.value })}
        />
      )}
    </div>
  );
}

export function MonitorConditionsField({
  form,
  touch,
  cleanSubjects,
  cleanFigures,
  missingName,
}: MonitorConditionsFieldProps) {
  return (
    <FieldRow
      label="Alert when"
      action={
        form.conditions.length < 20 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => touch((p) => ({ ...p, conditions: [...p.conditions, makeCondition()] }))}
          >
            <Plus size={12} /> Add condition
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-2">
        {form.conditions.map((c, idx) => {
          const updateCond = (patch: Partial<ConditionDraftRow>) =>
            touch((p) => ({
              ...p,
              conditions: p.conditions.map((x) => (x.key === c.key ? { ...x, ...patch } : x)),
            }));
          const missSub = missingName(c, "subject");
          const missFig = missingName(c, "figure");
          return (
            <MonitorConditionCard
              key={c.key}
              form={form}
              touch={touch}
              cleanSubjects={cleanSubjects}
              cleanFigures={cleanFigures}
              c={c}
              idx={idx}
              updateCond={updateCond}
              missSub={missSub}
              missFig={missFig}
            />
          );
        })}
      </div>
    </FieldRow>
  );
}
