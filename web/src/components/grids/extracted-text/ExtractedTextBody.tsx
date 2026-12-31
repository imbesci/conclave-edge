import { Button } from "@/components/ui/Button";
import type { FileTextWindow, FileTextChunk } from "@/lib/grids/grid-types";
import { WithQuote } from "@/lib/citations/quote";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { AlertTriangle, ChevronDown, ChevronUp, Loader2, MessageSquarePlus, RefreshCw } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { ExtractedTextToolbar } from "./ExtractedTextToolbar";
import { useTextFind } from "./useTextFind";
import { useTextNavigation } from "./useTextNavigation";

type MatchCounterProps = {
  win: FileTextWindow;
  activeFind: string;
  matchIdx: number;
  jumpToMatch: (idx: number) => void;
};
function MatchCounter({ win, activeFind, matchIdx, jumpToMatch }: MatchCounterProps) {
  return (
    <div className="lbl flex items-center justify-between gap-2 flex-wrap">
      <span>
        {win.matches.length === 0
          ? `No matches for “${activeFind}”.`
          : `Match ${matchIdx + 1} of ${win.matches.length}${win.matches[matchIdx]?.page ? ` (Page ${win.matches[matchIdx]!.page})` : ""}`}
      </span>
      {win.matches.length > 1 && (
        <div className="inline-flex gap-1">
          <Button size="sm" variant="outline" onClick={() => jumpToMatch(matchIdx - 1)}>
            <ChevronUp size={12} /> Prev
          </Button>
          <Button size="sm" variant="outline" onClick={() => jumpToMatch(matchIdx + 1)}>
            <ChevronDown size={12} /> Next
          </Button>
        </div>
      )}
    </div>
  );
}
type ExtractedPassageProps = {
  mode: string | undefined;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  activeHighlight: string | null;
  targetRef: RefObject<HTMLDivElement | null>;
  c: FileTextChunk;
  isTarget: boolean;
};
function ExtractedPassage({
  mode,
  onRequestComment,
  activeHighlight,
  targetRef,
  c,
  isTarget,
}: ExtractedPassageProps) {
  return (
    <div
      ref={isTarget ? targetRef : undefined}
      className={cn("cite-passage", isTarget && "!border-[var(--brand-accent)] !bg-[var(--accent-bg)]")}
    >
      <div className="lbl mb-1 flex items-center justify-between gap-2">
        <span>
          {c.heading ? <b>{c.heading}</b> : `Section ${c.ord + 1}`}
          {c.page ? ` · Page ${c.page}` : ""}
          {isTarget && " · Jumped here"}
        </span>
        {mode === "pdf" && c.page && onRequestComment && (
          <button
            type="button"
            className="link-btn text-[11.5px] inline-flex items-center gap-1"
            onClick={() => {
              const sel = window.getSelection()?.toString()?.trim();
              onRequestComment({
                kind: "page",
                page: c.page!,
                quote: sel ? sel.slice(0, 400) : c.text.slice(0, 180),
              });
            }}
          >
            <MessageSquarePlus size={11} /> Comment on Page {c.page}
          </button>
        )}
      </div>
      <div className="whitespace-pre-wrap text-[13px] leading-[1.55]">
        {activeHighlight ? <WithQuote text={c.text} quote={activeHighlight} /> : c.text}
      </div>
    </div>
  );
}
type ExtractedTextBodyProps = {
  mode: string | undefined;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  chunks: FileTextChunk[];
  win: FileTextWindow | null;
  loading: boolean;
  error: string | null;
  loadWindow: (
    opts?: { page?: number; from_ord?: number; find?: string },
    fallbackOrd?: number | null,
  ) => Promise<void>;
  findInput: string;
  setFindInput: Dispatch<SetStateAction<string>>;
  pageInput: string;
  setPageInput: Dispatch<SetStateAction<string>>;
  textFind: ReturnType<typeof useTextFind>;
  textNavigation: ReturnType<typeof useTextNavigation>;
  maxPage: number | undefined;
};
type ExtractedTextToolsProps = { props: ExtractedTextBodyProps };

function ExtractedTextTools({ props }: ExtractedTextToolsProps) {
  const { win, loading, findInput, setFindInput, pageInput, setPageInput, maxPage, textNavigation } = props;
  const { handleJumpPage, handleFind } = textNavigation;
  return (
    <ExtractedTextToolbar
      win={win}
      loading={loading}
      pageInput={pageInput}
      setPageInput={setPageInput}
      findInput={findInput}
      setFindInput={setFindInput}
      handleJumpPage={handleJumpPage}
      handleFind={handleFind}
      maxPage={maxPage}
    />
  );
}

type ReadingNoticeProps = {
  win: FileTextWindow;
  loadWindow: (
    opts?: { page?: number; from_ord?: number; find?: string },
    fallbackOrd?: number | null,
  ) => Promise<void>;
};

function ReadingNotice({ win, loadWindow }: ReadingNoticeProps) {
  return (
    <div className="safe-note flex items-center justify-between gap-2">
      <span className="inline-flex items-center gap-1.5">
        <Loader2 size={13} className="animate-spin" />
        {win.state === "waiting"
          ? "Waiting to read text from this file…"
          : `Reading text from this file…${win.pages_read ? ` (${win.pages_read.toLocaleString()} pages read)` : ""}`}
      </span>
      <Button size="sm" variant="ghost" onClick={() => void loadWindow({})}>
        <RefreshCw size={12} /> Refresh
      </Button>
    </div>
  );
}

type ReadFailedNoticeProps = { win: FileTextWindow; retrying: boolean; handleReadAgain: () => Promise<void> };

function ReadFailedNotice({ win, retrying, handleReadAgain }: ReadFailedNoticeProps) {
  return (
    <div className="alert-box flex items-center justify-between gap-2 flex-wrap">
      <span>
        <AlertTriangle size={13} className="inline mr-[5px] align-[-2px]" />
        Couldn&apos;t read this file: {win.error || "The file could not be read."}
      </span>
      <Button size="sm" variant="outline" disabled={retrying} onClick={() => void handleReadAgain()}>
        <RefreshCw size={12} /> {retrying ? "Queuing…" : "Read again"}
      </Button>
    </div>
  );
}

type EarlierSectionsProps = {
  loadingMore: "after" | "before" | null;
  loadEdge: (dir: "before" | "after") => Promise<void>;
};

function EarlierSections({ loadingMore, loadEdge }: EarlierSectionsProps) {
  return (
    <div className="flex justify-center">
      <Button
        size="sm"
        variant="outline"
        disabled={loadingMore !== null}
        onClick={() => void loadEdge("before")}
      >
        {loadingMore === "before" ? "Loading…" : "Load earlier sections"}
      </Button>
    </div>
  );
}

type LaterSectionsProps = {
  loadingMore: "after" | "before" | null;
  loadEdge: (dir: "before" | "after") => Promise<void>;
};

function LaterSections({ loadingMore, loadEdge }: LaterSectionsProps) {
  return (
    <div className="flex justify-center">
      <Button
        size="sm"
        variant="outline"
        disabled={loadingMore !== null}
        onClick={() => void loadEdge("after")}
      >
        {loadingMore === "after" ? "Loading…" : "Load more sections"}
      </Button>
    </div>
  );
}

export function ExtractedTextBody(props: ExtractedTextBodyProps) {
  const { mode, onRequestComment, chunks, win, loading, error, loadWindow, textFind, textNavigation } = props;
  const { activeFind, matchIdx, activeHighlight, targetChunkId, targetRef } = textFind;
  const { retrying, jumpToMatch, loadingMore, loadEdge, handleReadAgain } = textNavigation;

  return (
    <div className="p-3.5 flex flex-col gap-2.5">
      <ExtractedTextTools props={props} />

      {activeFind && win && (
        <MatchCounter win={win} activeFind={activeFind} matchIdx={matchIdx} jumpToMatch={jumpToMatch} />
      )}

      {error && <div className="alert-box">{error}</div>}

      {win && (win.state === "waiting" || win.state === "reading") && (
        <ReadingNotice win={win} loadWindow={loadWindow} />
      )}

      {win && win.state === "failed" && (
        <ReadFailedNotice win={win} retrying={retrying} handleReadAgain={handleReadAgain} />
      )}

      {win && win.state === "no_text" && (
        <div className="safe-note !border-[var(--warn-line)] !bg-[var(--warn-bg)] !text-[var(--warn-ink)]">
          <AlertTriangle size={13} className="inline mr-[5px] align-[-2px]" />
          {win.notice || "No readable text was found in this file."}
        </div>
      )}

      {win && win.state === "ready" && win.notice && (
        <div className="safe-note !border-[var(--warn-line)] !bg-[var(--warn-bg)] !text-[var(--warn-ink)] flex items-center justify-between gap-2 flex-wrap">
          <span>{win.notice}</span>
          <Button size="sm" variant="outline" disabled={retrying} onClick={() => void handleReadAgain()}>
            <RefreshCw size={12} /> Read again
          </Button>
        </div>
      )}

      {win?.has_before && <EarlierSections loadingMore={loadingMore} loadEdge={loadEdge} />}

      {loading && chunks.length === 0 ? (
        <div className="lbl flex items-center gap-1.5 py-3">
          <Loader2 size={13} className="animate-spin" /> Loading extracted text…
        </div>
      ) : (
        chunks.map((c) => {
          const isTarget = targetChunkId === c.chunk_id;
          return (
            <ExtractedPassage
              key={c.chunk_id}
              mode={mode}
              onRequestComment={onRequestComment}
              activeHighlight={activeHighlight}
              targetRef={targetRef}
              c={c}
              isTarget={isTarget}
            />
          );
        })
      )}

      {win?.has_after && <LaterSections loadingMore={loadingMore} loadEdge={loadEdge} />}

      {!loading && chunks.length === 0 && win?.state === "ready" && (
        <div className="lbl">No extracted text sections available for this file.</div>
      )}
    </div>
  );
}
