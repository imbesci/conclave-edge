import { BookOpen } from "lucide-react";
import { useState } from "react";

import { SourceBadge } from "@/components/affectui/source-badge";
import type { CitationIndex } from "@/lib/citations";
import { sourceBadgePropsForCitation } from "@/lib/thinking-adapter";
import { cn, type GroupedCitation } from "@/lib/utils";
import type { OutdatedSourceNotice } from "../verification/ProofContext";

const SHOWN = 4;

/** Point at a source to light up the statements that rest on it. */
function highlight(from: HTMLElement, n: number, on: boolean) {
  const answer = from.closest("[data-answer]");
  answer?.querySelectorAll(`[data-cite="${n}"]`).forEach((el) => {
    el.closest("li, p, td, h2, h3, h4")?.classList.toggle("is-cited", on);
  });
}

/** The sources an answer points to, by the numbers in its text. */
export function CiteStrip({
  index,
  outdated = [],
  onOpen,
  onOpenFile,
}: {
  index: CitationIndex;
  /** Cited files that have a newer version in the room. */
  outdated?: OutdatedSourceNotice[];
  onOpen: (group: GroupedCitation) => void;
  onOpenFile?: (artifactId: string) => void;
}) {
  const { cited, others } = index;
  const [open, setOpen] = useState(false);
  if (cited.length + others.length === 0) return null;

  // With nothing cited there is no number to explain, so what was read is one quiet line until somebody asks.
  const shown = open ? cited : cited.slice(0, SHOWN);
  const hidden = cited.length - shown.length;
  const canOpen = hidden > 0 || (cited.length === 0 && !open) || (open && cited.length > SHOWN);

  const chip = (g: GroupedCitation, n?: number) => {
    const light = (on: boolean) => (e: { currentTarget: HTMLElement }) => n && highlight(e.currentTarget, n, on);
    return (
      <button
        key={g.key}
        type="button"
        className={cn("cite-src is-minimal", !n && "is-other")}
        title={`Open ${g.label}`}
        onMouseEnter={light(true)}
        onMouseLeave={light(false)}
        onFocus={light(true)}
        onBlur={light(false)}
        onClick={() => onOpen(g)}
      >
        {n && <span className="cite-src-num">{n}</span>}
        <SourceBadge {...sourceBadgePropsForCitation(g)} size="xs" />
        <span className="truncate">{g.label}</span>
      </button>
    );
  };

  return (
    <div className="cite-strip answer-chips is-minimal" data-testid="conclave-sources">
      {shown.map((g, i) => chip(g, i + 1))}
      {cited.length === 0 && open && others.map((g) => chip(g))}
      {(canOpen || (cited.length === 0 && open)) && (
        <button type="button" className="cite-more-pill" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {cited.length === 0 && !open && <BookOpen size={11} className="shrink-0 opacity-75" />}
          <span>{open ? "Show less" : hidden > 0 ? `+${hidden} more` : `Read for this answer · ${others.length}`}</span>
        </button>
      )}
      {outdated.map((o) => (
        <button
          key={o.artifactId}
          type="button"
          className="cite-newer"
          title={`This answer used v${o.citedVersion} of ${o.name}`}
          onClick={() => onOpenFile?.(o.latestArtifactId)}
        >
          {o.name} has a newer version (v{o.latestVersion})
        </button>
      ))}
    </div>
  );
}
