import { Button } from "@/components/ui/Button";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import { usePdfInteraction } from "./usePdfInteraction";
import { usePdfSearch } from "./usePdfSearch";

type PdfFindBarProps = {
  tools: ReactNode;
  hits: { page: number; nth: number }[] | null;
  pdfSearch: ReturnType<typeof usePdfSearch>;
  pdfInteraction: ReturnType<typeof usePdfInteraction>;
};
export function PdfFindBar({ tools, hits, pdfSearch, pdfInteraction }: PdfFindBarProps) {
  const { finding, query, setQuery, hit, showHit } = pdfSearch;
  const { findRef, openFind, stopFinding } = pdfInteraction;

  return (
    <div className="flex flex-wrap items-center gap-2.5 max-sm:gap-1">
      {finding ? (
        <span
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--input)] bg-[var(--card)] pr-1.5 pl-2.5 text-[var(--muted-text)] focus-within:border-[var(--ring)] [&_button]:grid [&_button]:size-[22px] max-sm:[&_button]:size-7 [&_button]:cursor-pointer [&_button]:place-items-center [&_button]:rounded-[5px] [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-inherit [&_button:hover:not(:disabled)]:bg-[var(--hover)] [&_button:hover:not(:disabled)]:text-[var(--text)] [&_button:disabled]:opacity-40"
          role="search"
        >
          <Search size={13} aria-hidden />
          <input
            ref={findRef}
            className="w-[150px] max-sm:w-[110px] border-0 bg-transparent font-[inherit] text-[12.5px] text-[var(--text)] outline-none"
            value={query}
            placeholder="Find in this file…"
            aria-label="Find in this file"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                stopFinding();
              } else if (e.key === "Enter" && hits?.length) {
                e.preventDefault();
                showHit(hits, hit + (e.shiftKey ? -1 : 1));
              }
            }}
          />
          <span className="lbl whitespace-nowrap tabular-nums" role="status">
            {query.trim() && hits ? (hits.length ? `${hit + 1} of ${hits.length}` : "None") : ""}
          </span>
          <button
            type="button"
            aria-label="Previous match"
            disabled={!hits?.length}
            onClick={() => hits && showHit(hits, hit - 1)}
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            aria-label="Next match"
            disabled={!hits?.length}
            onClick={() => hits && showHit(hits, hit + 1)}
          >
            <ChevronDown size={14} />
          </button>
          <button type="button" aria-label="Close find" onClick={stopFinding}>
            <X size={14} />
          </button>
        </span>
      ) : (
        <Button
          size="icon"
          variant="ghost"
          className="max-sm:h-7 max-sm:w-7"
          aria-label="Find in this file"
          title="Find in this file"
          onClick={() => openFind()}
        >
          <Search size={14} />
        </Button>
      )}
      {tools}
    </div>
  );
}
