import { Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type SkillFiltersProps = {
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  scopeFilter: "personal" | "division" | "all" | "global";
  setScopeFilter: Dispatch<SetStateAction<"personal" | "division" | "all" | "global">>;
  kindFilter: "skill" | "template" | "all";
  setKindFilter: Dispatch<SetStateAction<"skill" | "template" | "all">>;
};
export function SkillFilters({
  search,
  setSearch,
  scopeFilter,
  setScopeFilter,
  kindFilter,
  setKindFilter,
}: SkillFiltersProps) {
  return (
    <div className="page-filters">
      <div className="page-search">
        <Search size={14} />
        <input
          aria-label="Search skills"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search skills"
        />
      </div>
      <div className="at-end">
        <select
          aria-label="Filter by scope"
          value={scopeFilter}
          onChange={(e) => setScopeFilter(e.target.value as any)}
          className="version-select"
        >
          <option value="all">Everyone&apos;s</option>
          <option value="global">Company</option>
          <option value="division">Division</option>
          <option value="personal">Mine</option>
        </select>
        <select
          aria-label="Filter by kind"
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as any)}
          className="version-select"
        >
          <option value="all">All kinds</option>
          <option value="skill">Skills</option>
          <option value="template">Templates</option>
        </select>
      </div>
    </div>
  );
}
