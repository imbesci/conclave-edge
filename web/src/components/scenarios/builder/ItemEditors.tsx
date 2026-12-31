import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import type { Format, InputType, Rule } from "@/lib/scenario-engine";
import type {
  ScenarioFormulaDoc,
  ScenarioInputDoc,
  ScenarioOutputDoc,
  ScenarioTableDoc,
} from "@/lib/scenarios";
import { Button, Input } from "../../ui/primitives";

import { CommitBox, Field, NumberBox, Problems, Select, Switch } from "./controls";
import { type Builder, useBuilder } from "./context";
import { FormulaField } from "./FormulaField";
import { namesUsed } from "./formula-text";
import {
  cleanName,
  findItem,
  FORMATS,
  INPUT_TYPES,
  inputOfType,
  isNumeric,
  isUnnamed,
  itemAt,
  itemKey,
  lostWith,
  moveAt,
  namedItems,
  patchItem,
  patchResult,
  removeAt,
  removeItem,
  resultOf,
  RULE_WORDS,
  setPerPeriod,
  setResult,
  TABLE_TYPES,
  takesUnit,
  usedBy,
  type ItemRef,
} from "./model";

export function ItemEditor({ item }: { item: ItemRef }) {
  if (item.kind === "input") return <InputEditor index={item.index} />;
  if (item.kind === "table") return <TableEditor index={item.index} />;
  return <StepEditor index={item.index} />;
}

function LabelBox({ item, label }: { item: ItemRef; label: string }) {
  const b = useBuilder();
  const fresh = isUnnamed(label);
  return (
    <Input
      value={label}
      maxLength={80}
      autoFocus={fresh}
      onFocus={(e) => fresh && e.currentTarget.select()}
      onChange={(e) => b.change((d) => patchItem(d, item, { label: e.target.value }))}
      onBlur={() => b.settleName(item)}
      onKeyDown={(e) => e.key === "Enter" && b.settleName(item)}
    />
  );
}

function EditorFoot({ item, children }: { item: ItemRef; children?: React.ReactNode }) {
  const b = useBuilder();
  const it = itemAt(b.doc, item);
  if (!it) return null;
  const readers = usedBy(b.doc, it.name);
  const onlyOne =
    item.kind !== "table" && (item.kind === "input" ? b.doc.inputs : b.doc.formulas).length <= 1;

  const remove = async () => {
    const before = { doc: b.doc, tests: b.tests };
    const lost = lostWith(before, item);
    if (readers.length || lost.length) {
      const names = readers.map((r) => `“${r.label}”`).join(", ");
      const ok = await confirmDialog({
        title: `Remove “${it.label}”?`,
        body: [
          readers.length
            ? `${names} ${readers.length === 1 ? "uses" : "use"} it and will show an error until changed.`
            : "",
          lost.length ? `This also removes ${lost.join(", ")}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
        confirm: "Remove",
        danger: true,
      });
      if (!ok) return;
    }
    const after = removeItem(before, item);
    b.select(null);
    b.change((d) => (d.doc === before.doc && d.tests === before.tests ? after : removeItem(d, item)));
    toast(`Removed “${it.label}”`, {
      action: {
        label: "Undo",
        onClick: () => b.change((d) => (d.doc === after.doc && d.tests === after.tests ? before : d)),
      },
    });
  };

  return (
    <div className="cb-foot">
      <label className="inline-flex items-center gap-2">
        <span>Name in formulas</span>
        <CommitBox
          className="cb-name"
          value={it.name}
          spellCheck={false}
          maxLength={40}
          aria-label="Name in formulas"
          onCommit={(text) => {
            const name = cleanName(b.doc, item, text);
            if (name) b.rename(item, name);
          }}
        />
      </label>
      {children}
      <Button
        size="sm"
        variant="ghost"
        className="ml-auto"
        disabled={onlyOne}
        title={onlyOne ? `A calculator needs at least one ${item.kind}` : undefined}
        data-testid="builder-remove-item"
        onClick={() => void remove()}
      >
        <Trash2 size={13} /> Remove
      </Button>
    </div>
  );
}

function InputEditor({ index }: { index: number }) {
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

function TableEditor({ index }: { index: number }) {
  const b = useBuilder();
  const item: ItemRef = { kind: "table", index };
  const table = b.doc.tables?.[index];
  if (!table) return null;
  const set = (patch: Partial<ScenarioTableDoc>) => b.change((d) => patchItem(d, item, patch));
  const tidyKeys = (keys: (string | number)[]) =>
    keys.every((k) => String(k).trim() !== "" && Number.isFinite(Number(k)))
      ? keys.map(Number)
      : keys.map(String);
  const lastKey = table.keys[table.keys.length - 1];

  return (
    <div className="cb-editor" data-testid="builder-table-editor">
      <div className="grid grid-cols-[minmax(0,1fr)_170px] gap-2.5 max-sm:grid-cols-1">
        <Field label="Name">
          <LabelBox item={item} label={table.label} />
        </Field>
        <Field label="Values are">
          <Select<InputType> value={table.type} options={TABLE_TYPES} onChange={(type) => set({ type })} />
        </Field>
      </div>

      <div className="flex max-w-[460px] flex-col gap-1.5">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_32px] gap-2">
          <Input
            value={table.key_label ?? ""}
            maxLength={60}
            placeholder="Key"
            aria-label="Heading of the key column"
            className="!h-7 text-[12px] font-medium"
            onChange={(e) => set({ key_label: e.target.value || undefined })}
          />
          <span className="self-center text-[11.5px] font-medium text-[var(--muted-text)]">Value</span>
        </div>
        {table.keys.map((key, row) => (
          <div key={row} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_32px] gap-2">
            <CommitBox
              value={String(key)}
              aria-label={`Key ${row + 1}`}
              onCommit={(text) =>
                set({ keys: tidyKeys(table.keys.map((k, i) => (i === row ? text.trim() : k))) })
              }
            />
            <NumberBox
              value={table.values[row] ?? 0}
              aria-label={`Value ${row + 1}`}
              onChange={(v) =>
                v !== undefined && set({ values: table.values.map((x, i) => (i === row ? v : x)) })
              }
            />
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Remove row ${row + 1}`}
              disabled={table.keys.length <= 1}
              onClick={() => set({ keys: removeAt(table.keys, row), values: removeAt(table.values, row) })}
            >
              <Trash2 size={13} />
            </Button>
          </div>
        ))}
        <button
          type="button"
          className="cb-link self-start"
          onClick={() =>
            set({
              keys: [
                ...table.keys,
                typeof lastKey === "number" ? lastKey + 100 : `Row ${table.keys.length + 1}`,
              ],
              values: [...table.values, table.values[table.values.length - 1] ?? 0],
            })
          }
        >
          <Plus size={12} className="inline -mt-px" /> Add row
        </button>
      </div>
      <p className="m-0 text-[12.5px] leading-snug text-[var(--muted-text)]">
        Read it in a formula with <code className="font-mono text-[12px]">lookup({table.name}, key)</code>.
        Number keys must go up row by row; a lookup takes the last row at or below the key. When the key is a
        percent or bps, write fractions: 0.5 for 50%, 0.025 for 250 bps.
      </p>

      <Problems items={b.issues.byItem.get(itemKey(item))} />
      <EditorFoot item={item} />
    </div>
  );
}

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

function StepEditor({ index }: { index: number }) {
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
        {namesUsed(step.formula).length === 0 && step.formula.trim() !== "" && (
          <span>Reads nothing else</span>
        )}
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
    </div>
  );
}

const NOT_SET = "none";
const UNIT: Partial<Record<Format, string>> = { percent: "%", bps: "bps", multiple: "x" };

function RulePicker({
  rule,
  format,
  onChange,
}: {
  rule: Rule | undefined;
  format: Format;
  onChange: (rule: Rule | undefined) => void;
}) {
  if (format === "yes_no") {
    return (
      <Select
        value={rule ? (rule.value ? "yes" : "no") : NOT_SET}
        options={[
          { value: NOT_SET, label: "Not set" },
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]}
        onChange={(v) => onChange(v === NOT_SET ? undefined : { op: "=", value: v === "yes" })}
      />
    );
  }
  const value = typeof rule?.value === "number" ? rule.value : 0;
  return (
    <div className="flex items-center gap-1.5">
      <Select
        className={rule ? "!w-[112px] flex-none" : undefined}
        value={rule ? rule.op : NOT_SET}
        options={[
          { value: NOT_SET, label: "Not set" },
          ...RULE_WORDS.map((w) => ({ value: w.op as string, label: w.label })),
        ]}
        onChange={(op) => onChange(op === NOT_SET ? undefined : { op: op as Rule["op"], value })}
      />
      {rule && (
        <>
          <NumberBox
            value={value}
            aria-label="Value"
            className="min-w-0"
            onChange={(v) => v !== undefined && onChange({ op: rule.op, value: v })}
          />
          {UNIT[format] && <span className="text-[12.5px] text-[var(--muted-text)]">{UNIT[format]}</span>}
        </>
      )}
    </div>
  );
}
