import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import type { EvidenceRef } from "@/lib/api";
import { cn } from "@/lib/utils";

export function AssumptionTag({
  source,
  setByName,
  spaceId,
}: {
  source?: EvidenceRef | null;
  setByName?: string | null;
  spaceId: string;
}) {
  if (source) return <EvidenceLink evidence={source} context={{ spaceId }} />;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-[7px] py-px rounded-full border bg-[var(--card)] text-[11px]",
        setByName
          ? "border-[var(--accent-line)] text-[var(--accent-ink)]"
          : "border-[var(--line)] text-[var(--muted-text)]",
      )}
    >
      {setByName ? `Set by ${setByName}` : "Assumption"}
    </span>
  );
}
