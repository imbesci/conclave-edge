import type { Space } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import type { DirTab } from "./scenarios-types";

type LibraryFiltersProps = {
  memberSpaces: Space[];
  defaultSpaceId: string;
  setDefaultSpaceId: Dispatch<SetStateAction<string>>;
  tab: DirTab;
  setTab: Dispatch<SetStateAction<DirTab>>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  spaceFilter: string;
  setSpaceFilter: Dispatch<SetStateAction<string>>;
  tabs: { id: DirTab; label: string; count: number; show: boolean }[];
};
export function LibraryFilters({
  memberSpaces,
  defaultSpaceId,
  setDefaultSpaceId,
  tab,
  setTab,
  query,
  setQuery,
  spaceFilter,
  setSpaceFilter,
  tabs,
}: LibraryFiltersProps) {
  return (
    <div className="page-filters flex items-center justify-between gap-2.5 flex-wrap mb-4">
      <div className="seg" role="tablist" aria-label="Calculator library sections">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={cn(tab === t.id && "on")}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.count > 0 && <span className="seg-count">{t.count}</span>}
            </button>
          ))}
      </div>

      <div className="flex items-center gap-2 flex-wrap min-w-0 max-sm:w-full max-sm:[&>.page-search]:flex-[1_1_180px] max-sm:[&>select]:flex-[1_1_140px] max-sm:[&>select]:!max-w-full">
        <div className="page-search">
          <Search size={14} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search calculators"
            aria-label="Search calculators"
          />
        </div>
        {memberSpaces.length > 0 && (
          <select
            aria-label="Default room for opening calculators"
            className="sc-select !w-auto !max-w-[210px] !h-8 !text-[12.5px]"
            value={tab === "rooms" ? spaceFilter : defaultSpaceId}
            onChange={(e) =>
              tab === "rooms" ? setSpaceFilter(e.target.value) : setDefaultSpaceId(e.target.value)
            }
          >
            {tab === "rooms" && <option value="all">All rooms</option>}
            {memberSpaces.map((sp) => (
              <option key={sp.space_id} value={sp.space_id}>
                {sp.name}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
