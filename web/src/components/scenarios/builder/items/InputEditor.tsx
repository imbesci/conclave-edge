import { Input } from "@/components/ui/Input";
import type { InputType } from "@/lib/calculators/engine/engine-types";
import type { ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { useBuilder } from "../context";
import { Field, Select, NumberBox, Switch, CommitBox, Problems } from "../controls";
import { setPerPeriod } from "../model/periods";
import { inputOfType, isNumeric, takesUnit } from "../model/item-types";
import { itemKey } from "../model/item-lookup";
import { type ItemRef, INPUT_TYPES } from "../model/model-types";
import { patchItem } from "../model/patch-item";
import { EditorFoot } from "./EditorFoot";
import { LabelBox } from "./LabelBox";

type SliderRangeFieldsProps = {
  input: ScenarioInputDoc;
  set: (patch: Partial<ScenarioInputDoc>) => void;
  first: string | number | boolean;
  setDefault: (v: number | string | boolean) => void;
  optional: (v: string) => string | undefined;
};

function SliderRangeFields({ input, set, first, setDefault, optional }: SliderRangeFieldsProps) {
  return (
    <div className="grid grid-cols-5 gap-2.5 max-sm:grid-cols-2">
      <Field label="Starts at">
        <NumberBox value={Number(first)} onChange={(v) => v !== undefined && setDefault(v)} />
      </Field>
      <Field label="Lowest">
        <NumberBox optional value={input.min as number | undefined} onChange={(min) => set({ min })} />
      </Field>
      <Field label="Highest">
        <NumberBox optional value={input.max as number | undefined} onChange={(max) => set({ max })} />
      </Field>
      <Field label="Slider step">
        <NumberBox optional value={input.step} onChange={(step) => set({ step })} />
      </Field>
      {takesUnit(input.type) && (
        <Field label="Unit">
          <Input
            value={input.unit ?? ""}
            maxLength={16}
            placeholder="$m, years"
            onChange={(e) => set({ unit: optional(e.target.value) })}
          />
        </Field>
      )}
    </div>
  );
}

type ChoiceFieldsProps = {
  input: ScenarioInputDoc;
  set: (patch: Partial<ScenarioInputDoc>) => void;
  first: string | number | boolean;
  setDefault: (v: number | string | boolean) => void;
};

function ChoiceFields({ input, set, first, setDefault }: ChoiceFieldsProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_190px] gap-2.5 max-sm:grid-cols-1">
      <Field label="Choices, separated by commas">
        <CommitBox
          value={(input.options ?? []).join(", ")}
          onCommit={(text) => {
            const options = [
              ...new Set(
                text
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              ),
            ];
            if (options.length)
              set({ options, default: options.includes(String(first)) ? first : options[0]! });
          }}
        />
      </Field>
      <Field label="Starts at">
        <Select
          value={String(first)}
          options={(input.options ?? []).map((o) => ({ value: o, label: o }))}
          onChange={setDefault}
        />
      </Field>
    </div>
  );
}

export function InputEditor({ index }: { index: number }) {
  const b = useBuilder();
  const item: ItemRef = { kind: "input", index };
  const input = b.doc.inputs[index];
  if (!input) return null;
  const periods = b.doc.periods?.count ?? 0;
  const set = (patch: Partial<ScenarioInputDoc>) => b.change((d) => patchItem(d, item, patch));
  const replace = (next: ScenarioInputDoc) =>
    b.changeDoc((d) => ({ ...d, inputs: d.inputs.map((x, i) => (i === index ? next : x)) }));
  const first = Array.isArray(input.default) ? (input.default[0] ?? 0) : input.default;
  const setDefault = (v: number | string | boolean) =>
    set({ default: input.per_period && periods > 0 ? Array(periods).fill(v) : v });
  const optional = (v: string) => v || undefined;

  return (
    <div className="cb-editor" data-testid="builder-input-editor">
      <div className="grid grid-cols-[minmax(0,1fr)_170px] gap-2.5 max-sm:grid-cols-1">
        <Field label="Name">
          <LabelBox item={item} label={input.label} />
        </Field>
        <Field label="Type">
          <Select<InputType>
            value={input.type}
            options={INPUT_TYPES}
            onChange={(type) => replace(inputOfType(input, type, periods))}
          />
        </Field>
      </div>

      {isNumeric(input.type) && (
        <SliderRangeFields
          input={input}
          set={set}
          first={first}
          setDefault={setDefault}
          optional={optional}
        />
      )}
      {input.type === "date" && (
        <Field label="Starts at" className="max-w-[190px]">
          <Input
            type="date"
            value={String(first)}
            onChange={(e) => e.target.value && setDefault(e.target.value)}
          />
        </Field>
      )}
      {input.type === "switch" && (
        <Switch checked={Boolean(first)} label={first ? "Starts on" : "Starts off"} onChange={setDefault} />
      )}
      {input.type === "choice" && (
        <ChoiceFields input={input} set={set} first={first} setDefault={setDefault} />
      )}

      <div className="grid grid-cols-[190px_minmax(0,1fr)] gap-2.5 max-sm:grid-cols-1">
        <Field label="Group">
          <Input
            value={input.group ?? ""}
            maxLength={60}
            placeholder="Assumptions"
            onChange={(e) => set({ group: optional(e.target.value) })}
          />
        </Field>
        <Field label="Note">
          <Input
            value={input.note ?? ""}
            maxLength={400}
            placeholder="What this is, or where it comes from"
            onChange={(e) => set({ note: optional(e.target.value) })}
          />
        </Field>
      </div>

      <Problems items={b.issues.byItem.get(itemKey(item))} />
      <EditorFoot item={item}>
        {periods > 0 && (isNumeric(input.type) || input.type === "date") && (
          <Switch
            checked={Boolean(input.per_period)}
            label="A value for each period"
            onChange={(on) => replace(setPerPeriod(input, on, periods))}
          />
        )}
      </EditorFoot>
    </div>
  );
}
