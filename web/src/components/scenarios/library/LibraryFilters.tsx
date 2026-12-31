import type { Space } from "@/lib/api";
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
    <div className="page-filters">
      <div className="page-search flex-[0_1_300px]">
        <Search size={14} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search calculators"
          aria-label="Search calculators"
        />
      </div>
      {memberSpaces.length > 0 && (
        <div className="at-end">
          <label htmlFor="sc-space-filter" className="lbl shrink-0">
            {tab === "rooms" ? "Space" : "Open in"}
          </label>
          <select
            id="sc-space-filter"
            aria-label="Default space for opening calculators"
            className="version-select"
            value={tab === "rooms" ? spaceFilter : defaultSpaceId}
            onChange={(e) =>
              tab === "rooms" ? setSpaceFilter(e.target.value) : setDefaultSpaceId(e.target.value)
            }
          >
            {tab === "rooms" && <option value="all">All spaces</option>}
            {memberSpaces.map((sp) => (
              <option key={sp.space_id} value={sp.space_id}>
                {sp.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
