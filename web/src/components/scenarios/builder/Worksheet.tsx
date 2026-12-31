import { ChevronDown, ChevronRight, Plus, Star } from "lucide-react";
import type { ReactNode } from "react";

import { formatInput } from "@/lib/calculators/engine/format-values";
import type { ScenarioDocument, ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/Badge";

import { Section } from "./controls";
import { type Builder, useBuilder } from "./context";
import { FormulaChips } from "./FormulaField";
import { ItemEditor } from "./items/ItemEditors";
import { namedItems } from "./model/named-items";
import { ruleInWords } from "./model/rule-in-words";
import { resultOf } from "./model/results";
import { typeLabel } from "./model/item-types";
import { itemKey, sameItem } from "./model/item-lookup";
import { type ItemKind, type ItemRef } from "./model/model-types";
import type { Named } from "./formula-text";

const INPUT_COLS =
  "grid-cols-[16px_minmax(0,1fr)_110px_96px_120px] max-sm:grid-cols-[16px_minmax(0,1fr)_96px]";
const TABLE_COLS = "grid-cols-[16px_minmax(0,1fr)_110px_120px] max-sm:grid-cols-[16px_minmax(0,1fr)_96px]";
const STEP_COLS = "grid-cols-[16px_minmax(0,1fr)_auto]";

function AddLink({ kind, children }: { kind: ItemKind; children: ReactNode }) {
  const b = useBuilder();
  return (
    <button
      type="button"
      className="cb-link"
      data-testid={`builder-add-${kind}`}
      onClick={() => b.select(b.add(kind))}
    >
      <Plus size={12} className="inline -mt-px" /> {children}
    </button>
  );
}

function Row({ item, cols, children }: { item: ItemRef; cols: string; children: ReactNode }) {
  const b = useBuilder();
  const open = sameItem(b.selected, item);
  const wrong = b.issues.byItem.has(itemKey(item));
  return (
    <div className={cn("cb-row", open && "is-open")} data-testid={`builder-row-${item.kind}`}>
      <button
        type="button"
        className={cn("cb-row-head", cols)}
        aria-expanded={open}
        onClick={() => b.select(open ? null : item)}
      >
        <span className="text-[var(--muted-text)]">
          {wrong ? (
            <span className="cb-dot" title="Has a problem" />
          ) : open ? (
            <ChevronDown size={14} />
          ) : (
            <ChevronRight size={14} />
          )}
        </span>
        {children}
      </button>
      {open && <ItemEditor item={item} />}
    </div>
  );
}

const rangeOf = (i: ScenarioInputDoc): string => {
  if (i.type === "choice") return `${i.options?.length ?? 0} choices`;
  if (i.min === undefined && i.max === undefined) return "";
  return `${i.min ?? "…"} to ${i.max ?? "…"}`;
};

type WorksheetStepsProps = { b: Builder; doc: ScenarioDocument; names: Named[] };

function WorksheetSteps({ b, doc, names }: WorksheetStepsProps) {
  return (
    <Section
      title="Steps"
      hint="Each step can read inputs, tables and other steps"
      action={<AddLink kind="step">Add step</AddLink>}
    >
      <div className="cb-list">
        {doc.formulas.map((step, index) => {
          const item: ItemRef = { kind: "step", index };
          const open = sameItem(b.selected, item);
          const result = resultOf(doc, step.name);
          const problem = b.issues.byItem.get(itemKey(item))?.[0];
          const rules = result
            ? ([
                ["Good when", result.good],
                ["Needs attention when", result.bad],
              ] as const)
            : [];
          return (
            <Row key={index} item={item} cols={STEP_COLS}>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium">{step.label || step.name}</span>
                  {result && (
                    <Badge variant="accent">
                      {result.headline && <Star size={10} fill="currentColor" />}
                      {result.headline ? "Headline result" : "Result"}
                    </Badge>
                  )}
                </span>
                {!open && (
                  <span>
                    <span className="text-[var(--muted-text)]">= </span>
                    <FormulaChips formula={step.formula} names={names} />
                  </span>
                )}
                {!open && problem && <span className="text-[12.5px] text-[var(--alert-ink)]">{problem}</span>}
                {!open && rules.some(([, r]) => r) && (
                  <span className="text-[12px] text-[var(--muted-text)]">
                    {rules
                      .flatMap(([words, r]) => (r ? [`${words} ${ruleInWords(r, result!.format)}`] : []))
                      .join(" · ")}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "self-start whitespace-nowrap pt-px text-right font-semibold tabular-nums",
                  b.validation?.valid === false && "opacity-50",
                )}
              >
                {b.valueOf(step.name) ?? "—"}
              </span>
            </Row>
          );
        })}
      </div>
    </Section>
  );
}

export function Worksheet() {
  const b = useBuilder();
  const { doc } = b;
  const names = namedItems(doc, b.valueOf);
  const tables = doc.tables ?? [];

  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="builder-worksheet">
      <Section
        title="Inputs"
        hint="What people and agents can change"
        action={<AddLink kind="input">Add input</AddLink>}
      >
        <div className="cb-list">
          <div className={cn("cb-cols", INPUT_COLS)}>
            <span />
            <span>Name</span>
            <span className="max-sm:hidden">Type</span>
            <span className="text-right">Starts at</span>
            <span className="text-right max-sm:hidden">Range</span>
          </div>
          {doc.inputs.map((input, index) => (
            <Row key={index} item={{ kind: "input", index }} cols={INPUT_COLS}>
              <span className="min-w-0 truncate font-medium">{input.label || input.name}</span>
              <span className="text-[var(--muted-text)] max-sm:hidden">{typeLabel(input.type)}</span>
              <span className="truncate text-right tabular-nums">
                {formatInput(input, Array.isArray(input.default) ? (input.default[0] ?? 0) : input.default)}
                {input.per_period && <span className="text-[var(--muted-text)]"> each</span>}
              </span>
              <span className="truncate text-right tabular-nums text-[var(--muted-text)] max-sm:hidden">
                {rangeOf(input)}
              </span>
            </Row>
          ))}
        </div>
      </Section>

      <Section
        title="Lookup tables"
        hint="Tiered fees, rating grids, rates by choice"
        action={<AddLink kind="table">Add table</AddLink>}
      >
        {tables.length > 0 && (
          <div className="cb-list">
            {tables.map((table, index) => (
              <Row key={index} item={{ kind: "table", index }} cols={TABLE_COLS}>
                <span className="min-w-0 truncate font-medium">{table.label || table.name}</span>
                <span className="text-[var(--muted-text)] max-sm:hidden">{typeLabel(table.type)}</span>
                <span className="text-right tabular-nums text-[var(--muted-text)]">
                  {table.keys.length} {table.keys.length === 1 ? "row" : "rows"}
                </span>
              </Row>
            ))}
          </div>
        )}
      </Section>

      <WorksheetSteps b={b} doc={doc} names={names} />
    </div>
  );
}
