import type { Space } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Search } from "lucide-react";
import { useMonitorList } from "./hooks/useMonitorList";

type MonitorFiltersProps = {
  memberSpaces: Space[];
  monitorList: ReturnType<typeof useMonitorList>;
};
export function MonitorFilters({ memberSpaces, monitorList }: MonitorFiltersProps) {
  const { counts, tab, setTab, spaceFilter, setSpaceFilter, search, setSearch } = monitorList;

  return (
    <div className="page-filters">
      <div className="mon-tabs" role="tablist" aria-label="Filter monitors by state">
        {(
          [
            ["all", "All", counts.all],
            ["attention", "Needs action", counts.attention],
            ["watching", "Watching", counts.watching],
            ["paused", "Paused", counts.paused],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={cn("mon-tab", tab === key && "is-active")}
            onClick={() => setTab(key)}
          >
            <span>{label}</span>
            {count > 0 && <span className="mon-tab-count">{count}</span>}
          </button>
        ))}
      </div>

      <div className="at-end">
        <div className="page-search">
          <Search size={14} />
          <input
            aria-label="Search monitors"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search monitors"
          />
        </div>
        <select
          aria-label="Filter by space"
          className="version-select"
          value={spaceFilter}
          onChange={(e) => setSpaceFilter(e.target.value)}
        >
          <option value="">All spaces</option>
          {memberSpaces.map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
