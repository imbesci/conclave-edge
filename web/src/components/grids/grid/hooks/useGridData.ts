import { live, api } from "@/lib/api";
import { gridsApi } from "@/lib/grids/grids-api";
import { type GridDetail, type GridRow, type GridProgress } from "@/lib/grids/grid-types";
import { ApiError } from "@/lib/http/request";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import {
  type RefObject,
  type Dispatch,
  type SetStateAction,
  useRef,
  useCallback,
  useState,
  useEffect,
} from "react";

type UseGridLoadingOptions = {
  gridId: string;
  signInCount: number;
  onAuthExpiredRef: RefObject<(() => void) | undefined>;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  refreshingRef: RefObject<boolean>;
  fullLoadsRef: RefObject<number>;
  missedRef: RefObject<boolean>;
  refreshRef: RefObject<() => void>;
  catchUp: () => void;
  grid: GridDetail | null;
  setGrid: Dispatch<SetStateAction<GridDetail | null>>;
  setRows: Dispatch<SetStateAction<GridRow[]>>;
  setProgress: Dispatch<SetStateAction<GridProgress>>;
};

type UseGridRefreshOptions = {
  options: UseGridLoadingOptions;
  setLoading: Dispatch<SetStateAction<boolean>>;
  accessLost: boolean;
  setAccessLost: Dispatch<SetStateAction<boolean>>;
  cursorRef: RefObject<string | null>;
  keysRef: RefObject<{ rowsKey: string; colsKey: string }>;
  loadFull: () => Promise<void>;
};

function useGridRefresh({
  options,
  setLoading,
  accessLost,
  setAccessLost,
  cursorRef,
  keysRef,
  loadFull,
}: UseGridRefreshOptions) {
  const {
    gridId,
    signInCount,
    onAuthExpiredRef,
    setSelected,
    refreshingRef,
    fullLoadsRef,
    missedRef,
    refreshRef,
    catchUp,
    grid,
    setRows,
    setProgress,
  } = options;
  const refreshChanges = useCallback(async () => {
    if (refreshingRef.current || fullLoadsRef.current > 0) {
      missedRef.current = true;
      return;
    }
    if (!cursorRef.current) return;
    refreshingRef.current = true;
    try {
      const delta = await gridsApi.getRows(gridId, { since: cursorRef.current });
      if (delta.rows_key !== keysRef.current.rowsKey || delta.columns_key !== keysRef.current.colsKey) {
        await loadFull();
        return;
      }
      cursorRef.current = delta.cursor;
      setProgress(delta.progress);
      if (delta.rows.length > 0) {
        const byId = new Map(delta.rows.map((r) => [r.row_id, r]));
        setRows((prev) => prev.map((r) => byId.get(r.row_id) ?? r));
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) setAccessLost(true);
    } finally {
      refreshingRef.current = false;
      catchUp();
    }
  }, [gridId, loadFull, catchUp]);
  refreshRef.current = () => void refreshChanges();
  useEffect(() => {
    setLoading(true);
    setSelected(null);
    void loadFull();
  }, [loadFull]);
  const probeTimesRef = useRef<number[]>([]);
  const signInSeenRef = useRef(signInCount);
  useEffect(() => {
    if (!grid?.space_id || accessLost) return;
    const handle = live(grid.space_id, (u) => {
      if (u.closedCode === 4403 || u.closedCode === 4404) return void setAccessLost(true);
      if (u.closedCode === 4401) {
        const now = Date.now();
        probeTimesRef.current = probeTimesRef.current.filter((t) => now - t < 10000);
        if (probeTimesRef.current.length >= 2) return void onAuthExpiredRef.current?.();
        probeTimesRef.current.push(now);
        void api
          .me()
          .then(() => handle.reconnect())
          .catch(() => onAuthExpiredRef.current?.());
        return;
      }
      if (u.reconnected) return void loadFull();
      if (u.space_event?.kind === "grid" || u.space_event?.kind === "file_text") void refreshChanges();
    });
    if (signInSeenRef.current !== signInCount) {
      signInSeenRef.current = signInCount;
      void loadFull();
    }
    return () => handle.close();
  }, [grid?.space_id, accessLost, loadFull, refreshChanges, signInCount]);
  return refreshChanges;
}

function useGridLoading(options: UseGridLoadingOptions) {
  const { gridId, fullLoadsRef, catchUp, setGrid, setRows, setProgress } = options;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessLost, setAccessLost] = useState(false);
  const cursorRef = useRef<string | null>(null);
  const keysRef = useRef({ rowsKey: "", colsKey: "" });
  const loadFull = useCallback(async () => {
    fullLoadsRef.current += 1;
    try {
      const [g, rPage] = await Promise.all([gridsApi.getGrid(gridId), gridsApi.loadAllRows(gridId)]);
      setGrid(g);
      setRows(rPage.rows);
      setProgress(rPage.progress);
      cursorRef.current = rPage.cursor;
      keysRef.current = { rowsKey: rPage.rows_key, colsKey: rPage.columns_key };
      setError(null);
      setAccessLost(false);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) setAccessLost(true);
      else setError((err as Error).message || "Could not load this review grid.");
    } finally {
      setLoading(false);
      fullLoadsRef.current -= 1;
      catchUp();
    }
  }, [gridId, catchUp]);
  const refreshChanges = useGridRefresh({
    options,
    setLoading,
    accessLost,
    setAccessLost,
    cursorRef,
    keysRef,
    loadFull,
  });

  return { loading, error, accessLost, loadFull, refreshChanges };
}

export function useGridData(
  gridId: string,
  signInCount: number,
  onAuthExpiredRef: RefObject<(() => void) | undefined>,
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>,
) {
  const refreshingRef = useRef(false);
  const fullLoadsRef = useRef(0);
  const missedRef = useRef(false);
  const refreshRef = useRef<() => void>(() => undefined);
  const catchUp = useCallback(() => {
    if (!missedRef.current || refreshingRef.current || fullLoadsRef.current > 0) return;
    missedRef.current = false;
    refreshRef.current();
  }, []);
  const [grid, setGrid] = useState<GridDetail | null>(null);
  const [rows, setRows] = useState<GridRow[]>([]);
  const [progress, setProgress] = useState<GridProgress>({
    files: 0,
    files_done: 0,
    files_failed: 0,
    open: 0,
    answered: 0,
    flagged: 0,
  });
  const { loading, error, accessLost, loadFull, refreshChanges } = useGridLoading({
    gridId,
    signInCount,
    onAuthExpiredRef,
    setSelected,
    refreshingRef,
    fullLoadsRef,
    missedRef,
    refreshRef,
    catchUp,
    grid,
    setGrid,
    setRows,
    setProgress,
  });
  const isActive =
    progress.open > 0 || rows.some((r) => r.text_state === "waiting" || r.text_state === "reading");
  useEffect(() => {
    if (!grid || !isActive || accessLost) return;
    return startVisibleInterval(() => void refreshChanges(), 4000);
  }, [grid, isActive, accessLost, refreshChanges]);
  return { grid, setGrid, rows, setRows, progress, loading, error, accessLost, loadFull, refreshChanges };
}
