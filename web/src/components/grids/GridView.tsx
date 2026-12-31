import { useVirtualizer, type VirtualItem } from "@tanstack/react-virtual";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FilePlus,
  FileText,
  Flag,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  type Dispatch,
  type Key,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { MatrixLoader, ThinkingState } from "@/components/affectui/thinking-state";
import { startVisibleInterval } from "@/lib/visibility-poll";
import { api, ApiError, live } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import type { FeatureViewProps } from "@/lib/features";
import { type ValueFilter, valueFilter } from "@/lib/grid-filter";
import { checkedCount, describeCellProof, needsCheck, nextInFile } from "@/lib/grid-review";
import {
  gridsApi,
  type GridCellBrief,
  type GridColumn,
  type GridDetail,
  type GridProgress,
  type GridQuestion,
  type GridRow,
  type QuestionSet,
} from "@/lib/grids";
import { cn } from "@/lib/utils";
import { Menu, MenuItem } from "../ui/Menu";
import { Button } from "../ui/primitives";
import { closeEvidencePanel, useOpenEvidence } from "../viewers/EvidenceViewer";
import { BulkUploader } from "./BulkUploader";
import { CellInspector } from "./CellInspector";
import { GridReview, type ReviewPlace } from "./GridReview";
import { emptyQuestion, SingleQuestionForm } from "./QuestionEditor";
import { RoomFilePicker } from "./RoomFilePicker";
import { CONF_DOT, GRID_INPUT, GridDialog, ProgressBar } from "./ui";
import type { AppRoute } from "@/lib/router";

const HEADER_HEIGHT = 44;
const ROW_HEIGHT = 48;
const COL_WIDTH = 196;
const FIRST_COL_WIDTH = 250;
const ROW_OVERSCAN = 8;
const COL_OVERSCAN = 3;

type QuickFilter = "all" | "unchecked" | "flagged" | "unanswered" | "failed";
type SortState = { key: "file" | string; dir: "asc" | "desc" } | null;

const SOURCE_CHIP =
  "border-0 bg-transparent p-0 text-[11px] text-[var(--accent-ink)] cursor-pointer truncate max-w-[96px] hover:underline";

function cellProof(cell: GridCellBrief) {
  return describeCellProof({
    checkedByPerson: cell.checked_by_person,
    flag: cell.flag,
    flagReason: cell.flag_reason,
    error: cell.error,
    state: cell.state,
    confidence: cell.confidence ?? null,
    stated: cell.stated ?? null,
    hasAnswer: cell.stated !== undefined,
    checkFailed: Boolean(cell.check_failed),
  });
}

function compareCells(
  a: GridCellBrief | undefined,
  b: GridCellBrief | undefined,
  col: GridColumn,
  dir: 1 | -1,
): number {
  const aHas = a?.stated === true;
  const bHas = b?.stated === true;
  if (aHas !== bHas) return aHas ? -1 : 1;
  if (!aHas) return 0;
  if (col.answer_type === "number" && typeof a?.value === "number" && typeof b?.value === "number")
    return (a.value - b.value) * dir;
  if (col.answer_type === "date" && typeof a?.value === "string" && typeof b?.value === "string")
    return a.value.localeCompare(b.value) * dir;
  if (col.answer_type === "yes_no" && typeof a?.value === "boolean" && typeof b?.value === "boolean")
    return (Number(a.value) - Number(b.value)) * dir;
  return String(a?.text ?? "").localeCompare(String(b?.text ?? "")) * dir;
}

function GridShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grids-page h-full flex flex-col min-h-0 overflow-hidden bg-[var(--bg)]">
      <div className="grids-scroll flex-1 overflow-y-auto px-7 pt-6 pb-10 max-[680px]:px-3 max-[680px]:pt-3.5 max-[680px]:pb-8">
        <div className="max-w-[1120px] mx-auto flex flex-col gap-[18px]">{children}</div>
      </div>
    </div>
  );
}

function GridDataCell({
  row,
  col,
  left,
  isSelected,
  onSelect,
  onReview,
}: {
  row: GridRow;
  col: GridColumn;
  left: number;
  isSelected: boolean;
  onSelect: () => void;
  onReview: () => void;
}) {
  const cell = row.cells[col.column_id];
  const isCheckFlag = cell?.flag === "check" || Boolean(cell?.check_failed);
  const isFlagged = Boolean(cell?.flag) && !isCheckFlag;
  const proof = cell ? cellProof(cell) : null;
  const tip = proof?.tip ?? "";

  return (
    <div
      role="gridcell"
      aria-selected={isSelected}
      className={cn(
        "grid-data-cell absolute top-0 h-[47px] px-2.5 py-[5px] border-r border-[var(--line)] flex flex-col justify-center gap-0.5 cursor-pointer overflow-hidden select-none bg-transparent hover:bg-[var(--hover)]",
        isFlagged && "bg-[var(--warn-bg)]",
        isCheckFlag && "bg-[var(--alert-bg)]",
        isSelected && "outline-2 outline-[var(--brand-accent)] -outline-offset-2 bg-[var(--accent-bg)] z-[5]",
      )}
      style={{ left, width: COL_WIDTH }}
      title={cell?.flag_reason || cell?.error || cell?.text || tip}
      onClick={onSelect}
    >
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        {cell?.stated !== undefined ? (
          <span
            className={cn(
              "text-[12.5px] truncate min-w-0 flex-1",
              cell.stated === false ? "text-[var(--muted-text)] italic" : "text-[var(--text)]",
              col.answer_type === "number" && cell.stated && "tabular-nums font-medium",
            )}
          >
            {cell.text}
          </span>
        ) : cell?.state === "running" ? (
          <span className="text-[12.5px] text-[var(--muted-text)] italic truncate min-w-0 flex-1 inline-flex items-center gap-1">
            <Loader2 size={11} className="animate-spin" /> Reading…
          </span>
        ) : cell?.state === "failed" ? (
          <span className="text-[11.5px] text-[var(--alert-ink)] truncate min-w-0 flex-1">
            {cell.error || "Failed"}
          </span>
        ) : (
          <span className="text-[12.5px] text-[var(--muted-text)] italic truncate min-w-0 flex-1">
            {cell?.state === "queued" ? "Queued" : cell?.state === "cancelled" ? "Stopped" : "—"}
          </span>
        )}
        {cell?.flag && (
          <Flag
            size={11}
            role="img"
            className={cn("shrink-0", isCheckFlag ? "text-[var(--alert-ink)]" : "text-[var(--warn-ink)]")}
            aria-label={cell.flag_reason || "Flagged"}
          />
        )}
      </div>

      {cell && (cell.where || proof?.shortLabel) && (
        <div className="flex items-center justify-between gap-1.5 min-w-0 text-[11px] text-[var(--muted-text)]">
          <span className="inline-flex items-center gap-1 min-w-0" title={tip}>
            {cell.checked_by_person ? (
              <Check size={11} className="text-[var(--ok)] shrink-0" />
            ) : proof && proof.tone !== "pending" ? (
              <span
                className={cn("w-[7px] h-[7px] rounded-full shrink-0 inline-block", CONF_DOT[proof.tone])}
              />
            ) : null}
            <span
              className={cn(
                "truncate",
                proof?.tone === "alert" && "text-[var(--alert-ink)] font-medium",
                proof?.tone === "warn" && "text-[var(--warn-ink)] font-medium",
              )}
            >
              {proof?.shortLabel ?? ""}
            </span>
          </span>
          {cell.where && (
            <button
              type="button"
              className={SOURCE_CHIP}
              title={`Check it in the document, ${cell.where}`}
              onClick={(e) => {
                e.stopPropagation();
                onReview();
              }}
            >
              {cell.where}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type PhoneRowCardProps = {
  grid: GridDetail;
  columns: GridColumn[];
  onSelect: (p: { rowId: string; columnId: string }) => void;
  onReview: (p: ReviewPlace) => void;
  onOpenFile: (row: GridRow) => void;
  onRerunRow: (rowId: string) => void;
  phoneRow: GridRow;
};

function PhoneRowCard({
  grid,
  columns,
  onSelect,
  onReview,
  onOpenFile,
  onRerunRow,
  phoneRow,
}: PhoneRowCardProps) {
  return (
    <>
      <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
        <span className="lbl">
          {phoneRow.kind.toUpperCase()}
          {phoneRow.page_count ? ` · ${phoneRow.page_count} pages` : ""}
        </span>
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" onClick={() => onOpenFile(phoneRow)}>
            <FileText size={12} /> Open file
          </Button>
          {grid.can_ask && (
            <Button size="sm" variant="ghost" onClick={() => onRerunRow(phoneRow.row_id)}>
              <RefreshCw size={12} /> Rerun
            </Button>
          )}
        </div>
      </div>

      {columns.map((col) => {
        const cell = phoneRow.cells[col.column_id];
        const proof = cell ? cellProof(cell) : null;
        const isAlertCard = cell?.flag === "check" || Boolean(cell?.check_failed);
        const isWarnCard = Boolean(cell?.flag) && !isAlertCard;
        return (
          <div
            key={col.column_id}
            className={cn(
              "px-3 py-2.5 rounded-[10px] border flex flex-col gap-[5px] w-full",
              isAlertCard
                ? "border-[var(--alert-line)] bg-[var(--alert-bg)]"
                : isWarnCard
                  ? "border-[var(--warn-line)] bg-[var(--warn-bg)]"
                  : "border-[var(--line)] bg-[var(--card)]",
            )}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <button
                type="button"
                className="inline-flex items-center gap-2 min-w-0 min-h-[28px] flex-1 p-0 border-0 bg-transparent text-left cursor-pointer font-[inherit]"
                onClick={() => onSelect({ rowId: phoneRow.row_id, columnId: col.column_id })}
              >
                <span className="lbl font-semibold">{col.title}</span>
                {proof?.shortLabel && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted-text)] shrink-0">
                    {cell?.checked_by_person ? (
                      <Check size={11} className="text-[var(--ok)]" />
                    ) : proof.tone !== "pending" ? (
                      <span
                        className={cn(
                          "w-[7px] h-[7px] rounded-full shrink-0 inline-block",
                          CONF_DOT[proof.tone],
                        )}
                      />
                    ) : null}
                    <span
                      className={cn(
                        proof.tone === "alert" && "text-[var(--alert-ink)] font-medium",
                        proof.tone === "warn" && "text-[var(--warn-ink)] font-medium",
                      )}
                    >
                      {proof.shortLabel}
                    </span>
                  </span>
                )}
              </button>
              {cell?.where && (
                <button
                  type="button"
                  className={cn(
                    SOURCE_CHIP,
                    "min-h-[28px] min-w-[32px] px-2 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] inline-flex items-center justify-center",
                  )}
                  title={`Check it in the document, ${cell.where}`}
                  onClick={() => onReview({ rowId: phoneRow.row_id, columnId: col.column_id })}
                >
                  {cell.where}
                </button>
              )}
            </div>
            <button
              type="button"
              className="flex flex-col justify-center gap-1 w-full min-h-[28px] py-0.5 border-0 bg-transparent text-left cursor-pointer font-[inherit]"
              onClick={() => onSelect({ rowId: phoneRow.row_id, columnId: col.column_id })}
            >
              <div
                className={cn(
                  "text-sm font-medium [overflow-wrap:anywhere]",
                  cell?.stated === false ? "text-[var(--muted-text)] italic" : "text-[var(--text)]",
                )}
              >
                {cell?.text ||
                  (cell?.state === "running"
                    ? "Reading…"
                    : cell?.state === "queued"
                      ? "Queued"
                      : cell?.error || "—")}
              </div>
              {cell?.flag_reason && (
                <div
                  className={cn(
                    "text-xs",
                    isAlertCard ? "text-[var(--alert-ink)]" : "text-[var(--warn-ink)]",
                  )}
                >
                  {cell.flag_reason}
                </div>
              )}
            </button>
          </div>
        );
      })}
    </>
  );
}

function GridPhoneView({
  grid,
  filteredRows,
  columns,
  phoneRowIdx,
  onPhoneRowIdx,
  onSelect,
  onReview,
  onOpenFile,
  onRerunRow,
}: {
  grid: GridDetail;
  filteredRows: GridRow[];
  columns: GridColumn[];
  phoneRowIdx: number;
  onPhoneRowIdx: (idx: number) => void;
  onSelect: (p: { rowId: string; columnId: string }) => void;
  onReview: (p: ReviewPlace) => void;
  onOpenFile: (row: GridRow) => void;
  onRerunRow: (rowId: string) => void;
}) {
  const phoneRow = filteredRows[phoneRowIdx];
  return (
    <div
      className="hidden max-[680px]:flex flex-1 min-h-0 overflow-y-auto p-3 flex-col gap-2.5"
      data-testid="grid-phone-view"
    >
      {filteredRows.length === 0 ? (
        <div className="lbl p-3">No files match the current filter.</div>
      ) : (
        <>
          <div className="flex items-center gap-1.5">
            <Button
              size="icon"
              variant="outline"
              aria-label="Previous file"
              disabled={phoneRowIdx <= 0}
              onClick={() => onPhoneRowIdx(Math.max(0, phoneRowIdx - 1))}
            >
              <ChevronLeft size={15} />
            </Button>
            <select
              className="grids-select flex-1 min-w-0 !max-w-none"
              aria-label="Choose file"
              value={phoneRowIdx}
              onChange={(e) => onPhoneRowIdx(Number(e.target.value))}
            >
              {filteredRows.map((r, i) => (
                <option key={r.row_id} value={i}>
                  {i + 1}/{filteredRows.length} · {r.name}
                </option>
              ))}
            </select>
            <Button
              size="icon"
              variant="outline"
              aria-label="Next file"
              disabled={phoneRowIdx >= filteredRows.length - 1}
              onClick={() => onPhoneRowIdx(Math.min(filteredRows.length - 1, phoneRowIdx + 1))}
            >
              <ChevronRight size={15} />
            </Button>
          </div>

          {phoneRow && (
            <PhoneRowCard
              grid={grid}
              columns={columns}
              onSelect={onSelect}
              onReview={onReview}
              onOpenFile={onOpenFile}
              onRerunRow={onRerunRow}
              phoneRow={phoneRow}
            />
          )}
        </>
      )}
    </div>
  );
}

function useGridData(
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
        probeTimesRef.current = probeTimesRef.current.filter((t) => now - t < 10_000);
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
  const isActive =
    progress.open > 0 || rows.some((r) => r.text_state === "waiting" || r.text_state === "reading");
  useEffect(() => {
    if (!grid || !isActive || accessLost) return;
    return startVisibleInterval(() => void refreshChanges(), 4000);
  }, [grid, isActive, accessLost, refreshChanges]);
  return { grid, setGrid, rows, setRows, progress, loading, error, accessLost, loadFull, refreshChanges };
}

function useColumnMenu() {
  const [colMenu, setColMenu] = useState<{ col: GridColumn; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!colMenu) return;
    const onDoc = () => setColMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setColMenu(null);
    };
    window.addEventListener("click", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [colMenu]);
  return { colMenu, setColMenu };
}

type UseFilteredRowsOptions = {
  rows: GridRow[];
  columns: GridColumn[];
  filterCol: GridColumn | undefined;
  valueTest: ValueFilter | null;
  fileQuery: string;
  quickFilter: QuickFilter;
  sort: SortState;
};

function useFilteredRows({
  rows,
  columns,
  filterCol,
  valueTest,
  fileQuery,
  quickFilter,
  sort,
}: UseFilteredRowsOptions) {
  const filteredRows = useMemo(() => {
    const fq = fileQuery.trim().toLowerCase();
    let list = rows.filter((r) => {
      if (fq && !r.name.toLowerCase().includes(fq)) return false;
      const cells = Object.values(r.cells);
      if (quickFilter === "unchecked" && !columns.some((c) => needsCheck(r, c.column_id))) return false;
      if (quickFilter === "flagged" && !cells.some((c) => Boolean(c.flag))) return false;
      if (
        quickFilter === "unanswered" &&
        !columns.some((col) => {
          const c = r.cells[col.column_id];
          return !c || c.stated === false || c.state !== "answered";
        })
      )
        return false;
      if (
        quickFilter === "failed" &&
        r.text_state !== "failed" &&
        r.text_state !== "no_text" &&
        !cells.some((c) => c.state === "failed" || Boolean(c.error))
      )
        return false;
      if (filterCol && valueTest && !valueTest.test(r.cells[filterCol.column_id])) return false;
      return true;
    });
    if (sort) {
      const dir: 1 | -1 = sort.dir === "asc" ? 1 : -1;
      list = [...list];
      if (sort.key === "file") list.sort((a, b) => a.name.localeCompare(b.name) * dir);
      else {
        const col = columns.find((c) => c.column_id === sort.key);
        if (col) list.sort((a, b) => compareCells(a.cells[col.column_id], b.cells[col.column_id], col, dir));
      }
    }
    return list;
  }, [rows, columns, fileQuery, quickFilter, filterCol, valueTest, sort]);
  return filteredRows;
}

type UseGridTableOptions = {
  reviewing: boolean;
  review: (place?: ReviewPlace | null) => void;
  selected: { rowId: string; columnId: string } | null;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  rows: GridRow[];
  columns: GridColumn[];
  setSort: Dispatch<SetStateAction<SortState>>;
  filteredRows: GridRow[];
};

function useGridTable({
  reviewing,
  review,
  selected,
  setSelected,
  rows,
  columns,
  setSort,
  filteredRows,
}: UseGridTableOptions) {
  const reviewIdsRef = useRef<string[] | null>(null);
  if (!reviewing) reviewIdsRef.current = null;
  else if (!reviewIdsRef.current && rows.length)
    reviewIdsRef.current = (filteredRows.length ? filteredRows : rows).map((r) => r.row_id);
  const reviewRows = useMemo(() => {
    const byId = new Map(rows.map((r) => [r.row_id, r]));
    const kept = (reviewIdsRef.current ?? []).flatMap((id) => byId.get(id) ?? []);
    return kept.length ? kept : rows;
  }, [rows, reviewing]);
  const [phoneRowIdx, setPhoneRowIdx] = useState(0);
  useEffect(() => {
    if (phoneRowIdx >= filteredRows.length && filteredRows.length > 0)
      setPhoneRowIdx(filteredRows.length - 1);
  }, [filteredRows.length, phoneRowIdx]);
  const [viewportEl, setViewportEl] = useState<HTMLDivElement | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: filteredRows.length,
    getScrollElement: () => viewportEl,
    estimateSize: () => ROW_HEIGHT,
    overscan: ROW_OVERSCAN,
    paddingStart: HEADER_HEIGHT,
    scrollPaddingStart: HEADER_HEIGHT,
    initialRect: { width: 1000, height: 600 },
  });
  const colVirtualizer = useVirtualizer({
    horizontal: true,
    count: columns.length,
    getScrollElement: () => viewportEl,
    estimateSize: () => COL_WIDTH,
    overscan: COL_OVERSCAN,
    paddingStart: FIRST_COL_WIDTH,
    scrollPaddingStart: FIRST_COL_WIDTH,
    initialRect: { width: 1000, height: 600 },
  });
  const virtualRows = rowVirtualizer.getVirtualItems();
  const virtualCols = colVirtualizer.getVirtualItems();
  const totalHeight = Math.max(rowVirtualizer.getTotalSize(), 240);
  const totalWidth = colVirtualizer.getTotalSize();
  const handleGridKeyDown = (e: React.KeyboardEvent) => {
    if (!filteredRows.length || !columns.length) return;
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    )
      return;
    if (e.key === "Escape") {
      if (selected) {
        e.preventDefault();
        setSelected(null);
      }
      return;
    }
    if (e.key === "Enter") {
      if (selected && !(e.target instanceof Element && e.target.closest("button"))) {
        e.preventDefault();
        review(selected);
      }
      return;
    }
    const navKeys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"];
    if (!navKeys.includes(e.key)) return;
    e.preventDefault();
    let rIdx = Math.max(0, selected ? filteredRows.findIndex((r) => r.row_id === selected.rowId) : 0);
    let cIdx = Math.max(0, selected ? columns.findIndex((c) => c.column_id === selected.columnId) : 0);
    if (selected) {
      if (e.key === "ArrowUp") rIdx = Math.max(0, rIdx - 1);
      else if (e.key === "ArrowDown") rIdx = Math.min(filteredRows.length - 1, rIdx + 1);
      else if (e.key === "ArrowLeft") cIdx = Math.max(0, cIdx - 1);
      else if (e.key === "ArrowRight") cIdx = Math.min(columns.length - 1, cIdx + 1);
      else if (e.key === "Home") cIdx = 0;
      else if (e.key === "End") cIdx = columns.length - 1;
      else if (e.key === "PageUp") rIdx = Math.max(0, rIdx - 10);
      else if (e.key === "PageDown") rIdx = Math.min(filteredRows.length - 1, rIdx + 10);
    }
    const nextRow = filteredRows[rIdx];
    const nextCol = columns[cIdx];
    if (nextRow && nextCol) {
      setSelected({ rowId: nextRow.row_id, columnId: nextCol.column_id });
      rowVirtualizer.scrollToIndex(rIdx, { align: "auto" });
      colVirtualizer.scrollToIndex(cIdx, { align: "auto" });
    }
  };
  const toggleSort = (key: "file" | string) =>
    setSort((prev) =>
      !prev || prev.key !== key ? { key, dir: "asc" } : prev.dir === "asc" ? { key, dir: "desc" } : null,
    );
  return {
    reviewRows,
    phoneRowIdx,
    setPhoneRowIdx,
    setViewportEl,
    virtualRows,
    virtualCols,
    totalHeight,
    totalWidth,
    handleGridKeyDown,
    toggleSort,
  };
}

type UseGridActionsOptions = {
  gridId: string;
  gridData: ReturnType<typeof useGridData>;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  renameVal: string;
};

function useGridActions({ gridId, gridData, setRenaming, renameVal }: UseGridActionsOptions) {
  const { grid, setGrid, refreshChanges } = gridData;

  const renameDoneRef = useRef(false);
  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (renameDoneRef.current) return;
    renameDoneRef.current = true;
    const trimmed = renameVal.trim();
    setRenaming(false);
    if (!grid || !trimmed || trimmed === grid.title) return;
    try {
      await gridsApi.renameGrid(gridId, trimmed);
      setGrid((prev) => (prev ? { ...prev, title: trimmed } : prev));
    } catch (err) {
      toast.error((err as Error).message || "Could not rename grid");
    }
  };
  const handleAskAgain = async (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => {
    try {
      const res = await gridsApi.askAgain(gridId, opts);
      if (res.corrected_kept > 0 && !opts.replace_corrections) {
        if (res.asked === 0) {
          const replace = await confirmDialog({
            title: `Replace ${res.corrected_kept} correction${res.corrected_kept === 1 ? "" : "s"}?`,
            body: `${res.corrected_kept} cell${res.corrected_kept === 1 ? " was" : "s were"} corrected by a person. The agent's new answers will take their place.`,
            confirm: "Ask again",
            danger: true,
          });
          if (replace) return await handleAskAgain({ ...opts, replace_corrections: true });
        } else {
          toast.info(
            `Queued ${res.asked} cell${res.asked === 1 ? "" : "s"}. Kept ${res.corrected_kept} corrected cell${res.corrected_kept === 1 ? "" : "s"} unchanged.`,
          );
        }
      } else if (res.asked > 0) {
        toast.success(`Queued ${res.asked} cell${res.asked === 1 ? "" : "s"} to be answered`);
      } else {
        toast.info("No matching cells to ask right now.");
      }
      await refreshChanges();
    } catch (err) {
      toast.error((err as Error).message || "Could not ask questions again");
    }
  };
  const handleStop = async () => {
    try {
      const res = await gridsApi.stopWork(gridId);
      toast.success(res.stopped ? `Stopped ${res.stopped} pending cells` : "Stopped");
      await refreshChanges();
    } catch (err) {
      toast.error((err as Error).message || "Could not stop work");
    }
  };
  const [exporting, setExporting] = useState(false);
  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await gridsApi.exportExcel(gridId, true);
      if (res.saved) {
        toast.success(`Downloaded ${res.filename} and saved a copy in ${grid?.space_name}`);
      } else {
        toast.success(
          res.saveReason ? `Downloaded ${res.filename}. ${res.saveReason}` : `Downloaded ${res.filename}`,
        );
        if (res.saveReason)
          setGrid((prev) =>
            prev ? { ...prev, can_save_export: false, export_save_reason: res.saveReason } : prev,
          );
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not export to Excel");
    } finally {
      setExporting(false);
    }
  };
  return { renameDoneRef, handleRename, handleAskAgain, handleStop, exporting, handleExport };
}

type UseGridEditsOptions = {
  gridId: string;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  editCol: { columnId: string; draft: GridQuestion } | null;
  setEditCol: Dispatch<SetStateAction<{ columnId: string; draft: GridQuestion } | null>>;
  grid: GridDetail | null;
  loadFull: () => Promise<void>;
  columns: GridColumn[];
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  pickedArtifacts: string[];
};

function useGridEdits({
  gridId,
  setAddFilesOpen,
  setAddColOpen,
  editCol,
  setEditCol,
  grid,
  loadFull,
  columns,
  handleAskAgain,
  pickedArtifacts,
}: UseGridEditsOptions) {
  const [addingFiles, setAddingFiles] = useState(false);
  const handleConfirmAddFiles = async () => {
    if (!pickedArtifacts.length || addingFiles) return;
    setAddingFiles(true);
    try {
      const res = await gridsApi.addRows(gridId, pickedArtifacts);
      setAddFilesOpen(false);
      toast.success(`Added ${res.added} file${res.added === 1 ? "" : "s"} to the grid`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not add files");
    } finally {
      setAddingFiles(false);
    }
  };
  const [newColDraft, setNewColDraft] = useState<GridQuestion>(emptyQuestion);
  const [addingCol, setAddingCol] = useState(false);
  const handleAddSingleCol = async () => {
    if (addingCol || !newColDraft.title.trim() || !newColDraft.question.trim()) return;
    setAddingCol(true);
    try {
      await gridsApi.addColumns(gridId, [
        { ...newColDraft, title: newColDraft.title.trim(), question: newColDraft.question.trim() },
      ]);
      setAddColOpen(false);
      toast.success(`Added question “${newColDraft.title.trim()}”`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not add question");
    } finally {
      setAddingCol(false);
    }
  };
  const handleAddSetCols = async (s: QuestionSet) => {
    if (addingCol) return;
    const existing = new Set(columns.map((c) => c.title.toLowerCase()));
    const fresh = s.questions.filter((q) => !existing.has(q.title.toLowerCase()));
    if (!fresh.length) return void toast.info("All questions in that set are already in this grid.");
    setAddingCol(true);
    try {
      await gridsApi.addColumns(gridId, fresh, s.starter ? [] : [s.set_id]);
      setAddColOpen(false);
      toast.success(`Added ${fresh.length} question${fresh.length === 1 ? "" : "s"} from “${s.name}”`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not add questions");
    } finally {
      setAddingCol(false);
    }
  };
  const [savingCol, setSavingCol] = useState(false);
  const handleSaveEditCol = async () => {
    if (!editCol || savingCol) return;
    setSavingCol(true);
    try {
      const res = await gridsApi.patchColumn(gridId, editCol.columnId, editCol.draft);
      setEditCol(null);
      await loadFull();
      if (res.should_ask_again && grid?.can_ask) {
        if (
          await confirmDialog({
            title: "Ask this question again?",
            body: "The wording changed. The agent will answer it again for every file.",
            confirm: "Ask again",
          })
        ) {
          await handleAskAgain({ column_ids: [editCol.columnId] });
        }
      } else {
        toast.success("Question updated");
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not update question");
    } finally {
      setSavingCol(false);
    }
  };
  const handleMoveCol = async (colId: string, delta: -1 | 1) => {
    const ids = columns.map((c) => c.column_id);
    const idx = ids.indexOf(colId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ids.length) return;
    [ids[idx], ids[nextIdx]] = [ids[nextIdx]!, ids[idx]!];
    try {
      await gridsApi.orderColumns(gridId, ids);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not move column");
    }
  };
  return {
    addingFiles,
    handleConfirmAddFiles,
    newColDraft,
    setNewColDraft,
    addingCol,
    handleAddSingleCol,
    handleAddSetCols,
    savingCol,
    handleSaveEditCol,
    handleMoveCol,
  };
}

type UseGridRemovalsOptions = {
  gridId: string;
  selected: { rowId: string; columnId: string } | null;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  setSaveSetOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail | null;
  loadFull: () => Promise<void>;
  columns: GridColumn[];
};

function useGridRemovals({
  gridId,
  selected,
  setSelected,
  setSaveSetOpen,
  grid,
  loadFull,
  columns,
}: UseGridRemovalsOptions) {
  const handleRemoveCol = async (col: GridColumn) => {
    if (
      !(await confirmDialog({
        title: `Remove column “${col.title}”?`,
        body: "All its answers are removed from this grid too.",
        confirm: "Remove",
        danger: true,
      }))
    )
      return;
    try {
      await gridsApi.removeColumn(gridId, col.column_id);
      if (selected?.columnId === col.column_id) setSelected(null);
      toast.success(`Removed “${col.title}”`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove column");
    }
  };
  const handleRemoveRow = async (row: GridRow) => {
    if (
      !(await confirmDialog({
        title: `Remove “${row.name}” from this grid?`,
        body: "The file itself stays in the room.",
        confirm: "Remove",
        danger: true,
      }))
    )
      return;
    try {
      await gridsApi.removeRow(gridId, row.row_id);
      if (selected?.rowId === row.row_id) setSelected(null);
      toast.success(`Removed “${row.name}”`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove file");
    }
  };
  const [saveSetName, setSaveSetName] = useState("");
  const [saveSetDesc, setSaveSetDesc] = useState("");
  const [saveSetShare, setSaveSetShare] = useState(false);
  const [savingSet, setSavingSet] = useState(false);
  const handleSaveQuestionsAsSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grid || !saveSetName.trim() || !columns.length || savingSet) return;
    setSavingSet(true);
    try {
      await gridsApi.createQuestionSet({
        name: saveSetName.trim(),
        description: saveSetDesc.trim(),
        space_id: saveSetShare ? grid.space_id : null,
        questions: columns.map(({ column_id: _, ...q }) => q),
      });
      setSaveSetOpen(false);
      setSaveSetName("");
      setSaveSetDesc("");
      toast.success("Saved question set");
    } catch (err) {
      toast.error((err as Error).message || "Could not save question set");
    } finally {
      setSavingSet(false);
    }
  };
  return {
    handleRemoveCol,
    handleRemoveRow,
    saveSetName,
    setSaveSetName,
    saveSetDesc,
    setSaveSetDesc,
    saveSetShare,
    setSaveSetShare,
    savingSet,
    handleSaveQuestionsAsSet,
  };
}

type GridAccessLostProps = { navigate: (route: AppRoute, replace?: boolean) => void };

function GridAccessLost({ navigate }: GridAccessLostProps) {
  return (
    <GridShell>
      <div className="px-6 py-10 text-center flex flex-col items-center gap-2.5">
        <AlertTriangle size={28} className="text-[var(--warn-ink)]" />
        <h2 className="m-0 text-base font-semibold text-[var(--text)]">
          This review grid isn&apos;t available
        </h2>
        <p className="m-0 max-w-[440px] text-[13px] text-[var(--muted-text)] leading-normal">
          It may have been deleted, or you may no longer have access to this space.
        </p>
        <Button variant="outline" onClick={() => navigate({ view: "grids" })}>
          <ArrowLeft size={14} /> Back to Data rooms
        </Button>
      </div>
    </GridShell>
  );
}

function GridLoadProblem(
  navigate: (route: AppRoute, replace?: boolean) => void,
  error: string | null,
  loadFull: () => Promise<void>,
) {
  return (
    <GridShell>
      <div className="alert-box flex justify-between items-center gap-2.5">
        <span>{error || "Could not load this review grid."}</span>
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" onClick={() => void loadFull()}>
            <RefreshCw size={12} /> Try again
          </Button>
          <Button size="sm" variant="ghost" onClick={() => navigate({ view: "grids" })}>
            Back
          </Button>
        </div>
      </div>
    </GridShell>
  );
}

function buildSelectedCellSig(selected: { rowId: string; columnId: string } | null, rows: GridRow[]) {
  const selectedRow = selected ? rows.find((r) => r.row_id === selected.rowId) : undefined;
  const selectedCell = selectedRow && selected ? selectedRow.cells[selected.columnId] : undefined;
  const selectedCellSig = selected
    ? JSON.stringify([
        selectedRow?.text_state ?? "",
        selectedRow?.text_error ?? "",
        selectedRow?.notice ?? "",
        selectedCell?.state ?? "",
        selectedCell?.stated ?? null,
        selectedCell?.text ?? "",
        selectedCell?.value ?? null,
        selectedCell?.flag ?? "",
        selectedCell?.flag_reason ?? "",
        selectedCell?.error ?? "",
        selectedCell?.checked_by_person ?? "",
        selectedCell?.confidence ?? "",
        selectedCell?.where ?? "",
      ])
    : "";
  return selectedCellSig;
}

type GridTitleBarProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  grid: GridDetail;
  renaming: boolean;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  renameVal: string;
  setRenameVal: Dispatch<SetStateAction<string>>;
  renameDoneRef: RefObject<boolean>;
  handleRename: (e: React.FormEvent) => Promise<void>;
};

function GridTitleBar({
  navigate,
  grid,
  renaming,
  setRenaming,
  renameVal,
  setRenameVal,
  renameDoneRef,
  handleRename,
}: GridTitleBarProps) {
  return (
    <div className="flex items-center gap-2.5 max-[680px]:gap-1.5 min-w-0 max-w-full flex-[1_1_320px] max-[680px]:flex-[1_1_0%]">
      <Button
        size="icon"
        variant="ghost"
        className="shrink-0"
        title="Back to Data rooms"
        aria-label="Back to Data rooms"
        onClick={() => navigate({ view: "grids" })}
      >
        <ArrowLeft size={16} />
      </Button>
      {renaming ? (
        <form onSubmit={(e) => void handleRename(e)} className="flex-[0_1_320px] min-w-0">
          <input
            autoFocus
            className={GRID_INPUT}
            value={renameVal}
            maxLength={160}
            onChange={(e) => setRenameVal(e.target.value)}
            onBlur={(e) => void handleRename(e)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                renameDoneRef.current = true;
                setRenaming(false);
              }
            }}
            aria-label="Grid name"
          />
        </form>
      ) : (
        <button
          type="button"
          className="text-base max-[680px]:text-[15px] font-semibold text-[var(--text)] bg-transparent border-0 px-1.5 py-0.5 rounded-md cursor-pointer truncate min-w-0 max-w-[min(360px,100%)] max-[680px]:flex-1 max-[680px]:max-w-none text-left hover:bg-[var(--hover)]"
          title={`${grid.title} — click to rename`}
          onClick={() => {
            if (grid.can_edit) {
              setRenameVal(grid.title);
              renameDoneRef.current = false;
              setRenaming(true);
            }
          }}
        >
          {grid.title}
        </button>
      )}
      <Button
        size="sm"
        variant="ghost"
        className="flex-[0_1_auto] max-w-full min-w-0 max-[680px]:hidden"
        onClick={() => navigate({ view: "space", spaceId: grid.space_id })}
        title={`Open ${grid.space_name}`}
      >
        <span className="truncate max-w-[min(140px,45vw)]">{grid.space_name}</span>
        <ExternalLink size={11} className="shrink-0" />
      </Button>
      {grid.agent_made_for && (
        <span className="lbl truncate max-[680px]:hidden">Set up by an agent for {grid.agent_made_for}</span>
      )}
    </div>
  );
}

type AddQuestionButtonProps = {
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  setNewColDraft: Dispatch<SetStateAction<GridQuestion>>;
  setQuestionSets: Dispatch<SetStateAction<QuestionSet[]>>;
};

function AddQuestionButton({ setAddColOpen, setNewColDraft, setQuestionSets }: AddQuestionButtonProps) {
  return (
    <Button
      size="sm"
      variant="outline"
      className="max-[680px]:hidden"
      onClick={() => {
        setNewColDraft(emptyQuestion());
        setAddColOpen(true);
        void gridsApi
          .listQuestionSets()
          .then(setQuestionSets)
          .catch(() => undefined);
      }}
    >
      Add question
    </Button>
  );
}

type AddFilesButtonProps = {
  exporting: boolean;
  handleExport: () => Promise<void>;
  exportSaveReason: string;
  canSaveExport: boolean;
};

function AddFilesButton({ exporting, handleExport, exportSaveReason, canSaveExport }: AddFilesButtonProps) {
  return (
    <Button
      size="sm"
      variant="outline"
      className="max-[680px]:hidden"
      disabled={exporting}
      title={
        exportSaveReason ||
        (canSaveExport ? "Export to Excel and keep a copy in the space" : "Download as Excel")
      }
      data-testid="grid-export-excel"
      onClick={() => void handleExport()}
    >
      {exporting ? "Exporting…" : canSaveExport ? "Export Excel" : "Download Excel"}
    </Button>
  );
}

type GridOptionsMenuProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  setSaveSetOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  gridActions: ReturnType<typeof useGridActions>;
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  setNewColDraft: Dispatch<SetStateAction<GridQuestion>>;
  gridRemovals: ReturnType<typeof useGridRemovals>;
  setQuestionSets: Dispatch<SetStateAction<QuestionSet[]>>;
  canSaveExport: boolean;
};

function GridOptionsMenu({
  navigate,
  setAddFilesOpen,
  setAddColOpen,
  setSaveSetOpen,
  grid,
  gridActions,
  setPickedArtifacts,
  setNewColDraft,
  gridRemovals,
  setQuestionSets,
  canSaveExport,
}: GridOptionsMenuProps) {
  const { handleAskAgain, exporting, handleExport } = gridActions;
  const { setSaveSetName, setSaveSetDesc, setSaveSetShare } = gridRemovals;

  return (
    <Menu
      label="More for this data room"
      align="end"
      className="max-[680px]:order-last"
      triggerClassName="head-icon-btn"
    >
      {grid.can_ask && (
        <MenuItem
          className="hidden max-[680px]:flex"
          icon={<FilePlus size={14} />}
          onClick={() => {
            setPickedArtifacts([]);
            setAddFilesOpen(true);
          }}
        >
          Add files
        </MenuItem>
      )}
      {grid.can_ask && (
        <MenuItem
          className="hidden max-[680px]:flex"
          icon={<Plus size={14} />}
          onClick={() => {
            setNewColDraft(emptyQuestion());
            setAddColOpen(true);
            void gridsApi
              .listQuestionSets()
              .then(setQuestionSets)
              .catch(() => undefined);
          }}
        >
          Add question
        </MenuItem>
      )}
      <MenuItem
        className="hidden max-[680px]:flex"
        icon={<Download size={14} />}
        disabled={exporting}
        onClick={() => void handleExport()}
      >
        {exporting ? "Exporting…" : canSaveExport ? "Export Excel" : "Download Excel"}
      </MenuItem>
      {grid.can_ask && (
        <>
          <MenuItem icon={<RefreshCw size={14} />} onClick={() => void handleAskAgain({ only: "failed" })}>
            Ask failed cells again
          </MenuItem>
          <MenuItem icon={<RefreshCw size={14} />} onClick={() => void handleAskAgain({ only: "flagged" })}>
            Ask flagged cells again
          </MenuItem>
          <MenuItem
            icon={<RefreshCw size={14} />}
            onClick={() => void handleAskAgain({ only: "not_stated" })}
          >
            Ask “Not stated” cells again
          </MenuItem>
          <MenuItem
            icon={<RefreshCw size={14} />}
            onClick={async () => {
              if (
                await confirmDialog({
                  title: "Ask every cell in this grid again?",
                  body: "Cells a person corrected are kept.",
                  confirm: "Ask again",
                })
              ) {
                void handleAskAgain({ only: "all" });
              }
            }}
          >
            Ask all cells again
          </MenuItem>
        </>
      )}
      <MenuItem
        icon={<ExternalLink size={14} />}
        onClick={() => navigate({ view: "space", spaceId: grid.space_id })}
      >
        Open {grid.space_name}
      </MenuItem>
      <MenuItem
        icon={<Bookmark size={14} />}
        title="Reuse these questions in another data room"
        onClick={() => {
          setSaveSetName(`${grid.title} questions`);
          setSaveSetDesc("");
          setSaveSetShare(false);
          setSaveSetOpen(true);
        }}
      >
        Save questions as a set
      </MenuItem>
    </Menu>
  );
}

type GridToolbarProps = {
  rows: GridRow[];
  progress: GridProgress;
  columns: GridColumn[];
  filterColId: string;
  setFilterColId: Dispatch<SetStateAction<string>>;
  filterCol: GridColumn | undefined;
  filterVal: string;
  setFilterVal: Dispatch<SetStateAction<string>>;
  valueTest: ValueFilter | null;
  fileQuery: string;
  setFileQuery: Dispatch<SetStateAction<string>>;
  quickFilter: QuickFilter;
  setQuickFilter: Dispatch<SetStateAction<QuickFilter>>;
  sort: SortState;
  setSort: Dispatch<SetStateAction<SortState>>;
  toCheck: number;
};

function GridToolbar({
  rows,
  progress,
  columns,
  filterColId,
  setFilterColId,
  filterCol,
  filterVal,
  setFilterVal,
  valueTest,
  fileQuery,
  setFileQuery,
  quickFilter,
  setQuickFilter,
  sort,
  setSort,
  toCheck,
}: GridToolbarProps) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap min-w-0 max-[680px]:w-full">
      <div className="relative flex-[0_1_170px] max-w-[170px] max-[680px]:order-1 max-[680px]:flex-1 max-[680px]:min-w-[120px] max-[680px]:max-w-none min-w-0">
        <Search
          size={12}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-text)] pointer-events-none"
        />
        <input
          className={cn(GRID_INPUT, "pl-[30px]")}
          value={fileQuery}
          onChange={(e) => setFileQuery(e.target.value)}
          placeholder="Filter files…"
          aria-label="Filter files"
        />
      </div>
      <div
        className="seg max-[680px]:order-4 max-[680px]:w-full"
        role="group"
        aria-label="Which files to show"
      >
        {(
          [
            { id: "all", label: "All", n: rows.length },
            { id: "unchecked", label: "To check", n: toCheck },
            { id: "flagged", label: "Flagged", n: progress.flagged },
            { id: "unanswered", label: "Unanswered", n: 0 },
            { id: "failed", label: "Failed", n: progress.files_failed },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            className={cn(quickFilter === f.id && "on")}
            aria-pressed={quickFilter === f.id}
            onClick={() => setQuickFilter(f.id)}
          >
            {f.label}
            {f.n > 0 && <span className="seg-count">{f.n}</span>}
          </button>
        ))}
      </div>

      {columns.length > 0 && (
        <>
          <select
            className="grids-select !max-w-[155px] max-[680px]:order-2 max-[680px]:!max-w-[132px] max-[680px]:shrink-0"
            aria-label="Filter by question column"
            value={filterColId}
            onChange={(e) => setFilterColId(e.target.value)}
          >
            <option value="">By column…</option>
            {columns.map((c) => (
              <option key={c.column_id} value={c.column_id}>
                {c.title}
              </option>
            ))}
          </select>
          {filterColId && (
            <div className="inline-flex items-center gap-1.5 max-[680px]:order-3 max-[680px]:basis-full">
              <input
                className={cn(GRID_INPUT, "w-[120px] max-[680px]:flex-1 max-[680px]:w-auto")}
                value={filterVal}
                onChange={(e) => setFilterVal(e.target.value)}
                placeholder={
                  filterCol?.answer_type === "date"
                    ? "e.g. > 1 Jun 2028"
                    : filterCol?.answer_type === "number"
                      ? `e.g. > 5${filterCol.unit === "%" ? "%" : ""}`
                      : "e.g. Yes"
                }
                aria-label="Filter value"
                aria-invalid={Boolean(valueTest?.problem)}
                aria-describedby={valueTest?.problem ? "grid-filter-problem" : undefined}
              />
              {valueTest?.problem && (
                <span id="grid-filter-problem" className="lbl !text-[var(--warn-ink)] shrink-0" role="status">
                  {valueTest.problem}
                </span>
              )}
            </div>
          )}
        </>
      )}

      {sort && (
        <button
          type="button"
          className="h-7 px-2.5 rounded-full border border-[var(--brand-accent)] bg-[var(--accent-bg)] text-[var(--accent-ink)] text-xs font-medium cursor-pointer inline-flex items-center gap-[5px]"
          onClick={() => setSort(null)}
          title="Clear sorting"
        >
          Sorted:{" "}
          {sort.key === "file" ? "File" : (columns.find((c) => c.column_id === sort.key)?.title ?? "")}{" "}
          {sort.dir === "asc" ? "↑" : "↓"}
          <X size={11} />
        </button>
      )}
    </div>
  );
}

type GridPhoneRowsProps = {
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  columns: GridColumn[];
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
};

function GridPhoneRows({ setAddFilesOpen, grid, columns, setPickedArtifacts }: GridPhoneRowsProps) {
  return (
    <div className="grids-scroll flex-1 overflow-y-auto px-7 pt-6 pb-10">
      <div className="max-w-[1120px] mx-auto px-6 py-10 text-center flex flex-col items-center gap-2.5">
        <FilePlus size={28} className="text-[var(--muted-text)]" />
        <h2 className="m-0 text-base font-semibold text-[var(--text)]">No files in this grid yet</h2>
        <p className="m-0 max-w-[440px] text-[13px] text-[var(--muted-text)] leading-normal">
          Add files from {grid.space_name} or upload a batch to start answering your {columns.length}{" "}
          questions.
        </p>
        {grid.can_ask && (
          <Button
            variant="accent"
            onClick={() => {
              setPickedArtifacts([]);
              setAddFilesOpen(true);
            }}
          >
            <FilePlus size={14} /> Add files
          </Button>
        )}
      </div>
    </div>
  );
}

type GridTableProps = {
  review: (place?: ReviewPlace | null) => void;
  selected: { rowId: string; columnId: string } | null;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  grid: GridDetail;
  setColMenu: Dispatch<SetStateAction<{ col: GridColumn; x: number; y: number } | null>>;
  columns: GridColumn[];
  sort: SortState;
  filteredRows: GridRow[];
  gridTable: ReturnType<typeof useGridTable>;
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  handleRemoveRow: (row: GridRow) => Promise<void>;
  openDoc: (row: GridRow) => void;
};

type GridRowHeaderProps = {
  review: (place?: ReviewPlace | null) => void;
  grid: GridDetail;
  columns: GridColumn[];
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  handleRemoveRow: (row: GridRow) => Promise<void>;
  openDoc: (row: GridRow) => void;
  row: GridRow;
};

function GridRowHeader({
  review,
  grid,
  columns,
  handleAskAgain,
  handleRemoveRow,
  openDoc,
  row,
}: GridRowHeaderProps) {
  return (
    <div
      className="sticky left-0 z-10 h-[47px] flex items-center justify-between gap-1.5 pl-3 pr-2.5 border-r border-[var(--line-strong)] bg-[inherit] min-w-0"
      role="rowheader"
      style={{ width: FIRST_COL_WIDTH }}
    >
      <div className="min-w-0 flex-1 flex flex-col gap-px">
        <button
          type="button"
          className="block max-w-full p-0 border-0 bg-transparent text-left cursor-pointer text-[12.5px] font-medium text-[var(--text)] truncate hover:underline"
          title={`Check ${row.name}`}
          onClick={() =>
            columns[0] &&
            review({
              rowId: row.row_id,
              columnId: nextInFile(row, columns, null) ?? columns[0].column_id,
            })
          }
        >
          {row.name}
        </button>
        <div className="text-[11px] text-[var(--muted-text)] flex items-center gap-1.5 overflow-hidden whitespace-nowrap">
          {row.text_state === "waiting" && <span>Waiting to read…</span>}
          {row.text_state === "reading" && (
            <span>Reading{row.pages_read ? ` p. ${row.pages_read}` : "…"}</span>
          )}
          {row.text_state === "no_text" && <span className="text-[var(--warn-ink)]">No text found</span>}
          {row.text_state === "failed" && <span className="text-[var(--alert-ink)]">Couldn&apos;t read</span>}
          {row.text_state === "ready" && (
            <span>
              {row.kind.toUpperCase()}
              {row.page_count ? ` · ${row.page_count.toLocaleString()}p` : ""}
            </span>
          )}
          {checkedCount(row, columns) > 0 && (
            <span>
              · {checkedCount(row, columns)}/{columns.length} checked
            </span>
          )}
          {row.notice && (
            <span title={row.notice} className="text-[var(--warn-ink)]">
              · Partial
            </span>
          )}
        </div>
      </div>
      <div className="hidden group-hover:inline-flex group-focus-within:inline-flex items-center gap-0.5 shrink-0">
        <Button
          size="icon"
          variant="ghost"
          className="w-6 h-6"
          title="Open document"
          aria-label={`Open ${row.name}`}
          onClick={() => openDoc(row)}
        >
          <FileText size={12} />
        </Button>
        {grid.can_ask && (
          <Button
            size="icon"
            variant="ghost"
            className="w-6 h-6"
            title="Ask all questions for this file again"
            aria-label={`Rerun ${row.name}`}
            onClick={() => void handleAskAgain({ row_ids: [row.row_id] })}
          >
            <RefreshCw size={12} />
          </Button>
        )}
        {grid.can_edit && (
          <Button
            size="icon"
            variant="ghost"
            className="w-6 h-6"
            title="Remove file from grid"
            aria-label={`Remove ${row.name}`}
            onClick={() => void handleRemoveRow(row)}
          >
            <Trash2 size={12} />
          </Button>
        )}
      </div>
    </div>
  );
}

function GridTable({
  review,
  selected,
  setSelected,
  grid,
  setColMenu,
  columns,
  sort,
  filteredRows,
  gridTable,
  handleAskAgain,
  handleRemoveRow,
  openDoc,
}: GridTableProps) {
  const { virtualRows, virtualCols, totalHeight, totalWidth, toggleSort } = gridTable;

  return (
    <div className="relative" style={{ width: totalWidth, height: totalHeight }}>
      <div
        className="sticky top-0 z-20 flex h-[44px] bg-[var(--panel)] border-b border-[var(--line-strong)]"
        role="row"
        style={{ width: totalWidth }}
      >
        <div
          className="sticky left-0 z-30 shrink-0 flex items-center justify-between gap-1.5 px-3 bg-[var(--panel)] border-r border-[var(--line-strong)] text-xs font-semibold text-[var(--muted-text)] select-none"
          role="columnheader"
          style={{ width: FIRST_COL_WIDTH }}
        >
          <button
            type="button"
            className="inline-flex items-center gap-1 min-w-0 flex-1 border-0 bg-transparent text-[var(--text)] text-xs font-semibold text-left cursor-pointer py-0.5"
            onClick={() => toggleSort("file")}
          >
            <span className="truncate">File ({filteredRows.length})</span>
            {sort?.key === "file" && (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
          </button>
        </div>

        {virtualCols.map((vCol) => {
          const col = columns[vCol.index]!;
          return (
            <div
              key={col.column_id}
              role="columnheader"
              className="absolute top-0 h-[44px] flex items-center justify-between gap-1 pl-2.5 pr-2 border-r border-[var(--line)] bg-[var(--panel)] min-w-0"
              style={{ left: vCol.start, width: COL_WIDTH }}
              title={col.question}
            >
              <button
                type="button"
                className="inline-flex items-center gap-1 min-w-0 flex-1 border-0 bg-transparent text-[var(--text)] text-xs font-semibold text-left cursor-pointer py-0.5"
                onClick={() => toggleSort(col.column_id)}
              >
                <span className="truncate">{col.title}</span>
                {col.unit && (
                  <span className="text-[11px] font-normal text-[var(--muted-text)] shrink-0">
                    ({col.unit})
                  </span>
                )}
                {sort?.key === col.column_id &&
                  (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
              </button>
              {grid.can_edit && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="w-6 h-6"
                  aria-label={`Column options for ${col.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    setColMenu({
                      col,
                      x: Math.min(rect.left, window.innerWidth - 200),
                      y: rect.bottom + 4,
                    });
                  }}
                >
                  <MoreHorizontal size={13} />
                </Button>
              )}
            </div>
          );
        })}
      </div>

      {filteredRows.length === 0 ? (
        <div className="lbl px-[18px] py-7">No files match the current filter.</div>
      ) : (
        virtualRows.map((vRow) => {
          const row = filteredRows[vRow.index]!;
          return (
            <div
              key={row.row_id}
              role="row"
              className={cn(
                "group absolute left-0 h-[48px] border-b border-[var(--line)]",
                vRow.index % 2 === 1
                  ? "bg-[color-mix(in_srgb,var(--surface-subtle)_45%,var(--card))]"
                  : "bg-[var(--card)]",
              )}
              style={{ top: vRow.start, width: totalWidth }}
            >
              <GridRowHeader
                review={review}
                grid={grid}
                columns={columns}
                handleAskAgain={handleAskAgain}
                handleRemoveRow={handleRemoveRow}
                openDoc={openDoc}
                row={row}
              />

              {virtualCols.map((vCol) => {
                const col = columns[vCol.index]!;
                return (
                  <GridDataCell
                    key={col.column_id}
                    row={row}
                    col={col}
                    left={vCol.start}
                    isSelected={selected?.rowId === row.row_id && selected?.columnId === col.column_id}
                    onSelect={() => setSelected({ rowId: row.row_id, columnId: col.column_id })}
                    onReview={() => review({ rowId: row.row_id, columnId: col.column_id })}
                  />
                );
              })}
            </div>
          );
        })
      )}
    </div>
  );
}

type ColumnMenuProps = {
  setEditCol: Dispatch<SetStateAction<{ columnId: string; draft: GridQuestion } | null>>;
  grid: GridDetail;
  colMenu: { col: GridColumn; x: number; y: number };
  setColMenu: Dispatch<SetStateAction<{ col: GridColumn; x: number; y: number } | null>>;
  columns: GridColumn[];
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  handleMoveCol: (colId: string, delta: -1 | 1) => Promise<void>;
  handleRemoveCol: (col: GridColumn) => Promise<void>;
};

function ColumnMenu({
  setEditCol,
  grid,
  colMenu,
  setColMenu,
  columns,
  handleAskAgain,
  handleMoveCol,
  handleRemoveCol,
}: ColumnMenuProps) {
  return (
    <div
      className="fixed z-[90] min-w-[185px] p-1 rounded-lg border border-[var(--line)] bg-[var(--popover)] shadow-[var(--shadow-float)] flex flex-col gap-0.5"
      style={{ left: colMenu.x, top: colMenu.y }}
      onClick={(e) => e.stopPropagation()}
    >
      {[
        {
          icon: <Pencil size={13} />,
          label: "Edit question / flag rule",
          show: true,
          disabled: false,
          danger: false,
          run: () => {
            const { column_id, ...q } = colMenu.col;
            setEditCol({ columnId: column_id, draft: q });
          },
        },
        {
          icon: <RefreshCw size={13} />,
          label: "Ask this column again",
          show: grid.can_ask,
          disabled: false,
          danger: false,
          run: () => void handleAskAgain({ column_ids: [colMenu.col.column_id] }),
        },
        {
          icon: <ArrowLeft size={13} />,
          label: "Move left",
          show: true,
          disabled: columns[0]?.column_id === colMenu.col.column_id,
          danger: false,
          run: () => void handleMoveCol(colMenu.col.column_id, -1),
        },
        {
          icon: <ArrowRight size={13} />,
          label: "Move right",
          show: true,
          disabled: columns[columns.length - 1]?.column_id === colMenu.col.column_id,
          danger: false,
          run: () => void handleMoveCol(colMenu.col.column_id, 1),
        },
        {
          icon: <Trash2 size={13} />,
          label: "Remove column",
          show: true,
          disabled: false,
          danger: true,
          run: () => void handleRemoveCol(colMenu.col),
        },
      ]
        .filter((item) => item.show)
        .map((item) => (
          <button
            key={item.label}
            type="button"
            disabled={item.disabled}
            className={cn(
              "flex items-center gap-2 w-full px-2.5 py-[7px] border-0 rounded-md bg-transparent text-[12.5px] text-left cursor-pointer hover:enabled:bg-[var(--hover)] disabled:opacity-45 disabled:cursor-not-allowed",
              item.danger ? "text-[var(--alert-ink)]" : "text-[var(--text)]",
            )}
            onClick={() => {
              setColMenu(null);
              item.run();
            }}
          >
            {item.icon} {item.label}
          </button>
        ))}
    </div>
  );
}

type AddFilesDialogProps = {
  addFilesOpen: boolean;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  pickedArtifacts: string[];
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  addingFiles: boolean;
  handleConfirmAddFiles: () => Promise<void>;
  filesReload: number;
  setFilesReload: Dispatch<SetStateAction<number>>;
  existingArtifactIds: Set<string>;
};

function AddFilesDialog({
  addFilesOpen,
  setAddFilesOpen,
  grid,
  pickedArtifacts,
  setPickedArtifacts,
  addingFiles,
  handleConfirmAddFiles,
  filesReload,
  setFilesReload,
  existingArtifactIds,
}: AddFilesDialogProps) {
  return (
    <GridDialog
      open={addFilesOpen}
      onClose={() => setAddFilesOpen(false)}
      title={`Add files to ${grid.title}`}
      ariaLabel="Add files to grid"
      footer={
        <>
          <span className="lbl">
            {pickedArtifacts.length} file{pickedArtifacts.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setAddFilesOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="accent"
              disabled={!pickedArtifacts.length || addingFiles}
              onClick={() => void handleConfirmAddFiles()}
            >
              {addingFiles ? "Adding…" : "Add to grid"}
            </Button>
          </div>
        </>
      }
    >
      <BulkUploader
        spaceId={grid.space_id}
        onArtifactsAdded={(ids) => {
          setPickedArtifacts((prev) => [...new Set([...prev, ...ids])]);
          setFilesReload((n) => n + 1);
        }}
      />
      <RoomFilePicker
        spaceId={grid.space_id}
        heading="Room files not yet in this grid"
        selected={pickedArtifacts}
        onChange={setPickedArtifacts}
        exclude={existingArtifactIds}
        emptyText={`Every usable file in ${grid.space_name} is already in this grid. Upload more above.`}
        reloadKey={filesReload}
      />
    </GridDialog>
  );
}

type AddQuestionDialogProps = {
  addColOpen: boolean;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  gridEdits: ReturnType<typeof useGridEdits>;
  questionSets: QuestionSet[];
};

function AddQuestionDialog({ addColOpen, setAddColOpen, gridEdits, questionSets }: AddQuestionDialogProps) {
  const { newColDraft, setNewColDraft, addingCol, handleAddSingleCol, handleAddSetCols } = gridEdits;

  return (
    <GridDialog
      open={addColOpen}
      onClose={() => setAddColOpen(false)}
      title="Add a question"
      ariaLabel="Add question"
    >
      <div className="flex-1 overflow-y-auto px-[18px] max-[680px]:px-3.5 py-4 flex flex-col gap-3.5">
        <div className="lbl">
          Only the new question will be asked of each file; existing answers stay untouched.
        </div>
        <SingleQuestionForm
          value={newColDraft}
          onChange={setNewColDraft}
          submitLabel={addingCol ? "Adding…" : "Add question"}
          onSubmit={() => void handleAddSingleCol()}
          onCancel={() => setAddColOpen(false)}
        />
        {questionSets.length > 0 && (
          <div>
            <div className="lbl mb-1.5">Or append a saved / starter question set</div>
            <div className="flex gap-1.5 flex-wrap">
              {questionSets.map((s) => (
                <Button
                  key={s.set_id}
                  size="sm"
                  variant="outline"
                  disabled={addingCol}
                  onClick={() => void handleAddSetCols(s)}
                >
                  <Plus size={12} /> {s.name} ({s.questions.length})
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
    </GridDialog>
  );
}

type EditQuestionDialogProps = {
  editCol: { columnId: string; draft: GridQuestion } | null;
  setEditCol: Dispatch<SetStateAction<{ columnId: string; draft: GridQuestion } | null>>;
  savingCol: boolean;
  handleSaveEditCol: () => Promise<void>;
};

function EditQuestionDialog({ editCol, setEditCol, savingCol, handleSaveEditCol }: EditQuestionDialogProps) {
  return (
    <GridDialog
      open={Boolean(editCol)}
      onClose={() => setEditCol(null)}
      title="Edit question"
      ariaLabel="Edit question"
    >
      {editCol && (
        <div className="flex-1 overflow-y-auto px-[18px] max-[680px]:px-3.5 py-4 flex flex-col gap-3.5">
          <div className="lbl">
            Changes to flag rules take effect immediately. Existing answers stay until you ask this question
            again.
          </div>
          <SingleQuestionForm
            value={editCol.draft}
            onChange={(next) => setEditCol({ ...editCol, draft: next })}
            lockTypeAndUnit
            submitLabel={savingCol ? "Saving…" : "Save changes"}
            onSubmit={() => void handleSaveEditCol()}
            onCancel={() => setEditCol(null)}
          />
        </div>
      )}
    </GridDialog>
  );
}

type SaveQuestionSetDialogProps = {
  saveSetOpen: boolean;
  setSaveSetOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  columns: GridColumn[];
  gridRemovals: ReturnType<typeof useGridRemovals>;
};

function SaveQuestionSetDialog({
  saveSetOpen,
  setSaveSetOpen,
  grid,
  columns,
  gridRemovals,
}: SaveQuestionSetDialogProps) {
  const {
    saveSetName,
    setSaveSetName,
    saveSetDesc,
    setSaveSetDesc,
    saveSetShare,
    setSaveSetShare,
    savingSet,
    handleSaveQuestionsAsSet,
  } = gridRemovals;

  return (
    <GridDialog
      open={saveSetOpen}
      onClose={() => setSaveSetOpen(false)}
      title="Save question set"
      ariaLabel="Save question set"
      size="sm"
    >
      <form onSubmit={(e) => void handleSaveQuestionsAsSet(e)}>
        <div className="flex-1 overflow-y-auto px-[18px] max-[680px]:px-3.5 py-4 flex flex-col gap-3.5">
          <div>
            <label className="lbl block mb-1">Name</label>
            <input
              className={GRID_INPUT}
              value={saveSetName}
              maxLength={120}
              onChange={(e) => setSaveSetName(e.target.value)}
            />
          </div>
          <div>
            <label className="lbl block mb-1">Description (optional)</label>
            <input
              className={GRID_INPUT}
              value={saveSetDesc}
              maxLength={400}
              onChange={(e) => setSaveSetDesc(e.target.value)}
            />
          </div>
          <label className="lbl inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={saveSetShare}
              onChange={(e) => setSaveSetShare(e.target.checked)}
            />
            Share with members of {grid.space_name}
          </label>
          <div className="lbl">Saves all {columns.length} columns in this grid for reuse.</div>
        </div>
        <div className="flex items-center justify-end gap-2 px-[18px] max-[680px]:px-3.5 py-3 border-t border-[var(--line)] bg-[var(--panel)]">
          <Button variant="ghost" onClick={() => setSaveSetOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={savingSet || !saveSetName.trim()}>
            {savingSet ? "Saving…" : "Save set"}
          </Button>
        </div>
      </form>
    </GridDialog>
  );
}

type GridHeaderActionsProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  review: (place?: ReviewPlace | null) => void;
  setSaveSetOpen: Dispatch<SetStateAction<boolean>>;
  selected: { rowId: string; columnId: string } | null;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  rows: GridRow[];
  progress: GridProgress;
  columns: GridColumn[];
  gridActions: ReturnType<typeof useGridActions>;
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  setNewColDraft: Dispatch<SetStateAction<GridQuestion>>;
  gridRemovals: ReturnType<typeof useGridRemovals>;
  setQuestionSets: Dispatch<SetStateAction<QuestionSet[]>>;
  exportSaveReason: string;
  canSaveExport: boolean;
};

function GridHeaderActions({
  navigate,
  review,
  setSaveSetOpen,
  selected,
  setAddFilesOpen,
  setAddColOpen,
  grid,
  rows,
  progress,
  columns,
  gridActions,
  setPickedArtifacts,
  setNewColDraft,
  gridRemovals,
  setQuestionSets,
  exportSaveReason,
  canSaveExport,
}: GridHeaderActionsProps) {
  const { handleStop, exporting, handleExport } = gridActions;

  return (
    <div className="flex items-center gap-1.5 flex-wrap max-[680px]:flex-nowrap max-[680px]:shrink-0">
      {progress.open > 0 && (
        <Button size="sm" variant="outline" onClick={() => void handleStop()}>
          <Square size={11} /> Stop
        </Button>
      )}
      {grid.can_ask && (
        <Button
          size="sm"
          variant="outline"
          className="max-[680px]:hidden"
          onClick={() => {
            setPickedArtifacts([]);
            setAddFilesOpen(true);
          }}
        >
          Add files
        </Button>
      )}
      {grid.can_ask && (
        <AddQuestionButton
          setAddColOpen={setAddColOpen}
          setNewColDraft={setNewColDraft}
          setQuestionSets={setQuestionSets}
        />
      )}
      <AddFilesButton
        exporting={exporting}
        handleExport={handleExport}
        exportSaveReason={exportSaveReason}
        canSaveExport={canSaveExport}
      />
      <GridOptionsMenu
        navigate={navigate}
        setAddFilesOpen={setAddFilesOpen}
        setAddColOpen={setAddColOpen}
        setSaveSetOpen={setSaveSetOpen}
        grid={grid}
        gridActions={gridActions}
        setPickedArtifacts={setPickedArtifacts}
        setNewColDraft={setNewColDraft}
        gridRemovals={gridRemovals}
        setQuestionSets={setQuestionSets}
        canSaveExport={canSaveExport}
      />
      {rows.length > 0 && columns.length > 0 && (
        <Button
          size="sm"
          variant="accent"
          data-testid="grid-start-review"
          title="Go through the answers beside their documents"
          onClick={() => review(selected)}
        >
          Check answers
        </Button>
      )}
    </div>
  );
}

type GridToolbarRowProps = {
  rows: GridRow[];
  progress: GridProgress;
  columns: GridColumn[];
  filterColId: string;
  setFilterColId: Dispatch<SetStateAction<string>>;
  filterCol: GridColumn | undefined;
  filterVal: string;
  setFilterVal: Dispatch<SetStateAction<string>>;
  valueTest: ValueFilter | null;
  sort: SortState;
  setSort: Dispatch<SetStateAction<SortState>>;
  fileQuery: string;
  setFileQuery: Dispatch<SetStateAction<string>>;
  quickFilter: QuickFilter;
  setQuickFilter: Dispatch<SetStateAction<QuickFilter>>;
  pct: number;
  toCheck: number;
};

function GridToolbarRow({
  rows,
  progress,
  columns,
  filterColId,
  setFilterColId,
  filterCol,
  filterVal,
  setFilterVal,
  valueTest,
  sort,
  setSort,
  fileQuery,
  setFileQuery,
  quickFilter,
  setQuickFilter,
  pct,
  toCheck,
}: GridToolbarRowProps) {
  return (
    <div className="flex items-center justify-between gap-2.5 px-4 py-2 max-[680px]:px-3 max-[680px]:py-1.5 max-[680px]:gap-1.5 border-b border-[var(--line)] bg-[var(--panel)] flex-wrap">
      <GridToolbar
        rows={rows}
        progress={progress}
        columns={columns}
        filterColId={filterColId}
        setFilterColId={setFilterColId}
        filterCol={filterCol}
        filterVal={filterVal}
        setFilterVal={setFilterVal}
        valueTest={valueTest}
        fileQuery={fileQuery}
        setFileQuery={setFileQuery}
        quickFilter={quickFilter}
        setQuickFilter={setQuickFilter}
        sort={sort}
        setSort={setSort}
        toCheck={toCheck}
      />

      <div
        className="flex items-center gap-2 text-xs text-[var(--muted-text)] whitespace-nowrap"
        data-testid="grid-progress-summary"
      >
        {progress.open > 0 && <MatrixLoader size={12} active />}
        <span>
          {progress.files === 0
            ? "No files yet"
            : `${progress.files_done.toLocaleString()} of ${progress.files.toLocaleString()} files done`}
          {progress.flagged > 0 ? ` · ${progress.flagged.toLocaleString()} flagged` : ""}
        </span>
        {progress.files > 0 && <ProgressBar pct={pct} done={progress.open === 0} className="w-[84px]" />}
      </div>
    </div>
  );
}

type GridScrollAreaProps = {
  review: (place?: ReviewPlace | null) => void;
  selected: { rowId: string; columnId: string } | null;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  grid: GridDetail;
  setColMenu: Dispatch<SetStateAction<{ col: GridColumn; x: number; y: number } | null>>;
  columns: GridColumn[];
  sort: SortState;
  filteredRows: GridRow[];
  gridTable: ReturnType<typeof useGridTable>;
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  handleRemoveRow: (row: GridRow) => Promise<void>;
  openDoc: (row: GridRow) => void;
};

function GridScrollArea({
  review,
  selected,
  setSelected,
  grid,
  setColMenu,
  columns,
  sort,
  filteredRows,
  gridTable,
  handleAskAgain,
  handleRemoveRow,
  openDoc,
}: GridScrollAreaProps) {
  const { phoneRowIdx, setPhoneRowIdx, setViewportEl, handleGridKeyDown } = gridTable;

  return (
    <>
      <div
        ref={setViewportEl}
        className="flex-1 min-w-0 min-h-0 overflow-auto relative outline-none bg-[var(--bg)] max-[680px]:hidden"
        tabIndex={0}
        role="grid"
        aria-label={grid.title}
        aria-rowcount={filteredRows.length + 1}
        aria-colcount={columns.length + 1}
        onKeyDown={handleGridKeyDown}
      >
        <GridTable
          review={review}
          selected={selected}
          setSelected={setSelected}
          grid={grid}
          setColMenu={setColMenu}
          columns={columns}
          sort={sort}
          filteredRows={filteredRows}
          gridTable={gridTable}
          handleAskAgain={handleAskAgain}
          handleRemoveRow={handleRemoveRow}
          openDoc={openDoc}
        />
      </div>

      <GridPhoneView
        grid={grid}
        filteredRows={filteredRows}
        columns={columns}
        phoneRowIdx={phoneRowIdx}
        onPhoneRowIdx={setPhoneRowIdx}
        onSelect={setSelected}
        onReview={review}
        onOpenFile={openDoc}
        onRerunRow={(id) => void handleAskAgain({ row_ids: [id] })}
      />
    </>
  );
}

type GridHeaderProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  review: (place?: ReviewPlace | null) => void;
  setSaveSetOpen: Dispatch<SetStateAction<boolean>>;
  selected: { rowId: string; columnId: string } | null;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  rows: GridRow[];
  progress: GridProgress;
  columns: GridColumn[];
  renameVal: string;
  setRenameVal: Dispatch<SetStateAction<string>>;
  renaming: boolean;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  gridActions: ReturnType<typeof useGridActions>;
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  setNewColDraft: Dispatch<SetStateAction<GridQuestion>>;
  gridRemovals: ReturnType<typeof useGridRemovals>;
  setQuestionSets: Dispatch<SetStateAction<QuestionSet[]>>;
  exportSaveReason: string;
  canSaveExport: boolean;
};

function GridHeader({
  navigate,
  review,
  setSaveSetOpen,
  selected,
  setAddFilesOpen,
  setAddColOpen,
  grid,
  rows,
  progress,
  columns,
  renameVal,
  setRenameVal,
  renaming,
  setRenaming,
  gridActions,
  setPickedArtifacts,
  setNewColDraft,
  gridRemovals,
  setQuestionSets,
  exportSaveReason,
  canSaveExport,
}: GridHeaderProps) {
  const { renameDoneRef, handleRename } = gridActions;

  return (
    <header className="flex items-center justify-between gap-3 max-[680px]:gap-2 px-4 py-2.5 max-[680px]:px-3 max-[680px]:py-2 border-b border-[var(--line)] bg-[var(--card)] flex-wrap max-[680px]:flex-nowrap">
      <GridTitleBar
        navigate={navigate}
        grid={grid}
        renaming={renaming}
        setRenaming={setRenaming}
        renameVal={renameVal}
        setRenameVal={setRenameVal}
        renameDoneRef={renameDoneRef}
        handleRename={handleRename}
      />

      <GridHeaderActions
        navigate={navigate}
        review={review}
        setSaveSetOpen={setSaveSetOpen}
        selected={selected}
        setAddFilesOpen={setAddFilesOpen}
        setAddColOpen={setAddColOpen}
        grid={grid}
        rows={rows}
        progress={progress}
        columns={columns}
        gridActions={gridActions}
        setPickedArtifacts={setPickedArtifacts}
        setNewColDraft={setNewColDraft}
        gridRemovals={gridRemovals}
        setQuestionSets={setQuestionSets}
        exportSaveReason={exportSaveReason}
        canSaveExport={canSaveExport}
      />
    </header>
  );
}

type GridBodyProps = {
  gridId: string;
  review: (place?: ReviewPlace | null) => void;
  selected: { rowId: string; columnId: string } | null;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  rows: GridRow[];
  setColMenu: Dispatch<SetStateAction<{ col: GridColumn; x: number; y: number } | null>>;
  columns: GridColumn[];
  sort: SortState;
  filteredRows: GridRow[];
  gridTable: ReturnType<typeof useGridTable>;
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  handleRemoveRow: (row: GridRow) => Promise<void>;
  applyRows: (updated: GridRow[]) => void;
  selectedCellSig: string;
  openDoc: (row: GridRow) => void;
};

function GridBody({
  gridId,
  review,
  selected,
  setSelected,
  setAddFilesOpen,
  grid,
  rows,
  setColMenu,
  columns,
  sort,
  filteredRows,
  gridTable,
  handleAskAgain,
  setPickedArtifacts,
  handleRemoveRow,
  applyRows,
  selectedCellSig,
  openDoc,
}: GridBodyProps) {
  return (
    <div className="flex-1 min-h-0 flex overflow-hidden relative">
      {rows.length === 0 ? (
        <GridPhoneRows
          setAddFilesOpen={setAddFilesOpen}
          grid={grid}
          columns={columns}
          setPickedArtifacts={setPickedArtifacts}
        />
      ) : (
        <GridScrollArea
          review={review}
          selected={selected}
          setSelected={setSelected}
          grid={grid}
          setColMenu={setColMenu}
          columns={columns}
          sort={sort}
          filteredRows={filteredRows}
          gridTable={gridTable}
          handleAskAgain={handleAskAgain}
          handleRemoveRow={handleRemoveRow}
          openDoc={openDoc}
        />
      )}

      {selected && (
        <CellInspector
          gridId={gridId}
          spaceId={grid.space_id}
          rowId={selected.rowId}
          columnId={selected.columnId}
          cellSignature={selectedCellSig}
          canEdit={grid.can_edit}
          canAsk={grid.can_ask}
          onClose={() => setSelected(null)}
          onRowsUpdated={applyRows}
          onAskAgain={handleAskAgain}
          onReview={() => review(selected)}
        />
      )}
    </div>
  );
}

export function GridView({
  gridId,
  reviewing = false,
  me,
  navigate,
  signInCount = 0,
  onAuthExpired,
}: FeatureViewProps & {
  gridId: string;
  reviewing?: boolean;
  signInCount?: number;
  onAuthExpired?: () => void;
}) {
  const openEvidence = useOpenEvidence();
  const onAuthExpiredRef = useRef(onAuthExpired);
  onAuthExpiredRef.current = onAuthExpired;
  const [reviewPlace, setReviewPlace] = useState<ReviewPlace | null>(null);
  const review = (place?: ReviewPlace | null) => {
    if (place) setReviewPlace(place);
    navigate({ view: "grid", gridId, review: true });
  };
  const [saveSetOpen, setSaveSetOpen] = useState(false);
  const [selected, setSelected] = useState<{ rowId: string; columnId: string } | null>(null);
  const [addFilesOpen, setAddFilesOpen] = useState(false);
  const [addColOpen, setAddColOpen] = useState(false);
  const [editCol, setEditCol] = useState<{ columnId: string; draft: GridQuestion } | null>(null);
  useEffect(() => {
    if (selected || addFilesOpen || addColOpen || editCol || saveSetOpen) closeEvidencePanel();
  }, [selected?.rowId, selected?.columnId, addFilesOpen, addColOpen, editCol, saveSetOpen]);
  const gridData = useGridData(gridId, signInCount, onAuthExpiredRef, setSelected);
  const { grid, rows, setRows, progress, loading, error, accessLost, loadFull, refreshChanges } = gridData;
  const { colMenu, setColMenu } = useColumnMenu();
  const columns = grid?.columns ?? [];
  const [filterColId, setFilterColId] = useState("");
  const filterCol = filterColId ? columns.find((c) => c.column_id === filterColId) : undefined;
  const [filterVal, setFilterVal] = useState("");
  const valueTest = useMemo(
    () => (filterCol ? valueFilter(filterVal, filterCol) : null),
    [filterCol, filterVal],
  );
  const [sort, setSort] = useState<SortState>(null);
  const [fileQuery, setFileQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const filteredRows = useFilteredRows({ rows, columns, filterCol, valueTest, fileQuery, quickFilter, sort });
  const gridTable = useGridTable({
    reviewing,
    review,
    selected,
    setSelected,
    rows,
    columns,
    setSort,
    filteredRows,
  });
  const { reviewRows } = gridTable;
  const [renameVal, setRenameVal] = useState("");
  const [renaming, setRenaming] = useState(false);
  const gridActions = useGridActions({ gridId, gridData, setRenaming, renameVal });
  const { handleAskAgain } = gridActions;
  const [pickedArtifacts, setPickedArtifacts] = useState<string[]>([]);
  const gridEdits = useGridEdits({
    gridId,
    setAddFilesOpen,
    setAddColOpen,
    editCol,
    setEditCol,
    grid,
    loadFull,
    columns,
    handleAskAgain,
    pickedArtifacts,
  });
  const { addingFiles, handleConfirmAddFiles, setNewColDraft, savingCol, handleSaveEditCol, handleMoveCol } =
    gridEdits;
  const gridRemovals = useGridRemovals({
    gridId,
    selected,
    setSelected,
    setSaveSetOpen,
    grid,
    loadFull,
    columns,
  });
  const { handleRemoveCol, handleRemoveRow } = gridRemovals;
  const [questionSets, setQuestionSets] = useState<QuestionSet[]>([]);
  const [filesReload, setFilesReload] = useState(0);
  if (accessLost) {
    return <GridAccessLost navigate={navigate} />;
  }
  if (loading) {
    return (
      <GridShell>
        <ThinkingState
          status="thinking"
          title="Loading review grid"
          showTimer={false}
          collapsible={false}
          steps={[{ id: "grid-load", label: "Loading files and extracted answers…", status: "active" }]}
        />
      </GridShell>
    );
  }
  if (error || !grid) {
    return GridLoadProblem(navigate, error, loadFull);
  }
  const pct = progress.files > 0 ? Math.round((progress.files_done / progress.files) * 100) : 100;
  const existingArtifactIds = new Set(rows.map((r) => r.artifact_id));
  const toCheck = rows.reduce((n, r) => n + columns.filter((c) => needsCheck(r, c.column_id)).length, 0);
  const applyRows = (updated: GridRow[]) => {
    const byId = new Map(updated.map((r) => [r.row_id, r]));
    setRows((prev) => prev.map((r) => byId.get(r.row_id) ?? r));
    void refreshChanges();
  };
  const exportSaveReason = grid.export_save_reason || "";
  const canSaveExport = grid.can_save_export !== false && !exportSaveReason;
  const selectedCellSig = buildSelectedCellSig(selected, rows);
  const openDoc = (row: GridRow) =>
    openEvidence(
      { server: "room_files", object_ref: row.artifact_id, artifact_id: row.artifact_id },
      { spaceId: grid.space_id },
    );
  return (
    <div className="grid-workspace h-full flex flex-col min-h-0 overflow-hidden bg-[var(--bg)]">
      <GridHeader
        navigate={navigate}
        review={review}
        setSaveSetOpen={setSaveSetOpen}
        selected={selected}
        setAddFilesOpen={setAddFilesOpen}
        setAddColOpen={setAddColOpen}
        grid={grid}
        rows={rows}
        progress={progress}
        columns={columns}
        renameVal={renameVal}
        setRenameVal={setRenameVal}
        renaming={renaming}
        setRenaming={setRenaming}
        gridActions={gridActions}
        setPickedArtifacts={setPickedArtifacts}
        setNewColDraft={setNewColDraft}
        gridRemovals={gridRemovals}
        setQuestionSets={setQuestionSets}
        exportSaveReason={exportSaveReason}
        canSaveExport={canSaveExport}
      />

      {(grid.notice || exportSaveReason) && (
        <div
          className="px-4 py-2 border-b border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)] text-[12.5px] flex items-start gap-2 [overflow-wrap:anywhere]"
          role="status"
          data-testid="grid-export-notice"
        >
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <div className="flex flex-col gap-0.5 min-w-0">
            {grid.notice && <span>{grid.notice}</span>}
            {exportSaveReason && <span>{exportSaveReason}</span>}
          </div>
        </div>
      )}

      <GridToolbarRow
        rows={rows}
        progress={progress}
        columns={columns}
        filterColId={filterColId}
        setFilterColId={setFilterColId}
        filterCol={filterCol}
        filterVal={filterVal}
        setFilterVal={setFilterVal}
        valueTest={valueTest}
        sort={sort}
        setSort={setSort}
        fileQuery={fileQuery}
        setFileQuery={setFileQuery}
        quickFilter={quickFilter}
        setQuickFilter={setQuickFilter}
        pct={pct}
        toCheck={toCheck}
      />

      <GridBody
        gridId={gridId}
        review={review}
        selected={selected}
        setSelected={setSelected}
        setAddFilesOpen={setAddFilesOpen}
        grid={grid}
        rows={rows}
        setColMenu={setColMenu}
        columns={columns}
        sort={sort}
        filteredRows={filteredRows}
        gridTable={gridTable}
        handleAskAgain={handleAskAgain}
        setPickedArtifacts={setPickedArtifacts}
        handleRemoveRow={handleRemoveRow}
        applyRows={applyRows}
        selectedCellSig={selectedCellSig}
        openDoc={openDoc}
      />

      {reviewing && rows.length > 0 && columns.length > 0 && (
        <GridReview
          grid={grid}
          me={me.principal_id}
          rows={reviewRows}
          place={reviewPlace}
          onPlace={setReviewPlace}
          onClose={() => {
            setSelected(null);
            navigate({ view: "grid", gridId });
          }}
          onRowsUpdated={applyRows}
          onAskAgain={handleAskAgain}
        />
      )}

      {colMenu && (
        <ColumnMenu
          setEditCol={setEditCol}
          grid={grid}
          colMenu={colMenu}
          setColMenu={setColMenu}
          columns={columns}
          handleAskAgain={handleAskAgain}
          handleMoveCol={handleMoveCol}
          handleRemoveCol={handleRemoveCol}
        />
      )}

      <AddFilesDialog
        addFilesOpen={addFilesOpen}
        setAddFilesOpen={setAddFilesOpen}
        grid={grid}
        pickedArtifacts={pickedArtifacts}
        setPickedArtifacts={setPickedArtifacts}
        addingFiles={addingFiles}
        handleConfirmAddFiles={handleConfirmAddFiles}
        filesReload={filesReload}
        setFilesReload={setFilesReload}
        existingArtifactIds={existingArtifactIds}
      />

      <AddQuestionDialog
        addColOpen={addColOpen}
        setAddColOpen={setAddColOpen}
        gridEdits={gridEdits}
        questionSets={questionSets}
      />

      <EditQuestionDialog
        editCol={editCol}
        setEditCol={setEditCol}
        savingCol={savingCol}
        handleSaveEditCol={handleSaveEditCol}
      />

      <SaveQuestionSetDialog
        saveSetOpen={saveSetOpen}
        setSaveSetOpen={setSaveSetOpen}
        grid={grid}
        columns={columns}
        gridRemovals={gridRemovals}
      />
    </div>
  );
}
