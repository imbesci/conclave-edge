import { useState } from "react";

import type { CitationIndex } from "@/lib/citations";
import type { GroupedCitation } from "@/lib/utils";

/** Point at a source to light up the statements that rest on it. */
function highlight(from: HTMLElement, n: number, on: boolean) {
  const answer = from.closest("[data-answer]");
  answer?.querySelectorAll(`[data-cite="${n}"]`).forEach((el) => {
    el.closest("li, p, td, h2, h3, h4")?.classList.toggle("is-cited", on);
  });
}

export function CiteStrip({ index, onOpen }: { index: CitationIndex; onOpen: (group: GroupedCitation) => void }) {
  const { cited, others } = index;
  const [showOthers, setShowOthers] = useState(false);
  if (cited.length + others.length === 0) return null;
  const open = showOthers || cited.length === 0;
  return (
    <div className="cite-strip answer-chips" data-testid="conclave-sources">
      <span className="lbl">{cited.length ? "Sources" : "Read for this answer"}</span>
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
      {open &&
        others.map((g) => (
          <button key={g.key} type="button" className="cite-src is-other" title={`${g.label}: open the source`} onClick={() => onOpen(g)}>
            <span className="truncate">{g.label}</span>
            {g.items.length > 1 && <span className="lbl">{g.badge}</span>}
          </button>
        ))}
      {cited.length > 0 && others.length > 0 && (
        <button type="button" className="link-btn cite-more" aria-expanded={showOthers} onClick={() => setShowOthers((o) => !o)}>
          {showOthers ? "Hide uncited" : `${others.length} more read, not cited`}
        </button>
      )}
    </div>
  );
}
