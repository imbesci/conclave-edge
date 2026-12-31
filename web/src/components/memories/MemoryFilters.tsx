import { Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Button } from "../ui/Button";
import { useVisibleMemories } from "./hooks/useVisibleMemories";
import type { MemoriesTab } from "./memories-types";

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
      <div className="page-search" style={{ flex: "0 1 360px", maxWidth: 420 }}>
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
        <div
          role="group"
          aria-label="Filter personal or session scope"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            padding: 2,
            borderRadius: 8,
            background: "var(--seg)",
            border: "1px solid var(--line)",
          }}
        >
          {(
            [
              { id: "all", label: `All (${personalMemories.length})` },
              { id: "personal", label: `Personal (${personalOnlyCount})` },
              { id: "session", label: `This chat (${sessionOnlyCount})` },
            ] as const
          ).map((opt) => {
            const active = scopeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setScopeFilter(opt.id)}
                style={{
                  height: 26,
                  padding: "0 10px",
                  border: 0,
                  borderRadius: 6,
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  background: active ? "var(--seg-on)" : "transparent",
                  color: active ? "var(--text)" : "var(--muted-text)",
                  boxShadow: active ? "var(--shadow-card)" : "none",
                  cursor: "pointer",
                  transition: "background-color 120ms ease, color 120ms ease",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
