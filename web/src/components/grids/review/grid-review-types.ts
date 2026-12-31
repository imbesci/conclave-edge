import type { GridEvidenceItem } from "@/lib/grids";

export type ReviewPlace = { rowId: string; columnId: string };
export type Passage = { key: string; evidence: GridEvidenceItem | null; others: GridEvidenceItem[] };
