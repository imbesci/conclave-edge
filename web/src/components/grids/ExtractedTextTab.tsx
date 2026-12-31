import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { gridsApi, type FileTextChunk, type FileTextWindow } from "@/lib/grids";
import { startVisibleInterval } from "@/lib/visibility-poll";
import { findQuote, WithQuote } from "@/lib/quote";
import type { ReviewAnchor } from "@/lib/review";
import { cn } from "@/lib/utils";
import { Button } from "../ui/primitives";

type ExtractedTextTabProps = {
  spaceId: string;
  artifactId: string;
  mode?: string;
  initialPage?: number | null;
  initialOrd?: number | null;
  highlight?: string | null;
  fallbackChunks?: FileTextChunk[];
  onRequestComment?: (anchor: ReviewAnchor) => void;
};

const WINDOW_LIMIT = 40;
const MINI_INPUT =
  "h-[30px] rounded-md border border-[var(--input)] bg-[var(--card)] text-[var(--text)] px-2 text-[12.5px]";

function shortenFindQuery(raw: string): string | null {
  const lines = raw
    .split(/\r?\n|…|\.\.\./)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  const longest = lines.sort((a, b) => b.length - a.length)[0] ?? raw.trim();
  const clipped =
    longest.length > 64
      ? longest
          .slice(0, 64)
          .replace(/\s+\S*$/, "")
          .trim()
      : longest;
  return clipped.length >= 6 && clipped !== raw.trim() ? clipped : null;
}

type UseTextWindowOptions = {
  spaceId: string;
  artifactId: string;
  initialPage: number | null;
  initialOrd: number | null;
  highlight: string | null;
  setWin: Dispatch<SetStateAction<FileTextWindow | null>>;
  setChunks: Dispatch<SetStateAction<FileTextChunk[]>>;
};

function useTextWindow({
  spaceId,
  artifactId,
  initialPage,
  initialOrd,
  highlight,
  setWin,
  setChunks,
}: UseTextWindowOptions) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqSeqRef = useRef(0);
  const loadWindow = useCallback(
    async (opts: { page?: number; from_ord?: number; find?: string } = {}, fallbackOrd?: number | null) => {
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        let res = await gridsApi.readFileText(spaceId, artifactId, { ...opts, limit: WINDOW_LIMIT });
        if (reqSeqRef.current !== seq) return;
        if (opts.find && res.matches.length === 0) {
          const shorter = shortenFindQuery(opts.find);
          if (shorter) {
            const retry = await gridsApi.readFileText(spaceId, artifactId, {
              find: shorter,
              limit: WINDOW_LIMIT,
            });
            if (reqSeqRef.current !== seq) return;
            if (retry.matches.length > 0) res = retry;
          }
          if (res.matches.length === 0 && fallbackOrd != null && fallbackOrd >= 0) {
            const byOrd = await gridsApi.readFileText(spaceId, artifactId, {
              from_ord: Math.max(0, fallbackOrd - 1),
              limit: WINDOW_LIMIT,
            });
            if (reqSeqRef.current !== seq) return;
            res = byOrd;
          }
        }
        setWin(res);
        setChunks(res.chunks);
      } catch (err) {
        if (reqSeqRef.current !== seq) return;
        setError((err as Error).message || "Could not load extracted text.");
      } finally {
        if (reqSeqRef.current === seq) setLoading(false);
      }
    },
    [spaceId, artifactId],
  );
  const initialWindowOpts = useMemo(() => {
    if (initialPage && initialPage >= 1) return { page: initialPage };
    const needle = highlight?.trim();
    if (needle) return { find: needle };
    if (initialOrd != null && initialOrd >= 0) return { from_ord: Math.max(0, initialOrd - 1) };
    return {};
  }, [initialPage, initialOrd, highlight]);
  return { loading, error, reqSeqRef, loadWindow, initialWindowOpts };
}

type UseTextFindOptions = {
  spaceId: string;
  artifactId: string;
  initialPage: number | null;
  initialOrd: number | null;
  highlight: string | null;
  win: FileTextWindow | null;
  setWin: Dispatch<SetStateAction<FileTextWindow | null>>;
  chunks: FileTextChunk[];
  reqSeqRef: RefObject<number>;
  loadWindow: (
    opts?: { page?: number; from_ord?: number; find?: string },
    fallbackOrd?: number | null,
  ) => Promise<void>;
  initialWindowOpts:
    | { page: number; find?: undefined; from_ord?: undefined }
    | { find: string; page?: undefined; from_ord?: undefined }
    | { from_ord: number; page?: undefined; find?: undefined }
    | { page?: undefined; find?: undefined; from_ord?: undefined };
  pageInput: string;
  setPageInput: Dispatch<SetStateAction<string>>;
  setFindInput: Dispatch<SetStateAction<string>>;
};

function useTextFind({
  spaceId,
  artifactId,
  initialPage,
  initialOrd,
  highlight,
  win,
  setWin,
  chunks,
  reqSeqRef,
  loadWindow,
  initialWindowOpts,
  pageInput,
  setPageInput,
  setFindInput,
}: UseTextFindOptions) {
  const [activeFind, setActiveFind] = useState("");
  const [matchIdx, setMatchIdx] = useState(0);
  const movedRef = useRef(false);
  useEffect(() => {
    setPageInput(initialPage ? String(initialPage) : "");
    setFindInput("");
    setActiveFind("");
    setMatchIdx(0);
    movedRef.current = false;
    void loadWindow(initialWindowOpts, initialOrd);
  }, [loadWindow, initialPage, initialOrd, initialWindowOpts]);
  const stillReading = win?.state === "waiting" || win?.state === "reading";
  const shownRef = useRef(chunks);
  shownRef.current = chunks;
  useEffect(() => {
    if (!stillReading) return;
    let live = true;
    let busy = false;
    const stopPoll = startVisibleInterval(() => {
      if (busy) return;
      busy = true;
      const seq = reqSeqRef.current;
      gridsApi
        .readFileText(spaceId, artifactId, { limit: 1 })
        .then((now) => {
          if (!live || reqSeqRef.current !== seq) return;
          const shown = shownRef.current;
          const done = now.state !== "waiting" && now.state !== "reading";
          if (!movedRef.current && ((shown.length === 0 && now.sections > 0) || done)) {
            void loadWindow(initialWindowOpts, initialOrd);
            return;
          }
          const lastOrd = shown[shown.length - 1]?.ord ?? -1;
          setWin((prev) => ({
            ...now,
            chunks: prev?.chunks ?? [],
            matches: prev?.matches ?? [],
            has_before: prev?.has_before ?? false,
            has_after: now.sections > lastOrd + 1,
          }));
        })
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    }, 2500);
    return () => {
      live = false;
      stopPoll();
    };
  }, [stillReading, spaceId, artifactId, initialWindowOpts, initialOrd, loadWindow]);
  const activeHighlight = activeFind || highlight || null;
  const targetChunkId = useMemo(() => {
    if (!chunks.length) return undefined;
    if (activeHighlight) {
      const onPage = initialPage && !activeFind ? chunks.filter((c) => c.page === initialPage) : chunks;
      const hit =
        onPage.find((c) => findQuote(c.text, activeHighlight)) ??
        chunks.find((c) => findQuote(c.text, activeHighlight));
      if (hit) return hit.chunk_id;
      const firstMatchOrd = win?.matches?.[matchIdx]?.ord ?? win?.matches?.[0]?.ord;
      if (firstMatchOrd != null) {
        const byMatch = chunks.find((c) => c.ord === firstMatchOrd);
        if (byMatch) return byMatch.chunk_id;
      }
    }
    const wantedPage = Number(pageInput) || initialPage;
    if (wantedPage) {
      const hit = chunks.find((c) => c.page === wantedPage);
      if (hit) return hit.chunk_id;
    }
    if (initialOrd != null && initialOrd >= 0) return chunks.find((c) => c.ord === initialOrd)?.chunk_id;
    return undefined;
  }, [chunks, activeHighlight, activeFind, initialPage, initialOrd, pageInput, win?.matches, matchIdx]);
  const targetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (targetChunkId) targetRef.current?.scrollIntoView({ block: "center" });
  }, [targetChunkId]);
  return {
    activeFind,
    setActiveFind,
    matchIdx,
    setMatchIdx,
    movedRef,
    activeHighlight,
    targetChunkId,
    targetRef,
  };
}

type UseTextNavigationOptions = {
  spaceId: string;
  artifactId: string;
  win: FileTextWindow | null;
  setWin: Dispatch<SetStateAction<FileTextWindow | null>>;
  chunks: FileTextChunk[];
  setChunks: Dispatch<SetStateAction<FileTextChunk[]>>;
  loadWindow: (
    opts?: { page?: number; from_ord?: number; find?: string },
    fallbackOrd?: number | null,
  ) => Promise<void>;
  pageInput: string;
  findInput: string;
  activeFind: string;
  setActiveFind: Dispatch<SetStateAction<string>>;
  setMatchIdx: Dispatch<SetStateAction<number>>;
  movedRef: RefObject<boolean>;
};

function useTextNavigation({
  spaceId,
  artifactId,
  win,
  setWin,
  chunks,
  setChunks,
  loadWindow,
  pageInput,
  findInput,
  activeFind,
  setActiveFind,
  setMatchIdx,
  movedRef,
}: UseTextNavigationOptions): {
  retrying: boolean;
  handleJumpPage: (e: React.FormEvent) => void;
  handleFind: (e: React.FormEvent) => void;
  jumpToMatch: (idx: number) => void;
  loadingMore: "after" | "before" | null;
  loadEdge: (dir: "before" | "after") => Promise<void>;
  handleReadAgain: () => Promise<void>;
} {
  const [retrying, setRetrying] = useState(false);
  const handleJumpPage = (e: React.FormEvent) => {
    e.preventDefault();
    const p = Number(pageInput);
    if (!Number.isInteger(p) || p < 1) return;
    movedRef.current = true;
    setActiveFind("");
    void loadWindow({ page: p });
  };
  const handleFind = (e: React.FormEvent) => {
    e.preventDefault();
    const q = findInput.trim();
    movedRef.current = q !== "";
    setActiveFind(q);
    setMatchIdx(0);
    void loadWindow(q ? { find: q } : {});
  };
  const jumpToMatch = (idx: number) => {
    const matches = win?.matches ?? [];
    if (!matches.length) return;
    const bounded = ((idx % matches.length) + matches.length) % matches.length;
    setMatchIdx(bounded);
    void loadWindow({ from_ord: Math.max(0, matches[bounded]!.ord - 1), find: activeFind });
  };
  const [loadingMore, setLoadingMore] = useState<"before" | "after" | null>(null);
  const loadEdge = async (dir: "before" | "after") => {
    if (!chunks.length || loadingMore) return;
    movedRef.current = true;
    setLoadingMore(dir);
    try {
      const opts =
        dir === "before"
          ? { before_ord: chunks[0]!.ord, limit: WINDOW_LIMIT }
          : { from_ord: chunks[chunks.length - 1]!.ord + 1, limit: WINDOW_LIMIT };
      const res = await gridsApi.readFileText(spaceId, artifactId, opts);
      setChunks((prev) => {
        const seen = new Set(prev.map((c) => c.chunk_id));
        const fresh = res.chunks.filter((c) => !seen.has(c.chunk_id));
        return dir === "before" ? [...fresh, ...prev] : [...prev, ...fresh];
      });
      setWin((prev) =>
        prev
          ? { ...prev, ...(dir === "before" ? { has_before: res.has_before } : { has_after: res.has_after }) }
          : res,
      );
    } catch (err) {
      toast.error(
        (err as Error).message || `Could not load ${dir === "before" ? "earlier" : "more"} sections`,
      );
    } finally {
      setLoadingMore(null);
    }
  };
  const handleReadAgain = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await gridsApi.readFileAgain(spaceId, artifactId);
      toast.success("Queued to read again");
      void loadWindow({});
    } catch (err) {
      toast.error((err as Error).message || "Could not queue file to read again");
    } finally {
      setRetrying(false);
    }
  };
  return { retrying, handleJumpPage, handleFind, jumpToMatch, loadingMore, loadEdge, handleReadAgain };
}

type ExtractedTextToolbarProps = {
  win: FileTextWindow | null;
  loading: boolean;
  pageInput: string;
  setPageInput: Dispatch<SetStateAction<string>>;
  findInput: string;
  setFindInput: Dispatch<SetStateAction<string>>;
  handleJumpPage: (e: React.FormEvent) => void;
  handleFind: (e: React.FormEvent) => void;
  maxPage: number | undefined;
};

function ExtractedTextToolbar({
  win,
  loading,
  pageInput,
  setPageInput,
  findInput,
  setFindInput,
  handleJumpPage,
  handleFind,
  maxPage,
}: ExtractedTextToolbarProps) {
  return (
    <div className="flex flex-wrap gap-2 items-center p-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)]">
      <form onSubmit={handleJumpPage} className="inline-flex items-center gap-1.5">
        <label className="lbl whitespace-nowrap" htmlFor="extracted-page-input">
          Page
        </label>
        <input
          id="extracted-page-input"
          type="number"
          min={1}
          max={maxPage}
          value={pageInput}
          onChange={(e) => setPageInput(e.target.value)}
          placeholder={maxPage ? `1–${maxPage}` : "e.g. 12"}
          className={cn(MINI_INPUT, "w-[86px]")}
        />
        <Button type="submit" size="sm" variant="outline" disabled={!pageInput.trim() || loading}>
          Go
        </Button>
      </form>

      <form onSubmit={handleFind} className="inline-flex items-center gap-1.5 flex-[1_1_180px] min-w-0">
        <div className="relative flex-1 min-w-[120px]">
          <Search
            size={12}
            className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--muted-text)] pointer-events-none"
          />
          <input
            value={findInput}
            onChange={(e) => setFindInput(e.target.value)}
            placeholder="Find text in this file…"
            aria-label="Find text in this file"
            className={cn(MINI_INPUT, "w-full pl-[26px]")}
          />
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={loading}>
          Find
        </Button>
      </form>

      {win && win.sections > 0 && (
        <span className="lbl whitespace-nowrap">
          {win.sections.toLocaleString()} sections{maxPage ? ` · ${maxPage.toLocaleString()} pages` : ""}
        </span>
      )}
    </div>
  );
}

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
  activeFind: string;
  matchIdx: number;
  activeHighlight: string | null;
  targetChunkId: string | undefined;
  targetRef: RefObject<HTMLDivElement | null>;
  retrying: boolean;
  handleJumpPage: (e: React.FormEvent) => void;
  handleFind: (e: React.FormEvent) => void;
  jumpToMatch: (idx: number) => void;
  loadingMore: "before" | "after" | null;
  loadEdge: (dir: "before" | "after") => Promise<void>;
  handleReadAgain: () => Promise<void>;
  maxPage: number | undefined;
};

function ExtractedTextBody({
  mode,
  onRequestComment,
  chunks,
  win,
  loading,
  error,
  loadWindow,
  findInput,
  setFindInput,
  pageInput,
  setPageInput,
  activeFind,
  matchIdx,
  activeHighlight,
  targetChunkId,
  targetRef,
  retrying,
  handleJumpPage,
  handleFind,
  jumpToMatch,
  loadingMore,
  loadEdge,
  handleReadAgain,
  maxPage,
}: ExtractedTextBodyProps) {
  return (
    <div className="p-3.5 flex flex-col gap-2.5">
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

      {activeFind && win && (
        <MatchCounter win={win} activeFind={activeFind} matchIdx={matchIdx} jumpToMatch={jumpToMatch} />
      )}

      {error && <div className="alert-box">{error}</div>}

      {win && (win.state === "waiting" || win.state === "reading") && (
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
      )}

      {win && win.state === "failed" && (
        <div className="alert-box flex items-center justify-between gap-2 flex-wrap">
          <span>
            <AlertTriangle size={13} className="inline mr-[5px] align-[-2px]" />
            Couldn&apos;t read this file: {win.error || "The file could not be read."}
          </span>
          <Button size="sm" variant="outline" disabled={retrying} onClick={() => void handleReadAgain()}>
            <RefreshCw size={12} /> {retrying ? "Queuing…" : "Read again"}
          </Button>
        </div>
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

      {win?.has_before && (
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
      )}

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

      {win?.has_after && (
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
      )}

      {!loading && chunks.length === 0 && win?.state === "ready" && (
        <div className="lbl">No extracted text sections available for this file.</div>
      )}
    </div>
  );
}

export function ExtractedTextTab({
  spaceId,
  artifactId,
  mode,
  initialPage = null,
  initialOrd = null,
  highlight = null,
  fallbackChunks = [],
  onRequestComment,
}: ExtractedTextTabProps) {
  const [chunks, setChunks] = useState<FileTextChunk[]>(fallbackChunks);
  const [win, setWin] = useState<FileTextWindow | null>(null);
  const { loading, error, reqSeqRef, loadWindow, initialWindowOpts } = useTextWindow({
    spaceId,
    artifactId,
    initialPage,
    initialOrd,
    highlight,
    setWin,
    setChunks,
  });
  const [findInput, setFindInput] = useState("");
  const [pageInput, setPageInput] = useState(initialPage ? String(initialPage) : "");
  const {
    activeFind,
    setActiveFind,
    matchIdx,
    setMatchIdx,
    movedRef,
    activeHighlight,
    targetChunkId,
    targetRef,
  } = useTextFind({
    spaceId,
    artifactId,
    initialPage,
    initialOrd,
    highlight,
    win,
    setWin,
    chunks,
    reqSeqRef,
    loadWindow,
    initialWindowOpts,
    pageInput,
    setPageInput,
    setFindInput,
  });
  const { retrying, handleJumpPage, handleFind, jumpToMatch, loadingMore, loadEdge, handleReadAgain } =
    useTextNavigation({
      spaceId,
      artifactId,
      win,
      setWin,
      chunks,
      setChunks,
      loadWindow,
      pageInput,
      findInput,
      activeFind,
      setActiveFind,
      setMatchIdx,
      movedRef,
    });
  const maxPage = win?.page_count || win?.last_page_with_text || undefined;
  return (
    <ExtractedTextBody
      mode={mode}
      onRequestComment={onRequestComment}
      chunks={chunks}
      win={win}
      loading={loading}
      error={error}
      loadWindow={loadWindow}
      findInput={findInput}
      setFindInput={setFindInput}
      pageInput={pageInput}
      setPageInput={setPageInput}
      activeFind={activeFind}
      matchIdx={matchIdx}
      activeHighlight={activeHighlight}
      targetChunkId={targetChunkId}
      targetRef={targetRef}
      retrying={retrying}
      handleJumpPage={handleJumpPage}
      handleFind={handleFind}
      jumpToMatch={jumpToMatch}
      loadingMore={loadingMore}
      loadEdge={loadEdge}
      handleReadAgain={handleReadAgain}
      maxPage={maxPage}
    />
  );
}
