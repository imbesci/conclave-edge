import type { EvidenceRef } from "@/lib/api";
import { useContext } from "react";
import { fileOf } from "./evidence-viewer-helpers";
import { type EvidenceContext, OpenEvidence } from "./evidence-viewer-types";
import { cn } from "@/lib/utils";
import { Quote } from "lucide-react";

export const useOpenEvidence = () => useContext(OpenEvidence);

export function evidenceLabel(e: EvidenceRef): string {
  if (e.cell) return e.sheet ? `${e.sheet}!${e.cell}` : e.cell;
  if (e.sheet) return e.sheet;
  if (e.page) return `Page ${e.page}`;
  return fileOf(e) ? "Open file" : e.object_ref;
}
export function EvidenceLink({
  evidence,
  context,
  label,
  className,
}: {
  evidence: EvidenceRef;
  context: EvidenceContext;
  label?: string;
  className?: string;
}) {
  const open = useOpenEvidence();
  const text = label ?? evidenceLabel(evidence);
  return (
    <button
      type="button"
      className={cn("evidence-link", className)}
      title={evidence.quote ? `“${evidence.quote}”` : text}
      onClick={(e) => {
        e.stopPropagation();
        open(evidence, context);
      }}
    >
      <Quote size={11} aria-hidden />
      {text}
    </button>
  );
}
