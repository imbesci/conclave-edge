import { type Dispatch, type SetStateAction, useCallback, useMemo, useRef, useState } from "react";

import { gridsApi } from "@/lib/grids/grids-api";
import { type FileTextChunk, type FileTextWindow } from "@/lib/grids/grid-types";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { WINDOW_LIMIT } from "./extracted-text-constants";
import { useTextFind } from "./useTextFind";
import { useTextNavigation } from "./useTextNavigation";
import { ExtractedTextBody } from "./ExtractedTextBody";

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
  const textFind = useTextFind({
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

  const textNavigation = useTextNavigation({
    spaceId,
    artifactId,
    win,
    setWin,
    chunks,
    setChunks,
    loadWindow,
    pageInput,
    findInput,
    textFind,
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
      textFind={textFind}
      textNavigation={textNavigation}
      maxPage={maxPage}
    />
  );
}
