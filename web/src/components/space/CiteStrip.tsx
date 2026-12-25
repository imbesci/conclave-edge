import { BookOpen, ChevronDown, FileText } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import type { CitationIndex } from "@/lib/citations";
import { cn, type GroupedCitation } from "@/lib/utils";

/** Point at a source to light up the statements that rest on it. */
function highlight(from: HTMLElement, n: number, on: boolean) {
  const answer = from.closest("[data-answer]");
  answer?.querySelectorAll(`[data-cite="${n}"]`).forEach((el) => {
    el.closest("li, p, td, h2, h3, h4")?.classList.toggle("is-cited", on);
  });
}

export function CiteStrip({
  index,
  onOpen,
}: {
  index: CitationIndex;
  onOpen: (group: GroupedCitation) => void;
}) {
  const { cited, others } = index;
  const [showOthers, setShowOthers] = useState(false);
  if (cited.length + others.length === 0) return null;
  const open = showOthers || cited.length === 0;
  return (
    <div className="cite-strip answer-chips" data-testid="conclave-sources">
      <span className="lbl inline-flex items-center gap-1">
        <BookOpen size={11} className="opacity-70" />
        {cited.length ? "Sources" : "Read for this answer"}
      </span>
      {cited.map((g, i) => (
        <button
          key={g.key}
          type="button"
          className="cite-src"
          title={`${g.label}: open the source`}
          onMouseEnter={(e) => highlight(e.currentTarget, i + 1, true)}
          onMouseLeave={(e) => highlight(e.currentTarget, i + 1, false)}
          onFocus={(e) => highlight(e.currentTarget, i + 1, true)}
          onBlur={(e) => highlight(e.currentTarget, i + 1, false)}
          onClick={() => onOpen(g)}
        >
          <span className="md-ref">{i + 1}</span>
          <span className="truncate">{g.label}</span>
          {g.items.length > 1 && <span className="lbl">{g.badge}</span>}
        </button>
      ))}
      <AnimatePresence initial={false}>
        {open &&
          others.map((g) => (
            <motion.button
              key={g.key}
              type="button"
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ duration: 0.16 }}
              className="cite-src is-other"
              title={`${g.label}: open the source`}
              onClick={() => onOpen(g)}
            >
              <FileText size={11} className="shrink-0 opacity-60" />
              <span className="truncate">{g.label}</span>
              {g.items.length > 1 && <span className="lbl">{g.badge}</span>}
            </motion.button>
          ))}
      </AnimatePresence>
      {cited.length > 0 && others.length > 0 && (
        <button
          type="button"
          className="link-btn cite-more inline-flex items-center gap-1"
          aria-expanded={showOthers}
          onClick={() => setShowOthers((o) => !o)}
        >
          <span>{showOthers ? "Hide uncited" : `${others.length} more read, not cited`}</span>
          <ChevronDown
            size={11}
            className={cn("transition-transform duration-150", showOthers && "rotate-180")}
          />
        </button>
      )}
    </div>
  );
}
