import type { ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";

export function mergeExcalidrawElements(
  base: readonly ExcalidrawElementLike[],
  incoming: readonly ExcalidrawElementLike[],
): ExcalidrawElementLike[] {
  const out = base.map((e) => ({ ...e }));
  const idxById = new Map(out.map((e, i) => [e.id, i]));
  for (const el of incoming) {
    if (!el || typeof el.id !== "string") continue;
    const pos = idxById.get(el.id);
    if (pos === undefined) {
      idxById.set(el.id, out.length);
      out.push({ ...el });
    } else {
      const cur = out[pos]!;
      const curV = Number(cur.version ?? 1),
        incV = Number(el.version ?? 1);
      if (incV > curV || (incV === curV && Number(el.versionNonce ?? 0) < Number(cur.versionNonce ?? 0))) {
        out[pos] = { ...el };
      }
    }
  }
  return out;
}
