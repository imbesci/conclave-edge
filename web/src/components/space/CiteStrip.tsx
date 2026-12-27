import { BookOpen } from "lucide-react";
import { useState } from "react";

import { SourceBadge } from "@/components/affectui/source-badge";
import type { CitationIndex } from "@/lib/citations";
import { sourceBadgePropsForCitation } from "@/lib/thinking-adapter";
import { cn, type GroupedCitation } from "@/lib/utils";

const MAX_INLINE_SOURCES = 3;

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
  onOpenAll,
  onOpenUncited,
}: {
  index: CitationIndex;
  onOpen: (group: GroupedCitation) => void;
  onOpenAll?: () => void;
  onOpenUncited?: () => void;
}) {
  const { cited, others } = index;
  const [expandedFallback, setExpandedFallback] = useState(false);
  const total = cited.length + others.length;
  if (total === 0) return null;

  // Show up to 3 compact cited pills inline; if nothing was formally cited, show up to 3 read-file pills
  // so single/small-file answers remain scannable, collapsing excess into one calm trigger for ProofDrawer.
  const onlyUncited = cited.length === 0;
  const shownCited = expandedFallback ? cited : cited.slice(0, MAX_INLINE_SOURCES);
  const shownOthers = onlyUncited ? (expandedFallback ? others : others.slice(0, MAX_INLINE_SOURCES)) : [];
  const hiddenCited = Math.max(0, cited.length - shownCited.length);
  const hiddenOthers = onlyUncited ? Math.max(0, others.length - shownOthers.length) : others.length;
  const hiddenTotal = hiddenCited + hiddenOthers;

  return (
    <div className="cite-strip answer-chips is-minimal" data-testid="conclave-sources">
      {shownCited.map((g, i) => (
        <button
          key={g.key}
          type="button"
          className="cite-src is-minimal"
          title={`${g.label}: inspect source`}
          onMouseEnter={(e) => highlight(e.currentTarget, i + 1, true)}
          onMouseLeave={(e) => highlight(e.currentTarget, i + 1, false)}
          onFocus={(e) => highlight(e.currentTarget, i + 1, true)}
          onBlur={(e) => highlight(e.currentTarget, i + 1, false)}
          onClick={() => onOpen(g)}
        >
          <span className="cite-src-num">{i + 1}</span>
          <SourceBadge {...sourceBadgePropsForCitation(g)} size="xs" />
          <span className="truncate">{g.label}</span>
          {g.items.length > 1 && <span className="cite-src-sec">{g.badge}</span>}
        </button>
      ))}

      {shownOthers.map((g) => (
        <button
          key={g.key}
          type="button"
          className="cite-src is-minimal is-other"
          title={`${g.label}: inspect source`}
          onClick={() => onOpen(g)}
        >
          <SourceBadge {...sourceBadgePropsForCitation(g)} size="xs" />
          <span className="truncate">{g.label}</span>
          {g.items.length > 1 && <span className="cite-src-sec">{g.badge}</span>}
        </button>
      ))}

      {hiddenTotal > 0 && (
        <button
          type="button"
          className={cn("cite-more-pill", onlyUncited && "is-only-uncited")}
          title={
            onlyUncited
              ? `${others.length} source${others.length === 1 ? "" : "s"} read for this answer`
              : `Inspect all ${total} sources`
          }
          onClick={() => {
            if (hiddenCited === 0 && onOpenUncited) onOpenUncited();
            else if (onOpenAll) onOpenAll();
            else setExpandedFallback((v) => !v);
          }}
        >
          <BookOpen size={11} className="shrink-0 opacity-75" />
          <span>
            {hiddenCited > 0
              ? `+${hiddenTotal} sources`
              : `+${hiddenOthers} read`}
          </span>
        </button>
      )}
    </div>
  );
}
