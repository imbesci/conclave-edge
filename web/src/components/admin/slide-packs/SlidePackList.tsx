import type { SlidePack, SlidePackDetail, SlidePackIcon } from "@/lib/files/slide-packs";
import { cn } from "@/lib/utils";
import { Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { SlidePackCardHeader } from "./SlidePackCardHeader";
import { useSlidePackActions } from "./useSlidePackActions";

type SlidePackListProps = {
  filtered: SlidePack[];
  expandedId: string | null;
  details: Record<string, SlidePackDetail>;
  iconQuery: string;
  setIconQuery: Dispatch<SetStateAction<string>>;
  slidePackActions: ReturnType<typeof useSlidePackActions>;
};
type SlidePackCardProps = {
  iconQuery: string;
  setIconQuery: Dispatch<SetStateAction<string>>;
  slidePackActions: ReturnType<typeof useSlidePackActions>;
  pack: SlidePack;
  expanded: boolean;
  detail: SlidePackDetail;
  swatches: [string, string][];
  allIcons: SlidePackIcon[];
  filteredIcons: SlidePackIcon[];
};

function SlidePackCard({
  iconQuery,
  setIconQuery,
  slidePackActions,
  pack,
  expanded,
  detail,
  swatches,
  allIcons,
  filteredIcons,
}: SlidePackCardProps) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[var(--line)] bg-[var(--card)] p-3.5",
        !pack.enabled && "opacity-70",
      )}
    >
      <SlidePackCardHeader
        slidePackActions={slidePackActions}
        pack={pack}
        expanded={expanded}
        swatches={swatches}
      />

      {expanded && (
        <div className="mt-3 flex flex-col gap-3 border-t border-[var(--line)] pt-3">
          {!detail ? (
            <div className="text-[12px] text-[var(--muted-text)]">
              Loading indexed layouts and corporate icons…
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2 text-[12px]">
                {(detail.catalog.layouts ?? []).slice(0, 16).map((lay) => (
                  <span
                    key={lay.index}
                    className="rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--text)]"
                  >
                    {lay.name} <span className="text-[var(--muted-text)]">({lay.role})</span>
                  </span>
                ))}
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text)]">
                    Indexed Accessible Corporate Icons ({allIcons.length})
                  </span>
                  {allIcons.length > 0 && (
                    <div className="relative w-[240px]">
                      <Search
                        size={12}
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-text)]"
                      />
                      <input
                        className="h-[28px] w-full rounded-md border border-[var(--line-strong)] bg-[var(--card)] pl-7 pr-2 text-[12px] text-[var(--text)]"
                        placeholder="Search icons by label or alt text…"
                        value={iconQuery}
                        onChange={(e) => setIconQuery(e.target.value)}
                      />
                    </div>
                  )}
                </div>
                {allIcons.length === 0 ? (
                  <div className="text-[12px] text-[var(--muted-text)]">
                    No labeled icon shapes were detected in this pack (agents will use Conclave&apos;s
                    built-in vector icon library).
                  </div>
                ) : (
                  <div className="flex max-h-[180px] flex-wrap gap-1.5 overflow-y-auto">
                    {filteredIcons.slice(0, 80).map((ic) => (
                      <span
                        key={ic.id}
                        title={ic.alt_text || ic.label}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--card)] px-2 py-0.5 text-[11px] text-[var(--text)]"
                      >
                        <span>{ic.label}</span>
                        <code className="text-[10px] text-[var(--muted-text)]">{ic.id}</code>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function SlidePackList({
  filtered,
  expandedId,
  details,
  iconQuery,
  setIconQuery,
  slidePackActions,
}: SlidePackListProps) {
  return (
    <div className="flex flex-col gap-3">
      {filtered.map((pack) => {
        const expanded = expandedId === pack.pack_id;
        const detail = details[pack.pack_id];
        const swatches = Object.entries(pack.theme_summary?.colors ?? {}).slice(0, 6);
        const allIcons = detail?.catalog?.icons ?? [];
        const filteredIcons = iconQuery.trim()
          ? allIcons.filter((ic) => {
              const q = iconQuery.trim().toLowerCase();
              return (
                ic.label.toLowerCase().includes(q) ||
                ic.id.toLowerCase().includes(q) ||
                (ic.alt_text ?? "").toLowerCase().includes(q) ||
                (ic.category ?? "").toLowerCase().includes(q)
              );
            })
          : allIcons;

        return (
          <SlidePackCard
            key={pack.pack_id}
            iconQuery={iconQuery}
            setIconQuery={setIconQuery}
            slidePackActions={slidePackActions}
            pack={pack}
            expanded={expanded}
            detail={detail}
            swatches={swatches}
            allIcons={allIcons}
            filteredIcons={filteredIcons}
          />
        );
      })}
    </div>
  );
}
