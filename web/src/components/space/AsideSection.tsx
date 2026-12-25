import { ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import "./aside.css";

const KEY = "conclave.asideSections";

function readClosed(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/**
 * One group in the room's side panel. It folds to a single line, remembers that,
 * and stays a single line while there is nothing in it.
 */
export function AsideSection({
  id,
  title,
  count,
  note,
  actions,
  forceOpen = false,
  defaultClosed = false,
  testId,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  note?: ReactNode;
  actions?: ReactNode;
  forceOpen?: boolean;
  defaultClosed?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  // What is stored is "differs from the default", so a new default reaches people who never touched it.
  const [flipped, setFlipped] = useState(() => readClosed().includes(id));
  const empty = count === 0;
  const open = forceOpen || (!empty && flipped === defaultClosed);

  const toggle = () => {
    const next = !flipped;
    setFlipped(next);
    try {
      const rest = readClosed().filter((x) => x !== id);
      localStorage.setItem(KEY, JSON.stringify(next ? [...rest, id] : rest));
    } catch {
      /* the panel still works without storage */
    }
  };

  return (
    <section className={cn("aside-group", open && "is-open")} data-testid={testId}>
      <div className="aside-group-head">
        <button
          type="button"
          className="aside-group-toggle"
          aria-expanded={open}
          disabled={empty || forceOpen}
          onClick={toggle}
        >
          <span className="truncate">{title}</span>
          {count ? <span className="aside-group-count">{count}</span> : null}
          {!empty && <ChevronRight size={12} className="aside-group-chevron" />}
        </button>
        {note && <span className="aside-group-note">{note}</span>}
        {actions && <span className="aside-group-actions">{actions}</span>}
      </div>
      {open && <div className="aside-group-body">{children}</div>}
    </section>
  );
}
