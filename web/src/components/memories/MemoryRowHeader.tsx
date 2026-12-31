import type { GovernedMemory } from "@/lib/memories/memory-types";

type MemoryRowHeaderProps = { m: GovernedMemory; derived: boolean; clippedBody: string };

export function MemoryRowHeader({ m, derived, clippedBody }: MemoryRowHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        {derived ? (
          <div className="text-[14px] font-medium leading-[1.45] text-foreground [overflow-wrap:anywhere]">
            {clippedBody}
          </div>
        ) : (
          <>
            <div className="text-[14px] font-semibold leading-[1.38] text-foreground [overflow-wrap:anywhere]">
              {m.title}
            </div>
            <div className="mt-0.5 text-[12.5px] leading-[1.48] text-muted-foreground [overflow-wrap:anywhere]">
              {clippedBody}
            </div>
          </>
        )}
      </div>
      <span className="shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-muted-foreground">
        Used {m.hit_count}×
      </span>
    </div>
  );
}
