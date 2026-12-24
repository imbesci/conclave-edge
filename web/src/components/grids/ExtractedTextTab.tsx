import { AlertTriangle, ChevronDown, ChevronUp, Loader2, MessageSquarePlus, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { gridsApi, type FileTextChunk, type FileTextWindow } from "@/lib/grids";
import { findQuote, WithQuote } from "@/lib/quote";
import type { ReviewAnchor } from "@/lib/review";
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

/** Shorter fallback query when a long or line-wrapped quote doesn't match literally in SQL ILIKE. */
function shortenFindQuery(raw: string): string | null {
  const lines = raw
    .split(/\r?\n|…|\.\.\./)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  const longest = lines.sort((a, b) => b.length - a.length)[0] ?? raw.trim();
  const clipped = longest.length > 64 ? longest.slice(0, 64).replace(/\s+\S*$/, "").trim() : longest;
  if (clipped.length >= 6 && clipped !== raw.trim()) return clipped;
  return null;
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
  const [win, setWin] = useState<FileTextWindow | null>(null);
  const [chunks, setChunks] = useState<FileTextChunk[]>(fallbackChunks);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState<"before" | "after" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageInput, setPageInput] = useState(initialPage ? String(initialPage) : "");
  const [findInput, setFindInput] = useState("");
  const [activeFind, setActiveFind] = useState("");
  const [matchIdx, setMatchIdx] = useState(0);
  const [retrying, setRetrying] = useState(false);

  const reqSeqRef = useRef(0);
  /** The reader searched, jumped or loaded more: from then on nothing may replace the text they are looking at. */
  const movedRef = useRef(false);
  const targetRef = useRef<HTMLDivElement>(null);

  const loadWindow = useCallback(
    async (
      opts: { page?: number; from_ord?: number; find?: string } = {},
      fallbackOrd?: number | null,
    ) => {
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        let res = await gridsApi.readFileText(spaceId, artifactId, {
          ...opts,
          limit: WINDOW_LIMIT,
        });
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
        setLoading(false);
      } catch (err) {
        if (reqSeqRef.current !== seq) return;
        setLoading(false);
        setError((err as Error).message || "Could not load extracted text.");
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

  useEffect(() => {
    setPageInput(initialPage ? String(initialPage) : "");
    setFindInput("");
    setActiveFind("");
    setMatchIdx(0);
    movedRef.current = false;
    void loadWindow(initialWindowOpts, initialOrd);
  }, [loadWindow, initialPage, initialOrd, initialWindowOpts]);

  // While the file is still being read, ask only how far it is. The text on screen stays where the reader left it.
  const stillReading = win?.state === "waiting" || win?.state === "reading";
  const shownRef = useRef(chunks);
  shownRef.current = chunks;
  useEffect(() => {
    if (!stillReading) return;
    let live = true;
    let busy = false;
    const timer = window.setInterval(() => {
      if (busy) return;
      busy = true;
      const seq = reqSeqRef.current;
      gridsApi
        .readFileText(spaceId, artifactId, { limit: 1 })
        .then((now) => {
          if (!live || reqSeqRef.current !== seq) return;
          const shown = shownRef.current;
          const done = now.state !== "waiting" && now.state !== "reading";
          // Nothing shown yet, or the file is finished and the place the reader came for may now exist.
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
      window.clearInterval(timer);
    };
  }, [stillReading, spaceId, artifactId, initialWindowOpts, initialOrd, loadWindow]);

  const activeHighlight = activeFind || highlight || null;

  const targetChunkId = useMemo(() => {
    if (!chunks.length) return undefined;
    if (activeHighlight) {
      const onPage = initialPage && !activeFind ? chunks.filter((c) => c.page === initialPage) : chunks;
      const hit = onPage.find((c) => findQuote(c.text, activeHighlight)) ?? chunks.find((c) => findQuote(c.text, activeHighlight));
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
    if (initialOrd != null && initialOrd >= 0) {
      const hit = chunks.find((c) => c.ord === initialOrd);
      if (hit) return hit.chunk_id;
    }
    return undefined;
  }, [chunks, activeHighlight, activeFind, initialPage, initialOrd, pageInput, win?.matches, matchIdx]);

  useEffect(() => {
    if (targetChunkId) {
      targetRef.current?.scrollIntoView({ block: "center" });
    }
  }, [targetChunkId]);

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
    if (!q) {
      void loadWindow({});
      return;
    }
    void loadWindow({ find: q });
  };

  const jumpToMatch = (idx: number) => {
    const matches = win?.matches ?? [];
    if (!matches.length) return;
    const bounded = ((idx % matches.length) + matches.length) % matches.length;
    setMatchIdx(bounded);
    const m = matches[bounded]!;
    void loadWindow({ from_ord: Math.max(0, m.ord - 1), find: activeFind });
  };

  const loadEarlier = async () => {
    if (!chunks.length || loadingMore) return;
    movedRef.current = true;
    setLoadingMore("before");
    try {
      const res = await gridsApi.readFileText(spaceId, artifactId, {
        before_ord: chunks[0]!.ord,
        limit: WINDOW_LIMIT,
      });
      setChunks((prev) => {
        const seen = new Set(prev.map((c) => c.chunk_id));
        return [...res.chunks.filter((c) => !seen.has(c.chunk_id)), ...prev];
      });
      setWin((prev) => (prev ? { ...prev, has_before: res.has_before } : res));
    } catch (err) {
      toast.error((err as Error).message || "Could not load earlier sections");
    } finally {
      setLoadingMore(null);
    }
  };

  const loadMore = async () => {
    if (!chunks.length || loadingMore) return;
    movedRef.current = true;
    setLoadingMore("after");
    try {
      const last = chunks[chunks.length - 1]!;
      const res = await gridsApi.readFileText(spaceId, artifactId, {
        from_ord: last.ord + 1,
        limit: WINDOW_LIMIT,
      });
      setChunks((prev) => {
        const seen = new Set(prev.map((c) => c.chunk_id));
        return [...prev, ...res.chunks.filter((c) => !seen.has(c.chunk_id))];
      });
      setWin((prev) => (prev ? { ...prev, has_after: res.has_after } : res));
    } catch (err) {
      toast.error((err as Error).message || "Could not load more sections");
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

  const maxPage = win?.page_count || win?.last_page_with_text || undefined;

  return (
    <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      {/* Controls: jump to page + search in file */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          alignItems: "center",
          padding: 10,
          borderRadius: 8,
          border: "1px solid var(--line)",
          background: "var(--surface-subtle)",
        }}
      >
        <form onSubmit={handleJumpPage} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <label className="lbl" htmlFor="extracted-page-input" style={{ whiteSpace: "nowrap" }}>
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
            style={{
              width: 86,
              height: 30,
              borderRadius: 6,
              border: "1px solid var(--input)",
              background: "var(--card)",
              color: "var(--text)",
              padding: "0 8px",
              fontSize: 12.5,
            }}
          />
          <Button type="submit" size="sm" variant="outline" disabled={!pageInput.trim() || loading}>
            Go
          </Button>
        </form>

        <form
          onSubmit={handleFind}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, flex: "1 1 180px", minWidth: 0 }}
        >
          <div style={{ position: "relative", flex: 1, minWidth: 120 }}>
            <Search
              size={12}
              style={{
                position: "absolute",
                left: 8,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--muted-text)",
                pointerEvents: "none",
              }}
            />
            <input
              value={findInput}
              onChange={(e) => setFindInput(e.target.value)}
              placeholder="Find text in this file…"
              aria-label="Find text in this file"
              style={{
                width: "100%",
                height: 30,
                borderRadius: 6,
                border: "1px solid var(--input)",
                background: "var(--card)",
                color: "var(--text)",
                padding: "0 8px 0 26px",
                fontSize: 12.5,
              }}
            />
          </div>
          <Button type="submit" size="sm" variant="outline" disabled={loading}>
            Find
          </Button>
        </form>

        {win && win.sections > 0 && (
          <span className="lbl" style={{ whiteSpace: "nowrap" }}>
            {win.sections.toLocaleString()} sections
            {maxPage ? ` · ${maxPage.toLocaleString()} pages` : ""}
          </span>
        )}
      </div>

      {/* Match navigation bar */}
      {activeFind && win && (
        <div
          className="lbl"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}
        >
          <span>
            {win.matches.length === 0
              ? `No matches for “${activeFind}”.`
              : `Match ${matchIdx + 1} of ${win.matches.length}${
                  win.matches[matchIdx]?.page ? ` (Page ${win.matches[matchIdx]!.page})` : ""
                }`}
          </span>
          {win.matches.length > 1 && (
            <div style={{ display: "inline-flex", gap: 4 }}>
              <Button size="sm" variant="outline" onClick={() => jumpToMatch(matchIdx - 1)}>
                <ChevronUp size={12} /> Prev
              </Button>
              <Button size="sm" variant="outline" onClick={() => jumpToMatch(matchIdx + 1)}>
                <ChevronDown size={12} /> Next
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Status banners */}
      {error && <div className="alert-box">{error}</div>}

      {win && (win.state === "waiting" || win.state === "reading") && (
        <div
          className="safe-note"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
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
        <div
          className="alert-box"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}
        >
          <span>
            <AlertTriangle size={13} style={{ display: "inline", marginRight: 5, verticalAlign: -2 }} />
            Couldn&apos;t read this file: {win.error || "The file could not be read."}
          </span>
          <Button size="sm" variant="outline" disabled={retrying} onClick={() => void handleReadAgain()}>
            <RefreshCw size={12} /> {retrying ? "Queuing…" : "Read again"}
          </Button>
        </div>
      )}

      {win && win.state === "no_text" && (
        <div className="safe-note" style={{ borderColor: "var(--warn-line)", background: "var(--warn-bg)", color: "var(--warn-ink)" }}>
          <AlertTriangle size={13} style={{ display: "inline", marginRight: 5, verticalAlign: -2 }} />
          {win.notice || "No readable text was found in this file. It looks like a scan."}
        </div>
      )}

      {win && win.state === "ready" && win.notice && (
        <div
          className="safe-note"
          style={{
            borderColor: "var(--warn-line)",
            background: "var(--warn-bg)",
            color: "var(--warn-ink)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <span>{win.notice}</span>
          <Button size="sm" variant="outline" disabled={retrying} onClick={() => void handleReadAgain()}>
            <RefreshCw size={12} /> Read again
          </Button>
        </div>
      )}

      {/* Load earlier */}
      {win?.has_before && (
        <div style={{ display: "flex", justifyContent: "center" }}>
          <Button size="sm" variant="outline" disabled={loadingMore !== null} onClick={() => void loadEarlier()}>
            {loadingMore === "before" ? "Loading…" : "Load earlier sections"}
          </Button>
        </div>
      )}

      {loading && chunks.length === 0 ? (
        <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 6, padding: "12px 0" }}>
          <Loader2 size={13} className="animate-spin" /> Loading extracted text…
        </div>
      ) : (
        chunks.map((c) => {
          const isTarget = targetChunkId === c.chunk_id;
          return (
            <div
              key={c.chunk_id}
              ref={isTarget ? targetRef : undefined}
              className="cite-passage"
              style={
                isTarget
                  ? { borderColor: "var(--brand-accent)", background: "var(--accent-bg)" }
                  : undefined
              }
            >
              <div
                className="lbl"
                style={{
                  marginBottom: 4,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span>
                  {c.heading ? <b>{c.heading}</b> : `Section ${c.ord + 1}`}
                  {c.page ? ` · Page ${c.page}` : ""}
                  {isTarget && " · Jumped here"}
                </span>
                {mode === "pdf" && c.page && onRequestComment && (
                  <button
                    type="button"
                    className="link-btn"
                    style={{ fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 4 }}
                    onClick={() => {
                      const sel = window.getSelection()?.toString()?.trim();
                      onRequestComment({
                        kind: "page",
                        page: c.page!,
                        ...(sel ? { quote: sel.slice(0, 400) } : { quote: c.text.slice(0, 180) }),
                      });
                    }}
                  >
                    <MessageSquarePlus size={11} />
                    Comment on Page {c.page}
                  </button>
                )}
              </div>
              <div style={{ whiteSpace: "pre-wrap", fontSize: 13, lineHeight: 1.55 }}>
                {activeHighlight ? <WithQuote text={c.text} quote={activeHighlight} /> : c.text}
              </div>
            </div>
          );
        })
      )}

      {/* Load more */}
      {win?.has_after && (
        <div style={{ display: "flex", justifyContent: "center" }}>
          <Button size="sm" variant="outline" disabled={loadingMore !== null} onClick={() => void loadMore()}>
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
