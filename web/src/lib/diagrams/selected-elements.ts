import type { ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";

export type SelectedDiagramElement = { id: string; type: string; label?: string };
export function summarizeSelectedElements(
  elements: readonly ExcalidrawElementLike[],
  selectedIds: Record<string, boolean> | undefined | null,
): SelectedDiagramElement[] {
  if (!selectedIds) return [];
  const selectedSet = new Set(
    Object.entries(selectedIds)
      .filter(([, on]) => Boolean(on))
      .map(([id]) => id),
  );
  if (selectedSet.size === 0) return [];
  const byId = new Map(elements.filter((el) => !el.isDeleted).map((el) => [el.id, el]));
  const out: SelectedDiagramElement[] = [];
  for (const el of elements) {
    if (el.isDeleted || !selectedSet.has(el.id)) continue;
    const containerId = typeof el.containerId === "string" ? el.containerId : null;
    if (el.type === "text" && containerId && selectedSet.has(containerId)) continue;
    let rawLabel = el.type === "text" && typeof el.text === "string" ? el.text : "";
    if (!rawLabel && Array.isArray(el.boundElements)) {
      for (const b of el.boundElements) {
        if (b && typeof b === "object" && (b as { type?: unknown }).type === "text") {
          const textId = (b as { id?: unknown }).id;
          const textEl = typeof textId === "string" ? byId.get(textId) : undefined;
          if (textEl && typeof textEl.text === "string" && textEl.text.trim()) {
            rawLabel = textEl.text;
            break;
          }
        }
      }
    }
    const clean = rawLabel.replace(/\s+/g, " ").trim().slice(0, 96);
    out.push({ id: el.id, type: String(el.type || "element"), ...(clean ? { label: clean } : {}) });
  }
  return out;
}
