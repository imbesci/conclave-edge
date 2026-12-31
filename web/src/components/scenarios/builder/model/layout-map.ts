import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import { namesUsed } from "../formula-text";
import { resultOf } from "./results";
import type { ItemRef } from "./model-types";

export type MapNode = {
  ref: ItemRef;
  name: string;
  label: string;
  column: number;
  row: number;
  isResult: boolean;
  headline: boolean;
};
export type MapEdge = { from: string; to: string };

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
    if (!needs.has(name) || visiting.has(name)) return 0;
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
      ref,
      name: item.name,
      label: item.label,
      column: column.get(item.name) ?? 0,
      row: row.get(item.name) ?? 0,
      isResult: Boolean(out),
      headline: Boolean(out?.headline),
    };
  };
  const nodes = [
    ...doc.inputs.map((x, index) => place({ kind: "input", index }, x)),
    ...(doc.tables ?? []).map((x, index) => place({ kind: "table", index }, x)),
    ...doc.formulas.map((x, index) => place({ kind: "step", index }, x)),
  ];
  const edges = doc.formulas.flatMap((f) =>
    (needs.get(f.name) ?? []).filter((n) => column.has(n)).map((from) => ({ from, to: f.name })),
  );
  return { nodes, edges };
}
