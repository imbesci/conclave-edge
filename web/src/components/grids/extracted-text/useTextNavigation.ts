import { gridsApi } from "@/lib/grids/grids-api";
import { type FileTextWindow, type FileTextChunk } from "@/lib/grids/grid-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { WINDOW_LIMIT } from "./extracted-text-constants";
import { useTextFind } from "./useTextFind";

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
  textFind: ReturnType<typeof useTextFind>;
};
export function useTextNavigation({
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
}: UseTextNavigationOptions): {
  retrying: boolean;
  handleJumpPage: (e: React.FormEvent) => void;
  handleFind: (e: React.FormEvent) => void;
  jumpToMatch: (idx: number) => void;
  loadingMore: "after" | "before" | null;
  loadEdge: (dir: "before" | "after") => Promise<void>;
  handleReadAgain: () => Promise<void>;
} {
  const { activeFind, setActiveFind, setMatchIdx, movedRef } = textFind;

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
