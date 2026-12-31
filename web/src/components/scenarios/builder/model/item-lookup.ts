import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import type { ItemKind, ItemRef } from "./model-types";

export const itemKey = (ref: ItemRef): string => `${ref.kind}:${ref.index}`;
export const sameItem = (a: ItemRef | null, b: ItemRef | null): boolean =>
  Boolean(a && b && a.kind === b.kind && a.index === b.index);
export const allNames = (doc: ScenarioDocument): string[] => [
  ...doc.inputs.map((i) => i.name),
  ...(doc.tables ?? []).map((t) => t.name),
  ...doc.formulas.map((f) => f.name),
];
export function listOf(doc: ScenarioDocument, kind: ItemKind): { name: string; label: string }[] {
  return kind === "input" ? doc.inputs : kind === "table" ? (doc.tables ?? []) : doc.formulas;
}
export const itemAt = (doc: ScenarioDocument, ref: ItemRef): { name: string; label: string } | undefined =>
  listOf(doc, ref.kind)[ref.index];

export function findItem(doc: ScenarioDocument, name: string): ItemRef | null {
  for (const kind of ["input", "table", "step"] as const) {
    const index = listOf(doc, kind).findIndex((x) => x.name === name);
    if (index >= 0) return { kind, index };
  }
  return null;
}
export function moveAt<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length || from === to) return items;
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
