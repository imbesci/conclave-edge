import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import type { Format } from "@/lib/calculators/engine/engine-types";
import type { ScenarioFormulaDoc, ScenarioOutputDoc } from "@/lib/calculators/scenario-types";
import { ArrowDown, ArrowUp } from "lucide-react";
import { type Builder, useBuilder } from "../context";
import { Switch, Field, Problems, Select, NumberBox } from "../controls";
import { namesUsed } from "../formula-text";
import { FormulaField } from "../FormulaField";
import { RulePicker } from "./RulePicker";
import { namedItems } from "../model/named-items";
import { setResult, patchResult, resultOf, usedBy } from "../model/results";
import { takesUnit } from "../model/item-types";
import { moveAt, findItem, itemKey } from "../model/item-lookup";
import { type ItemRef, FORMATS } from "../model/model-types";
import { patchItem } from "../model/patch-item";
import { EditorFoot } from "./EditorFoot";
import { LabelBox } from "./LabelBox";

type StepResultFieldsProps = { b: Builder; step: ScenarioFormulaDoc; result: ScenarioOutputDoc | undefined };
function StepResultFields({ b, step, result }: StepResultFieldsProps) {
  return (
    <div className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <Switch
          checked={Boolean(result)}
          label="Show as a result"
          testId="builder-result-switch"
          onChange={(on) => b.changeDoc((d) => setResult(d, step, on))}
        />
        {result && (
          <Switch
            checked={Boolean(result.headline)}
            label="Headline on cards and lists"
            onChange={(on) => b.changeDoc((d) => patchResult(d, step.name, { headline: on || undefined }))}
          />
        )}
      </div>
      {result && (
        <div className="grid grid-cols-3 gap-2.5 max-sm:grid-cols-1">
          <Field label="Called, among the results">
            <Input
              value={result.label}
              maxLength={80}
              onChange={(e) => b.changeDoc((d) => patchResult(d, step.name, { label: e.target.value }))}
            />
          </Field>
          {(["good", "bad"] as const).map((tone) => (
            <Field key={tone} label={tone === "good" ? "Good when it is" : "Needs attention when it is"}>
              <RulePicker
                rule={result[tone]}
                format={result.format}
                onChange={(rule) => b.changeDoc((d) => patchResult(d, step.name, { [tone]: rule }))}
              />
            </Field>
          ))}
        </div>
      )}
    </div>
  );
}
type StepEditorFooterProps = {
  index: number;
  b: Builder;
  item: ItemRef;
  step: ScenarioFormulaDoc;
  readers: ScenarioFormulaDoc[];
  move: (to: number) => void;
  open: (name: string) => void;
};

function StepEditorFooter({ index, b, item, step, readers, move, open }: StepEditorFooterProps) {
  return (
    <EditorFoot item={item}>
      {readers.length > 0 && (
        <span className="inline-flex flex-wrap items-center gap-1">
          Used by
          {readers.map((r) => (
            <button key={r.name} type="button" className="cb-chip is-step" onClick={() => open(r.name)}>
              {r.label}
            </button>
          ))}
        </span>
      )}
      {namesUsed(step.formula).length === 0 && step.formula.trim() !== "" && <span>Reads nothing else</span>}
      <span className="inline-flex items-center">
        <Button
          size="icon"
          variant="ghost"
          className="!h-7 !w-7"
          aria-label="Move up"
          disabled={index === 0}
          onClick={() => move(index - 1)}
        >
          <ArrowUp size={13} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="!h-7 !w-7"
          aria-label="Move down"
          disabled={index === b.doc.formulas.length - 1}
          onClick={() => move(index + 1)}
        >
          <ArrowDown size={13} />
        </Button>
      </span>
    </EditorFoot>
  );
}

export function StepEditor({ index }: { index: number }) {
  const b = useBuilder();
  const item: ItemRef = { kind: "step", index };
  const step = b.doc.formulas[index];
  if (!step) return null;
  const set = (patch: Partial<ScenarioFormulaDoc>) => b.change((d) => patchItem(d, item, patch));
  const names = namedItems(b.doc, b.valueOf);
  const result = resultOf(b.doc, step.name);
  const problems = b.issues.byItem.get(itemKey(item));
  const failure = b.failureOf(step.name);
  const reads = b.reads.get(step.name);
  const readers = usedBy(b.doc, step.name);
  const move = (to: number) => {
    b.changeDoc((d) => ({ ...d, formulas: moveAt(d.formulas, index, to) }));
    b.select({ kind: "step", index: to });
  };
  const open = (name: string) => {
    const ref = findItem(b.doc, name);
    if (ref) b.reveal(ref);
  };

  return (
    <div className="cb-editor" data-testid="builder-step-editor">
      <Field label="Name">
        <LabelBox item={item} label={step.label} />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-[11.5px] font-medium text-[var(--muted-text)]">Worked out as</span>
        <FormulaField
          value={step.formula}
          names={names}
          self={step.name}
          invalid={Boolean(problems?.length)}
          testId="builder-formula"
          onChange={(formula) => set({ formula })}
        />
        <Problems items={problems} />
        {!problems?.length && failure && (
          <span className="text-[12.5px] text-[var(--alert-ink)]">Can’t be calculated: {failure}</span>
        )}
        {!problems?.length && reads && (
          <span className="text-[12.5px] leading-snug text-[var(--muted-text)]">Reads as: {reads}</span>
        )}
      </div>

      <div className="grid grid-cols-[170px_100px_120px] gap-2.5 max-sm:grid-cols-2">
        <Field label="Shown as">
          <Select<Format> value={step.format} options={FORMATS} onChange={(format) => set({ format })} />
        </Field>
        {step.format !== "yes_no" && step.format !== "date" && (
          <Field label="Decimals">
            <NumberBox
              optional
              placeholder="Auto"
              value={step.decimals}
              onChange={(d) =>
                set({ decimals: d === undefined ? undefined : Math.max(0, Math.min(6, Math.round(d))) })
              }
            />
          </Field>
        )}
        {takesUnit(step.format) && (
          <Field label="Unit">
            <Input
              value={step.unit ?? ""}
              maxLength={16}
              placeholder="$m, years"
              onChange={(e) => set({ unit: e.target.value || undefined })}
            />
          </Field>
        )}
      </div>

      <StepResultFields b={b} step={step} result={result} />

      <StepEditorFooter
        index={index}
        b={b}
        item={item}
        step={step}
        readers={readers}
        move={move}
        open={open}
      />
    </div>
  );
}
