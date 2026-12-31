import type { Space } from "@/lib/api";
import { pickRows } from "@/lib/format/pick-rows";
import { cn } from "@/lib/utils";
import { ChevronRight, Plus } from "lucide-react";
import { type Dispatch, type ReactNode, type SetStateAction, useState } from "react";

export const FILTER_FROM = 12;
type NavSectionBodyProps = {
  title: string;
  spaces: Space[];
  shown: number;
  row: (s: Space) => ReactNode;
  all: boolean;
  onToggleAll: () => void;
  add: { label: string; onClick: () => void };
  empty: string;
  footer: ReactNode;
  isOpen: boolean;
  filter: string;
  setFilter: Dispatch<SetStateAction<string>>;
  wanted: string;
  rows: Space[];
  hidden: number;
  toggle: () => void;
};

function NavSectionBody({
  title,
  spaces,
  shown,
  row,
  all,
  onToggleAll,
  add,
  empty,
  footer,
  isOpen,
  filter,
  setFilter,
  wanted,
  rows,
  hidden,
  toggle,
}: NavSectionBodyProps) {
  return (
    <section className="nav-sec" aria-label={title}>
      <div className="nav-sec-head">
        <button type="button" className="nav-sec-title" aria-expanded={isOpen} onClick={toggle}>
          {title}
          <ChevronRight size={12} className={cn("nav-sec-chev", isOpen && "is-open")} />
        </button>
        <button
          type="button"
          className="icon-tiny"
          title={add.label}
          aria-label={add.label}
          onClick={add.onClick}
        >
          <Plus size={14} />
        </button>
      </div>
      {isOpen && (
        <div className="nav-group">
          {all && spaces.length > FILTER_FROM && (
            <input
              className="nav-filter"
              value={filter}
              autoFocus
              placeholder={`Filter ${title.toLowerCase()}…`}
              aria-label={`Filter ${title.toLowerCase()}`}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.stopPropagation();
                if (filter) setFilter("");
                else onToggleAll();
              }}
            />
          )}
          {rows.map(row)}
          {rows.length === 0 && <div className="nav-empty">{wanted ? "No match" : empty}</div>}
          {!wanted && (hidden > 0 || (all && spaces.length > shown)) && (
            <button
              type="button"
              className="nav-more"
              aria-expanded={all}
              onClick={() => {
                onToggleAll();
                setFilter("");
              }}
            >
              {all ? "Show fewer" : `Show ${hidden} more`}
            </button>
          )}
          {footer}
        </div>
      )}
    </section>
  );
}

export function Section({
  id,
  title,
  spaces,
  shown,
  mustShow,
  row,
  forceOpen,
  all,
  onToggleAll,
  add,
  empty,
  footer,
}: {
  id: string;
  title: string;
  spaces: Space[];
  shown: number;
  mustShow: (s: Space) => boolean;
  row: (s: Space) => ReactNode;
  forceOpen?: boolean;
  all: boolean;
  onToggleAll: () => void;
  add: { label: string; onClick: () => void };
  empty: string;
  footer?: ReactNode;
}) {
  const key = `conclave.nav.${id}`;
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(key) !== "closed";
    } catch {
      return true;
    }
  });
  const isOpen = open || Boolean(forceOpen);
  const [filter, setFilter] = useState("");
  const wanted = filter.trim().toLowerCase();
  const rows = wanted
    ? spaces.filter((s) => s.name.toLowerCase().includes(wanted))
    : all
      ? spaces
      : pickRows(spaces, shown, mustShow);
  const hidden = spaces.length - rows.length;
  const toggle = () => {
    const next = !isOpen;
    setOpen(next);
    try {
      localStorage.setItem(key, next ? "open" : "closed");
    } catch {}
  };
  return (
    <NavSectionBody
      title={title}
      spaces={spaces}
      shown={shown}
      row={row}
      all={all}
      onToggleAll={onToggleAll}
      add={add}
      empty={empty}
      footer={footer}
      isOpen={isOpen}
      filter={filter}
      setFilter={setFilter}
      wanted={wanted}
      rows={rows}
      hidden={hidden}
      toggle={toggle}
    />
  );
}
