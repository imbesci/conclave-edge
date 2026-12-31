import type { Person, Space } from "@/lib/api";
import { SEARCH_KIND_OPTIONS } from "@/lib/search/search-api";
import { type SearchPersonSuggestion } from "@/lib/search/search-types";
import { cn } from "@/lib/utils";
import { RotateCcw } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useSearchController } from "./useSearchController";
import type { SearchFilters } from "./search-types";

export const FIELD_CLS =
  "inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[var(--muted-text)] max-sm:flex max-sm:flex-col max-sm:items-stretch max-sm:gap-[3px] max-sm:min-w-0";
export const CTRL_CLS =
  "h-8 max-w-[195px] rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-[9px] text-[13px] text-[var(--text)] focus:border-[var(--brand-accent)] focus:shadow-[0_0_0_2px_var(--accent-bg)] focus:outline-none max-sm:w-full max-sm:max-w-full max-sm:min-w-0";
type SearchFilterBarProps = {
  me: Person;
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  selectedKind: string;
  spaceId: string;
  personId: string;
  afterDate: string;
  beforeDate: string;
  sort: "best" | "newest";
  peopleOptions: SearchPersonSuggestion[];
  memberSpaces: Space[];
  searchController: ReturnType<typeof useSearchController>;
};
type SearchFilterControlsProps = {
  me: Person;
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  spaceId: string;
  personId: string;
  afterDate: string;
  beforeDate: string;
  sort: "best" | "newest";
  peopleOptions: SearchPersonSuggestion[];
  memberSpaces: Space[];
  clearAllFilters: () => void;
  hasActiveFilters: boolean;
};

type PersonFilterProps = {
  me: Person;
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  personId: string;
  peopleOptions: SearchPersonSuggestion[];
};

function PersonFilter({ me, setFilter, personId, peopleOptions }: PersonFilterProps) {
  return (
    <label className={FIELD_CLS}>
      <select
        aria-label="Filter by author"
        className={CTRL_CLS}
        value={personId}
        onChange={(e) => setFilter("personId", e.target.value)}
      >
        <option value="">Anyone</option>
        <option value="agent">Agents</option>
        <option value={me.principal_id}>You ({me.display_name})</option>
        {peopleOptions
          .filter((p) => p.principal_id !== me.principal_id)
          .map((p) => (
            <option key={p.principal_id} value={p.principal_id}>
              {p.display_name}
            </option>
          ))}
        {personId &&
          personId !== "agent" &&
          personId !== me.principal_id &&
          !peopleOptions.some((p) => p.principal_id === personId) && (
            <option value={personId}>{personId}</option>
          )}
      </select>
    </label>
  );
}

function SearchFilterControls({
  me,
  setFilter,
  spaceId,
  personId,
  afterDate,
  beforeDate,
  sort,
  peopleOptions,
  memberSpaces,
  clearAllFilters,
  hasActiveFilters,
}: SearchFilterControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 max-sm:grid max-sm:grid-cols-2 max-sm:gap-2">
      <label className={FIELD_CLS}>
        <select
          aria-label="Filter by space"
          className={CTRL_CLS}
          value={spaceId}
          onChange={(e) => setFilter("spaceId", e.target.value)}
        >
          <option value="">All spaces</option>
          {memberSpaces.map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
              {s.archived_at ? (s.closed ? " (Closed)" : " (Archived)") : ""}
            </option>
          ))}
        </select>
      </label>

      <PersonFilter me={me} setFilter={setFilter} personId={personId} peopleOptions={peopleOptions} />

      <label className={FIELD_CLS}>
        <span>After</span>
        <input
          type="date"
          aria-label="After date"
          className={CTRL_CLS}
          value={afterDate}
          onChange={(e) => setFilter("after", e.target.value)}
        />
      </label>

      <label className={FIELD_CLS}>
        <span>Before</span>
        <input
          type="date"
          aria-label="Before date"
          className={CTRL_CLS}
          value={beforeDate}
          onChange={(e) => setFilter("before", e.target.value)}
        />
      </label>

      <label className={FIELD_CLS}>
        <select
          aria-label="Sort results"
          className={CTRL_CLS}
          value={sort}
          onChange={(e) => setFilter("sort", e.target.value as "best" | "newest")}
        >
          <option value="best">Best match</option>
          <option value="newest">Newest first</option>
        </select>
      </label>

      {hasActiveFilters && (
        <Button size="sm" variant="ghost" onClick={clearAllFilters}>
          <RotateCcw size={12} />
          Clear filters
        </Button>
      )}
    </div>
  );
}

export function SearchFilterBar({
  me,
  setFilter,
  selectedKind,
  spaceId,
  personId,
  afterDate,
  beforeDate,
  sort,
  peopleOptions,
  memberSpaces,
  searchController,
}: SearchFilterBarProps) {
  const { appliedFilters, clearAllFilters, hasActiveFilters } = searchController;

  return (
    <div className="flex flex-col gap-2.5">
      <div
        className="-ml-0.5 flex flex-wrap items-center gap-0.5 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[-webkit-overflow-scrolling:touch] max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden max-sm:pb-0.5"
        role="tablist"
        aria-label="Filter by content type"
      >
        {[{ kind: "", label: "All" }, ...SEARCH_KIND_OPTIONS].map((opt) => {
          const on = selectedKind === opt.kind;
          return (
            <button
              key={opt.kind || "all"}
              type="button"
              role="tab"
              aria-selected={on}
              className={cn(
                "h-7 max-sm:h-8 shrink-0 whitespace-nowrap cursor-pointer rounded-[7px] border-0 px-2.5 text-[13px] font-medium transition-colors duration-150",
                on
                  ? "bg-[var(--seg)] text-[var(--text)]"
                  : "bg-transparent text-[var(--muted-text)] hover:text-[var(--text)]",
              )}
              onClick={() => setFilter("kind", opt.kind && on ? "" : opt.kind)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <SearchFilterControls
        me={me}
        setFilter={setFilter}
        spaceId={spaceId}
        personId={personId}
        afterDate={afterDate}
        beforeDate={beforeDate}
        sort={sort}
        peopleOptions={peopleOptions}
        memberSpaces={memberSpaces}
        clearAllFilters={clearAllFilters}
        hasActiveFilters={hasActiveFilters}
      />

      {appliedFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="lbl text-[11.5px]">Active query filters:</span>
          {appliedFilters.map((f, idx) => (
            <Badge key={`${f.op}-${f.value}-${idx}`} variant="accent">
              {f.op}: {f.label}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
