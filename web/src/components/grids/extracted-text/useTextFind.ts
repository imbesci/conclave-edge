import { gridsApi } from "@/lib/grids/grids-api";
import { type FileTextWindow, type FileTextChunk } from "@/lib/grids/grid-types";
import { findQuote } from "@/lib/citations/quote";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import {
  type Dispatch,
  type SetStateAction,
  type RefObject,
  useState,
  useRef,
  useEffect,
  useMemo,
} from "react";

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
type UseFindMatchesOptions = {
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

function useFindMatches({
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
}: UseFindMatchesOptions) {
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
  return { activeFind, setActiveFind, matchIdx, setMatchIdx, movedRef, activeHighlight, targetChunkId };
}

export function useTextFind({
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
  const { activeFind, setActiveFind, matchIdx, setMatchIdx, movedRef, activeHighlight, targetChunkId } =
    useFindMatches({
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
