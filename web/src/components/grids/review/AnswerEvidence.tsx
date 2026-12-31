import type { GridEvidenceItem } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { AlertTriangle } from "lucide-react";
import type { Passage } from "./grid-review-types";

export const placeOf = (e: GridEvidenceItem): string =>
  e.cell ? `${e.sheet ? `${e.sheet}!` : ""}${e.cell}` : e.page ? `Page ${e.page}` : e.sheet || "Document";
type AnswerEvidenceProps = {
  placeKey: string;
  isPdf: boolean;
  passage: Passage | null;
  passageFound: boolean;
  onPassage: (p: Passage) => void;
  evidence: GridEvidenceItem[];
};
export function AnswerEvidence({
  placeKey,
  isPdf,
  passage,
  passageFound,
  onPassage,
  evidence,
}: AnswerEvidenceProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-[10.5px] font-[620] text-[var(--muted-text)] uppercase tracking-[0.03em]">
        What the document says
      </div>
      {evidence.map((ev, i) => {
        const on = passage?.evidence === ev;
        const notFound = Boolean(ev.missing || (on && isPdf && !passageFound));
        return (
          <button
            key={i}
            type="button"
            aria-pressed={on}
            onClick={() => onPassage({ key: placeKey, evidence: ev, others: evidence })}
            className={cn(
              "flex flex-col gap-1 px-[11px] py-[9px] border border-l-[2.5px] rounded-[10px] text-[var(--text)] text-left cursor-pointer transition-colors",
              notFound
                ? "border-[var(--alert-line)] border-l-[var(--destructive)] bg-[color-mix(in_srgb,var(--alert-bg)_45%,var(--card))]"
                : on
                  ? "border-[var(--line)] border-l-[var(--brand-accent)] bg-[color-mix(in_srgb,var(--accent-bg)_35%,var(--card))]"
                  : "border-[var(--line)] border-l-[var(--line-strong)] bg-[var(--card)] hover:border-[var(--line-strong)]",
            )}
          >
            <span
              className={cn(
                "inline-flex items-center gap-[5px] text-[11.5px] font-semibold",
                notFound
                  ? "text-[var(--alert-ink)]"
                  : on
                    ? "text-[var(--accent-ink)]"
                    : "text-[var(--muted-text)]",
              )}
            >
              {notFound && <AlertTriangle size={11} />}
              {placeOf(ev)}
            </span>
            {ev.quote && (
              <span
                className={cn(
                  "text-[12.5px] leading-normal [overflow-wrap:anywhere]",
                  on ? "line-clamp-[8]" : "line-clamp-3",
                )}
              >
                “{ev.quote}”
              </span>
            )}
            {notFound && (
              <span className="text-[var(--alert-ink)] text-xs font-medium">
                These words weren&apos;t found in the document
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
