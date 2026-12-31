import type { EvidenceRef } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { createContext } from "react";

export const CLOSE_EVIDENCE_EVENT = "conclave:close-evidence";
export type EvidenceContext = { spaceId: string; messageId?: string | null };

export type Opened = {
  evidence: EvidenceRef;
  context: EvidenceContext;
  anchor?: ReviewAnchor | null;
  seq: number;
  overDialog: boolean;
};
export const OpenEvidence = createContext<(evidence: EvidenceRef, context: EvidenceContext) => void>(
  () => {},
);
