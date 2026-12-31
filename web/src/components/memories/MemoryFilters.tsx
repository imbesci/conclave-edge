import { Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Button } from "../ui/Button";
import { useVisibleMemories } from "./hooks/useVisibleMemories";
import type { MemoriesTab } from "./memories-types";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

type MemoryFiltersProps = {
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  tab: MemoriesTab;
  visibleMemoriesState: ReturnType<typeof useVisibleMemories>;
};
export function MemoryFilters({ query, setQuery, tab, visibleMemoriesState }: MemoryFiltersProps) {
  const { personalMemories, personalOnlyCount, sessionOnlyCount, scopeFilter, setScopeFilter } =
    visibleMemoriesState;

  return (
    <div className="page-filters">
      <div className="page-search flex-[0_1_360px] max-w-[420px]">
        <Search size={14} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search memories by keyword, subject, or phrase…"
        />
      </div>
      {query && (
        <Button size="sm" variant="ghost" onClick={() => setQuery("")}>
          Clear
        </Button>
      )}
      {tab === "personal" && personalMemories.length > 0 && (
        <SegmentedControl
          label="Filter personal or chat scope"
          value={scopeFilter}
          onChange={setScopeFilter}
          size="sm"
          items={[
            { id: "all", label: "All", count: personalMemories.length },
            { id: "personal", label: "Personal", count: personalOnlyCount },
            { id: "session", label: "This chat", count: sessionOnlyCount },
          ]}
        />
      )}
    </div>
  );
}
