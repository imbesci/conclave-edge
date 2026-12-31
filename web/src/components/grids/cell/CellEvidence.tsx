import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import type { GridEvidenceItem } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { AlertTriangle } from "lucide-react";

type CellEvidenceProps = { spaceId: string; evidenceList: GridEvidenceItem[] };
export function CellEvidence({ spaceId, evidenceList }: CellEvidenceProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-[10.5px] font-[620] text-[var(--muted-text)] uppercase tracking-[0.03em]">
        What the document says
      </div>
      <div className="flex flex-col gap-[7px]">
        {evidenceList.map((ev, idx) => {
          const loc = ev.missing
            ? "Quote not found in document text"
            : ev.cell
              ? `${ev.sheet ? `${ev.sheet}!` : ""}${ev.cell}`
              : ev.page
                ? `Page ${ev.page}`
                : ev.sheet || "Document";
          return (
            <div
              key={idx}
              className={cn(
                "px-[11px] py-[9px] rounded-[10px] border border-l-[2.5px] flex flex-col gap-1.5",
                ev.missing
                  ? "border-[var(--alert-line)] border-l-[var(--destructive)] bg-[color-mix(in_srgb,var(--alert-bg)_45%,var(--card))]"
                  : "border-[var(--line)] border-l-[var(--brand-accent)] bg-[var(--card)]",
              )}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span
                  className={cn(
                    "inline-flex items-center gap-[5px] text-[11.5px] font-semibold",
                    ev.missing ? "text-[var(--alert-ink)]" : "text-[var(--muted-text)]",
                  )}
                >
                  {ev.missing && <AlertTriangle size={11} />}
                  {loc}
                </span>
                <EvidenceLink
                  evidence={ev}
                  context={{ spaceId }}
                  label={ev.missing ? "Open file" : "Open source"}
                />
              </div>
              {ev.quote && (
                <p className="m-0 text-[12.5px] leading-[1.52] text-[var(--text)] [overflow-wrap:anywhere]">
                  “{ev.quote}”
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
