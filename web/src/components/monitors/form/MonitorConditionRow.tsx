import { Button } from "@/components/ui/Button";
import type { ConditionType } from "@/lib/monitors/monitor-types";
import { Trash2 } from "lucide-react";
import type { FormState, ConditionDraftRow } from "./monitor-form-types";

export const CONDITION_LABELS: [ConditionType, string][] = [
  ["below", "Drops below"],
  ["above", "Rises above"],
  ["crosses", "Crosses"],
  ["change", "Changes by"],
  ["becomes", "Becomes"],
  ["any_change", "Any change"],
  ["new_document", "New document mentions it"],
];
type MonitorConditionRowProps = {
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
export function MonitorConditionRow({
  form,
  touch,
  cleanSubjects,
  cleanFigures,
  c,
  idx,
  updateCond,
  missSub,
  missFig,
}: MonitorConditionRowProps) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <select
        aria-label={`Condition ${idx + 1} rule`}
        className="mon-select"
        value={c.type}
        onChange={(e) => updateCond({ type: e.target.value as ConditionType })}
      >
        {CONDITION_LABELS.map(([v, lbl]) => (
          <option key={v} value={v}>
            {lbl}
          </option>
        ))}
      </select>

      {(cleanSubjects.length > 1 || missSub) && (
        <select
          aria-label={`Condition ${idx + 1} subject`}
          className="mon-select"
          value={c.subject}
          onChange={(e) => updateCond({ subject: e.target.value })}
        >
          <option value="">All subjects</option>
          {missSub && <option value={c.subject}>{c.subject} (no longer listed)</option>}
          {cleanSubjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      )}

      {c.type !== "new_document" && (cleanFigures.length > 1 || missFig) && (
        <select
          aria-label={`Condition ${idx + 1} figure`}
          className="mon-select"
          value={c.figure}
          onChange={(e) => updateCond({ figure: e.target.value })}
        >
          <option value="">All figures</option>
          {missFig && <option value={c.figure}>{c.figure} (no longer listed)</option>}
          {cleanFigures.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
      )}

      {form.conditions.length > 1 && (
        <Button
          size="icon"
          variant="ghost"
          aria-label={`Remove condition ${idx + 1}`}
          className="ml-auto"
          onClick={() => touch((p) => ({ ...p, conditions: p.conditions.filter((x) => x.key !== c.key) }))}
        >
          <Trash2 size={13} />
        </Button>
      )}
    </div>
  );
}
