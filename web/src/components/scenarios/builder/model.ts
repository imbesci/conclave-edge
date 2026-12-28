/** Changes to a calculator document while it is being built. Nothing here touches React or the network. */

import type { Format, InputType, Rule } from "@/lib/scenario-engine";
import type {
  CalculatorTestCase,
  ScenarioDocument,
  ScenarioFormulaDoc,
  ScenarioInputDoc,
  ScenarioOutputDoc,
  ScenarioTableDoc,
} from "@/lib/scenarios";

import { isReserved, namesUsed, renameInFormula, type Named, type NamedKind } from "./formula-text";

export type ItemKind = NamedKind;
/** One row of the worksheet or one box of the map. */
export type ItemRef = { kind: ItemKind; index: number };
export type Draft = { doc: ScenarioDocument; tests: CalculatorTestCase[] };

export const itemKey = (ref: ItemRef): string => `${ref.kind}:${ref.index}`;
export const sameItem = (a: ItemRef | null, b: ItemRef | null): boolean => Boolean(a && b && a.kind === b.kind && a.index === b.index);

export const INPUT_TYPES: { value: InputType; label: string }[] = [
  { value: "percent", label: "Percent" },
  { value: "currency", label: "Money" },
  { value: "number", label: "Number" },
  { value: "multiple", label: "Multiple (x)" },
  { value: "bps", label: "Basis points" },
  { value: "date", label: "Date" },
  { value: "choice", label: "Choice" },
  { value: "switch", label: "On / off" },
];
export const FORMATS: { value: Format; label: string }[] = [
  { value: "percent", label: "Percent" },
  { value: "currency", label: "Money" },
  { value: "number", label: "Number" },
  { value: "multiple", label: "Multiple (x)" },
  { value: "bps", label: "Basis points" },
  { value: "date", label: "Date" },
  { value: "yes_no", label: "Yes / no" },
];
export const TABLE_TYPES = INPUT_TYPES.filter((t) => ["number", "percent", "bps", "multiple", "currency"].includes(t.value));
export const RULE_WORDS: { op: Rule["op"]; label: string }[] = [
  { op: ">=", label: "at least" },
  { op: ">", label: "above" },
  { op: "<=", label: "at most" },
  { op: "<", label: "below" },
  { op: "=", label: "exactly" },
  { op: "!=", label: "anything but" },
];
export const typeLabel = (type: string): string =>
  INPUT_TYPES.find((t) => t.value === type)?.label ?? FORMATS.find((t) => t.value === type)?.label ?? type;

const NUMERIC = new Set<string>(["number", "percent", "bps", "multiple", "currency"]);
export const isNumeric = (type: string): boolean => NUMERIC.has(type);
export const takesUnit = (type: string): boolean => type === "currency" || type === "number";

// ------------------------------------------------------------------------------------------- names

/** A name formulas can use, made from what someone called the thing. */
export function toIdentifier(raw: string, fallback = "item"): string {
  const clean = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!clean) return fallback;
  const name = (/^[a-z]/.test(clean) ? clean : `v_${clean}`).slice(0, 40).replace(/_+$/, "");
  return isReserved(name) ? `${name}_value` : name;
}

export function toSlug(raw: string): string {
  const clean = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (clean.length >= 2 ? clean : "custom-calculator").slice(0, 48);
}

export const allNames = (doc: ScenarioDocument): string[] => [
  ...doc.inputs.map((i) => i.name),
  ...(doc.tables ?? []).map((t) => t.name),
  ...doc.formulas.map((f) => f.name),
];

/** `base`, or `base_2`, `base_3`… when that is taken. */
export function uniqueName(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, 40 - String(n).length - 1)}_${n}`;
    if (!used.has(next)) return next;
  }
}

function listOf(doc: ScenarioDocument, kind: ItemKind): { name: string; label: string }[] {
  return kind === "input" ? doc.inputs : kind === "table" ? (doc.tables ?? []) : doc.formulas;
}
export const itemAt = (doc: ScenarioDocument, ref: ItemRef): { name: string; label: string } | undefined => listOf(doc, ref.kind)[ref.index];

export function findItem(doc: ScenarioDocument, name: string): ItemRef | null {
  for (const kind of ["input", "table", "step"] as const) {
    const index = listOf(doc, kind).findIndex((x) => x.name === name);
    if (index >= 0) return { kind, index };
  }
  return null;
}

const renameKeys = <T,>(record: Record<string, T>, from: string, to: string): Record<string, T> =>
  from in record ? Object.fromEntries(Object.entries(record).map(([k, v]) => [k === from ? to : k, v])) : record;

/** Give something a new name everywhere it is mentioned: formulas, results, charts, saved cases and tests. */
export function renameItem({ doc, tests }: Draft, from: string, to: string): Draft {
  if (from === to) return { doc, tests };
  const swap = (n: string) => (n === from ? to : n);
  const named = <T extends { name: string }>(items: T[]): T[] => items.map((x) => (x.name === from ? { ...x, name: to } : x));
  const next: ScenarioDocument = {
    ...doc,
    inputs: named(doc.inputs),
    formulas: named(doc.formulas).map((f) => ({ ...f, formula: renameInFormula(f.formula, from, to) })),
    outputs: named(doc.outputs),
  };
  if (doc.tables) next.tables = named(doc.tables);
  if (doc.charts) next.charts = doc.charts.map((c) => ({ ...c, over: swap(c.over), show: c.show.map(swap) }));
  if (doc.cases) next.cases = doc.cases.map((c) => ({ ...c, values: renameKeys(c.values, from, to) }));
  if (doc.sensitivity) {
    const s = doc.sensitivity;
    next.sensitivity = { output: swap(s.output), rows: { ...s.rows, input: swap(s.rows.input) }, columns: { ...s.columns, input: swap(s.columns.input) } };
  }
  return {
    doc: next,
    tests: tests.map((t) => ({ ...t, inputs: renameKeys(t.inputs, from, to), expect: renameKeys(t.expect, from, to) })),
  };
}

/** Make an item's formula name again from its label, and change it everywhere. Done once the label is finished. */
export function nameFromLabel(draft: Draft, ref: ItemRef): Draft {
  const item = itemAt(draft.doc, ref);
  if (!item || !item.label.trim()) return draft;
  const others = allNames(draft.doc).filter((n) => n !== item.name);
  return renameItem(draft, item.name, uniqueName(toIdentifier(item.label, item.name), others));
}

/** The formula name someone typed, made valid and unlike any other. Empty when nothing usable was typed. */
export function cleanName(doc: ScenarioDocument, ref: ItemRef, typed: string): string {
  const current = itemAt(doc, ref)?.name ?? "";
  const wanted = toIdentifier(typed, "");
  return wanted ? uniqueName(wanted, allNames(doc).filter((n) => n !== current)) : "";
}

// ------------------------------------------------------------------------------------------- changing items

const patchAt = <T,>(items: T[], index: number, patch: Partial<T>): T[] => items.map((x, i) => (i === index ? { ...x, ...patch } : x));
export const removeAt = <T,>(items: T[], index: number): T[] => items.filter((_, i) => i !== index);
export function moveAt<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length || from === to) return items;
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

type AnyPatch = Partial<ScenarioInputDoc> | Partial<ScenarioTableDoc> | Partial<ScenarioFormulaDoc>;

/** Change one input, table or step. A step that is shown as a result keeps the result's look in step with it. */
export function patchItem(draft: Draft, ref: ItemRef, patch: AnyPatch): Draft {
  const { doc } = draft;
  if (ref.kind === "input") return { ...draft, doc: { ...doc, inputs: patchAt(doc.inputs, ref.index, patch as Partial<ScenarioInputDoc>) } };
  if (ref.kind === "table") return { ...draft, doc: { ...doc, tables: patchAt(doc.tables ?? [], ref.index, patch as Partial<ScenarioTableDoc>) } };
  const before = doc.formulas[ref.index];
  if (!before) return draft;
  const after = { ...before, ...(patch as Partial<ScenarioFormulaDoc>) };
  const outputs = doc.outputs.map((o) => {
    if (o.name !== before.name) return o;
    const next = { ...o };
    for (const key of ["label", "format", "unit", "decimals"] as const) {
      // How the number is written always follows the step. A label someone gave the result itself is left alone.
      if (key === "label" && o.label !== before.label) continue;
      if (after[key] === undefined) delete next[key];
      else (next as Record<string, unknown>)[key] = after[key];
    }
    if (next.format !== o.format) {
      delete next.good;
      delete next.bad;
    }
    return next;
  });
  return { ...draft, doc: { ...doc, formulas: patchAt(doc.formulas, ref.index, after), outputs } };
}

export function inputOfType(input: ScenarioInputDoc, type: InputType, periods: number): ScenarioInputDoc {
  const base = type === "switch" ? false : type === "choice" ? "Option A" : type === "date" ? "2026-12-31" : 0;
  const perPeriod = Boolean(input.per_period) && periods > 0 && (isNumeric(type) || type === "date");
  const next: ScenarioInputDoc = { ...input, type, default: perPeriod ? Array(periods).fill(base) : base };
  delete next.options;
  delete next.per_period;
  if (perPeriod) next.per_period = true;
  if (type === "choice") next.options = ["Option A", "Option B"];
  if (!isNumeric(type)) for (const k of ["min", "max", "step", "suggested"] as const) delete next[k];
  else if (next.min === undefined || next.max === undefined) Object.assign(next, { min: 0, max: 100, step: 1, suggested: { min: 0, max: 100 } });
  if (!takesUnit(type)) delete next.unit;
  return next;
}

export function addInput(doc: ScenarioDocument): { doc: ScenarioDocument; ref: ItemRef } {
  const n = doc.inputs.length + 1;
  const name = uniqueName(`input_${n}`, allNames(doc));
  const input: ScenarioInputDoc = { name, label: `Input ${n}`, type: "number", default: 10, min: 0, max: 100, step: 1, suggested: { min: 0, max: 100 } };
  return { doc: { ...doc, inputs: [...doc.inputs, input] }, ref: { kind: "input", index: doc.inputs.length } };
}

export function addTable(doc: ScenarioDocument): { doc: ScenarioDocument; ref: ItemRef } {
  const tables = doc.tables ?? [];
  const n = tables.length + 1;
  const table: ScenarioTableDoc = {
    name: uniqueName(`table_${n}`, allNames(doc)), label: `Table ${n}`, type: "percent",
    key_label: "From", keys: [0, 100, 500], values: [2, 1.75, 1.5],
  };
  return { doc: { ...doc, tables: [...tables, table] }, ref: { kind: "table", index: tables.length } };
}

export function addStep(doc: ScenarioDocument): { doc: ScenarioDocument; ref: ItemRef } {
  const n = doc.formulas.length + 1;
  const step: ScenarioFormulaDoc = { name: uniqueName(`step_${n}`, allNames(doc)), label: `Step ${n}`, formula: "", format: "number" };
  return { doc: { ...doc, formulas: [...doc.formulas, step] }, ref: { kind: "step", index: doc.formulas.length } };
}

/** Take something out, with whatever only made sense because of it: its result, its chart lines, its test checks. */
export function removeItem({ doc, tests }: Draft, ref: ItemRef): Draft {
  const name = itemAt(doc, ref)?.name;
  if (name === undefined) return { doc, tests };
  const without = <T,>(record: Record<string, T>): Record<string, T> =>
    name in record ? Object.fromEntries(Object.entries(record).filter(([k]) => k !== name)) : record;
  const next: ScenarioDocument = { ...doc };
  if (ref.kind === "input") next.inputs = removeAt(doc.inputs, ref.index);
  else if (ref.kind === "table") next.tables = removeAt(doc.tables ?? [], ref.index);
  else {
    next.formulas = removeAt(doc.formulas, ref.index);
    next.outputs = doc.outputs.filter((o) => o.name !== name);
  }
  if (next.tables && next.tables.length === 0) delete next.tables;
  if (doc.charts) {
    const charts = doc.charts
      .filter((c) => c.over !== name)
      .map((c) => ({ ...c, show: c.show.filter((s) => s !== name) }))
      .filter((c) => c.show.length > 0);
    if (charts.length) next.charts = charts;
    else delete next.charts;
  }
  const s = doc.sensitivity;
  if (s && [s.output, s.rows.input, s.columns.input].includes(name)) delete next.sensitivity;
  if (doc.cases && ref.kind === "input") next.cases = doc.cases.map((c) => ({ ...c, values: without(c.values) }));
  return {
    doc: next,
    tests: tests
      .map((t) => ({ ...t, inputs: without(t.inputs), expect: without(t.expect) }))
      .filter((t) => Object.keys(t.expect).length > 0),
  };
}

/** What else goes when an item is removed, in words for the question that asks first. Empty when nothing does. */
export function lostWith(draft: Draft, ref: ItemRef): string[] {
  const name = itemAt(draft.doc, ref)?.name ?? "";
  const after = removeItem(draft, ref);
  const count = (n: number, one: string, many = `${one}s`) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
  const whole = draft.tests.length - after.tests.length;
  return [
    ...count(whole, "test that checks only this", "tests that check only this"),
    ...count(draft.tests.filter((t) => name in t.expect).length - whole, "test check"),
    ...count(after.tests.length ? draft.tests.filter((t) => name in t.inputs).length : 0, "value set in a test", "values set in tests"),
    ...count((draft.doc.charts?.length ?? 0) - (after.doc.charts?.length ?? 0), "chart"),
    ...(draft.doc.sensitivity && !after.doc.sensitivity ? ["the two-way table"] : []),
  ];
}

/**
 * Steps the server worked out to be yes/no answers, marked as such here too. It decides this from the formula, and
 * a result's targets depend on it.
 */
export function adoptYesNo(draft: Draft, checked: ScenarioDocument): Draft {
  const yesNo = new Set(checked.formulas.filter((f) => f.format === "yes_no").map((f) => f.name));
  return draft.doc.formulas.reduce(
    (d, f, index) => (yesNo.has(f.name) && f.format !== "yes_no" ? patchItem(d, { kind: "step", index }, { format: "yes_no" }) : d),
    draft,
  );
}

/** Whether an item still has the name it was given when added, so its editor opens ready to be typed over. */
export const isUnnamed = (label: string): boolean => /^(Input|Table|Step) \d+$/.test(label);

/** The steps that read `name`. */
export const usedBy = (doc: ScenarioDocument, name: string): ScenarioFormulaDoc[] =>
  doc.formulas.filter((f) => f.name !== name && namesUsed(f.formula).includes(name));

// ------------------------------------------------------------------------------------------- results

export const resultOf = (doc: ScenarioDocument, stepName: string): ScenarioOutputDoc | undefined => doc.outputs.find((o) => o.name === stepName);

/** Show a step among the results, or stop showing it. */
export function setResult(doc: ScenarioDocument, step: ScenarioFormulaDoc, on: boolean): ScenarioDocument {
  if (!on) return { ...doc, outputs: doc.outputs.filter((o) => o.name !== step.name) };
  if (resultOf(doc, step.name)) return doc;
  const out: ScenarioOutputDoc = { name: step.name, label: step.label, format: step.format };
  if (step.unit) out.unit = step.unit;
  if (step.decimals !== undefined) out.decimals = step.decimals;
  if (!doc.outputs.some((o) => o.headline)) out.headline = true;
  return { ...doc, outputs: [...doc.outputs, out] };
}

export const patchResult = (doc: ScenarioDocument, stepName: string, patch: Partial<ScenarioOutputDoc>): ScenarioDocument => ({
  ...doc,
  outputs: doc.outputs.map((o) => {
    if (o.name !== stepName) return o;
    const next = { ...o, ...patch };
    for (const k of Object.keys(patch) as (keyof ScenarioOutputDoc)[]) if (patch[k] === undefined) delete next[k];
    return next;
  }),
});

export function ruleInWords(rule: Rule | undefined, format: Format): string {
  if (!rule) return "";
  if (typeof rule.value === "boolean") return rule.value ? "Yes" : "No";
  const unit = format === "percent" ? "%" : format === "bps" ? " bps" : format === "multiple" ? "x" : "";
  return `${RULE_WORDS.find((w) => w.op === rule.op)?.label ?? rule.op} ${rule.value}${unit}`;
}

// ------------------------------------------------------------------------------------------- periods

export function setPeriodCount(doc: ScenarioDocument, count: number): ScenarioDocument {
  if (count <= 0) {
    const next = { ...doc, inputs: doc.inputs.map((i) => (i.per_period ? flatInput(i) : i)) };
    delete next.periods;
    return next;
  }
  const n = Math.max(1, Math.min(60, Math.round(count)));
  const labels = doc.periods?.labels ?? [];
  return {
    ...doc,
    periods: { count: n, labels: Array.from({ length: n }, (_, k) => labels[k] || `Year ${k + 1}`) },
    inputs: doc.inputs.map((i) => {
      if (!i.per_period || !Array.isArray(i.default)) return i;
      const values = i.default;
      const fill = values.length ? values[values.length - 1]! : 0;
      return { ...i, default: Array.from({ length: n }, (_, k) => values[k] ?? fill) };
    }),
  };
}

function flatInput(input: ScenarioInputDoc): ScenarioInputDoc {
  const next = { ...input, default: Array.isArray(input.default) ? (input.default[0] ?? 0) : input.default };
  delete next.per_period;
  return next;
}

/** Give an input one value for each period, or one value for all of them. */
export function setPerPeriod(input: ScenarioInputDoc, on: boolean, periods: number): ScenarioInputDoc {
  if (!on || periods <= 0) return flatInput(input);
  const base = Array.isArray(input.default) ? (input.default[0] ?? 0) : (input.default as number | string);
  return { ...input, per_period: true, default: Array(periods).fill(base) };
}

// ------------------------------------------------------------------------------------------- the map

export type MapNode = { ref: ItemRef; name: string; label: string; column: number; row: number; isResult: boolean; headline: boolean };
export type MapEdge = { from: string; to: string };

/**
 * Where each box of the map goes. Inputs and tables are listed down the left. A step sits one column after the last
 * thing it reads, level with the middle of what it reads, so lines run across instead of through other boxes.
 * `row` is a height in boxes and need not be whole.
 */
export function layoutMap(doc: ScenarioDocument): { nodes: MapNode[]; edges: MapEdge[] } {
  const column = new Map<string, number>();
  const row = new Map<string, number>();
  [...doc.inputs, ...(doc.tables ?? [])].forEach((x, k) => {
    column.set(x.name, 0);
    row.set(x.name, k);
  });
  const needs = new Map(doc.formulas.map((f) => [f.name, namesUsed(f.formula).filter((n) => n !== f.name)]));
  const visiting = new Set<string>();
  const columnOf = (name: string): number => {
    const known = column.get(name);
    if (known !== undefined) return known;
    if (!needs.has(name) || visiting.has(name)) return 0; // something undefined, or a circle: the server says so
    visiting.add(name);
    const col = 1 + Math.max(0, ...needs.get(name)!.map(columnOf));
    visiting.delete(name);
    column.set(name, col);
    return col;
  };
  for (const f of doc.formulas) columnOf(f.name);

  const last = Math.max(0, ...column.values());
  for (let col = 1; col <= last; col++) {
    const wanted = doc.formulas
      .filter((f) => column.get(f.name) === col)
      .map((f) => {
        const read = needs.get(f.name)!.flatMap((n) => (row.has(n) ? [row.get(n)!] : []));
        return { name: f.name, at: read.length ? read.reduce((a, b) => a + b, 0) / read.length : 0 };
      })
      .sort((a, b) => a.at - b.at);
    let free = -Infinity;
    for (const w of wanted) {
      free = Math.max(w.at, free);
      row.set(w.name, free);
      free += 1;
    }
  }

  const place = (ref: ItemRef, item: { name: string; label: string }): MapNode => {
    const out = ref.kind === "step" ? resultOf(doc, item.name) : undefined;
    return {
      ref, name: item.name, label: item.label, column: column.get(item.name) ?? 0, row: row.get(item.name) ?? 0,
      isResult: Boolean(out), headline: Boolean(out?.headline),
    };
  };
  const nodes = [
    ...doc.inputs.map((x, index) => place({ kind: "input", index }, x)),
    ...(doc.tables ?? []).map((x, index) => place({ kind: "table", index }, x)),
    ...doc.formulas.map((x, index) => place({ kind: "step", index }, x)),
  ];
  const edges = doc.formulas.flatMap((f) => (needs.get(f.name) ?? []).filter((n) => column.has(n)).map((from) => ({ from, to: f.name })));
  return { nodes, edges };
}

// ------------------------------------------------------------------------------------------- problems

export type Issues = { byItem: Map<string, string[]>; general: string[] };

const WHERE = /^(inputs|tables|formulas|outputs)(?:\[(\d+)\]|\.([a-z][a-z0-9_]*))(?:\.([a-z_]+))?(?:\[\d+\])?: (.*)$/s;
const KIND: Record<string, ItemKind> = { inputs: "input", tables: "table", formulas: "step", outputs: "step" };

/** The server's problems, each beside the row it is about. One it does not place stays in `general`. */
export function placeIssues(problems: string[], doc: ScenarioDocument): Issues {
  const byItem = new Map<string, string[]>();
  const general: string[] = [];
  for (const problem of problems) {
    const m = WHERE.exec(problem);
    let ref: ItemRef | null = null;
    if (m) {
      const kind = KIND[m[1]!]!;
      if (m[3]) ref = findItem(doc, m[3]);
      else if (m[1] === "outputs") ref = findItem(doc, doc.outputs[Number(m[2])]?.name ?? "");
      else if (listOf(doc, kind)[Number(m[2])]) ref = { kind, index: Number(m[2]) };
    }
    if (!ref || !m) {
      general.push(problem);
      continue;
    }
    const said = m[4] && !["formula", "label"].includes(m[4]) ? `${m[4].replace(/_/g, " ")}: ${m[5]}` : m[5]!;
    byItem.set(itemKey(ref), [...(byItem.get(itemKey(ref)) ?? []), said.replace(/`/g, "")]);
  }
  return { byItem, general };
}

// ------------------------------------------------------------------------------------------- whole documents

/** Everything formulas can name, for the list that opens while typing. */
export const namedItems = (doc: ScenarioDocument, valueOf: (name: string) => string | undefined): Named[] => [
  ...doc.inputs.map((i): Named => ({ name: i.name, label: i.label, kind: "input", value: valueOf(i.name) })),
  ...(doc.tables ?? []).map((t): Named => ({ name: t.name, label: t.label, kind: "table" })),
  ...doc.formulas.map((f): Named => ({ name: f.name, label: f.label, kind: "step", value: valueOf(f.name) })),
];

const isRecord = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const fromName = (name: string): string => name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/**
 * A document someone pasted or imported, with everything the screens read in place: every item has a name and a
 * label, every step a formula, every table its rows. What is wrong with it is left for the server to say. Null when
 * it is not a calculator at all.
 */
export function coerceDocument(raw: unknown): ScenarioDocument | null {
  if (!isRecord(raw)) return null;
  const items = (key: string): Record<string, unknown>[] => {
    const list = raw[key];
    return Array.isArray(list) ? list.map((x) => (typeof x === "string" ? { name: x } : x)).filter(isRecord) : [];
  };
  const named = (x: Record<string, unknown>, k: number, what: string) => {
    const name = typeof x.name === "string" ? x.name : `${what}_${k + 1}`;
    return { ...x, name, label: typeof x.label === "string" ? x.label : fromName(name) };
  };
  const doc = {
    ...raw,
    format: 1,
    title: typeof raw.title === "string" ? raw.title : "Untitled calculator",
    description: typeof raw.description === "string" ? raw.description : "",
    inputs: items("inputs").map((x, k) => {
      const type = typeof x.type === "string" ? x.type : "number";
      const options = Array.isArray(x.options) ? x.options.map(String) : undefined;
      const start = type === "switch" ? false : type === "choice" ? (options?.[0] ?? "") : type === "date" ? "2026-12-31" : 0;
      return { ...named(x, k, "input"), type, default: x.default ?? start, ...(options ? { options } : {}) };
    }),
    formulas: items("formulas").map((x, k) => ({
      ...named(x, k, "step"),
      formula: typeof x.formula === "string" ? x.formula : "",
      format: typeof x.format === "string" ? x.format : "number",
    })),
    outputs: items("outputs").map((x, k) => {
      const out = named(x, k, "result");
      return { ...out, format: typeof x.format === "string" ? x.format : "number" };
    }),
  } as unknown as ScenarioDocument;
  const tables = items("tables").map((x, k) => {
    const keys = Array.isArray(x.keys) ? x.keys.filter((v) => typeof v === "string" || typeof v === "number") : [];
    const values = Array.isArray(x.values) ? x.values.map((v) => (typeof v === "number" ? v : 0)) : [];
    return { ...named(x, k, "table"), type: typeof x.type === "string" ? x.type : "number", keys, values: keys.map((_, i) => values[i] ?? 0) };
  }) as unknown as ScenarioTableDoc[];
  if (tables.length) doc.tables = tables;
  else delete doc.tables;
  // A result looks like its step unless it says otherwise, as the server reads it.
  doc.outputs = doc.outputs.map((o) => {
    const step = doc.formulas.find((f) => f.name === o.name);
    const given = items("outputs").find((x) => x.name === o.name) ?? {};
    return step ? { ...o, label: typeof given.label === "string" ? o.label : step.label, format: typeof given.format === "string" ? o.format : step.format } : o;
  });
  const periods = raw.periods;
  const count = isRecord(periods) && typeof periods.count === "number" ? Math.max(1, Math.min(60, Math.round(periods.count))) : 0;
  if (count && isRecord(periods)) {
    const labels = Array.isArray(periods.labels) ? periods.labels : [];
    doc.periods = { count, labels: Array.from({ length: count }, (_, k) => (typeof labels[k] === "string" && labels[k] ? (labels[k] as string) : `Period ${k + 1}`)) };
  } else delete doc.periods;
  doc.charts = items("charts").map((x) => ({
    title: typeof x.title === "string" ? x.title : "",
    type: x.type === "bar" ? "bar" : "line",
    over: typeof x.over === "string" ? x.over : "periods",
    show: Array.isArray(x.show) ? x.show.map(String) : [],
  }));
  if (!doc.charts.length) delete doc.charts;
  if (!Array.isArray(raw.cases)) delete doc.cases;
  else doc.cases = raw.cases.filter(isRecord).map((c) => ({ ...c, name: typeof c.name === "string" ? c.name : "Case", values: isRecord(c.values) ? c.values : {} })) as ScenarioDocument["cases"];
  const s = raw.sensitivity;
  const side = (x: unknown) => (isRecord(x) && typeof x.input === "string" ? { ...x, input: x.input } : null);
  if (isRecord(s) && typeof s.output === "string" && side(s.rows) && side(s.columns)) {
    doc.sensitivity = { output: s.output, rows: side(s.rows), columns: side(s.columns) } as ScenarioDocument["sensitivity"];
  } else delete doc.sensitivity;
  return doc;
}

export function starterDocument(): ScenarioDocument {
  return {
    format: 1,
    title: "Fund net return",
    description: "",
    inputs: [
      { name: "gross_return", label: "Gross return", type: "percent", default: 14, min: -20, max: 40, step: 0.5, group: "Assumptions" },
      { name: "management_fee", label: "Management fee", type: "percent", default: 1.5, min: 0, max: 5, step: 0.25, group: "Fees" },
      { name: "carry_rate", label: "Carry rate", type: "percent", default: 20, min: 0, max: 30, step: 1, group: "Fees" },
      { name: "preferred_hurdle", label: "Preferred hurdle", type: "percent", default: 8, min: 0, max: 15, step: 0.5, group: "Fees" },
    ],
    formulas: [
      { name: "return_after_fee", label: "Return after fee", formula: "gross_return - management_fee", format: "percent", decimals: 2 },
      { name: "carry_drag", label: "Carry drag", formula: "max(return_after_fee - preferred_hurdle, 0) * carry_rate", format: "percent", decimals: 2 },
      { name: "net_lp_return", label: "Net LP return", formula: "return_after_fee - carry_drag", format: "percent", decimals: 2 },
    ],
    outputs: [
      { name: "net_lp_return", label: "Net LP return", format: "percent", decimals: 2, good: { op: ">=", value: 10 }, bad: { op: "<", value: 6 }, headline: true },
      { name: "carry_drag", label: "Carry drag", format: "percent", decimals: 2 },
    ],
  };
}

/** The names that still follow their labels, so a new label can rename them. */
export const followingNames = (doc: ScenarioDocument): Set<string> =>
  new Set(
    (["input", "table", "step"] as const).flatMap((kind) => listOf(doc, kind).filter((x) => x.name === toIdentifier(x.label, "")).map((x) => x.name)),
  );
