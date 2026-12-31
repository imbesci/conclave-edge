import type { GridEvidenceItem } from "@/lib/grids/grid-types";

export type ReviewPlace = { rowId: string; columnId: string };
export type Passage = { key: string; evidence: GridEvidenceItem | null; others: GridEvidenceItem[] };
