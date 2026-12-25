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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import { api, ApiError, live } from "@/lib/api";
import type { FeatureViewProps } from "@/lib/features";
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
import { valueFilter } from "@/lib/grid-filter";
import { cn } from "@/lib/utils";
import { Button } from "../ui/primitives";
import { closeEvidencePanel, useOpenEvidence } from "../viewers/EvidenceViewer";
import { BulkUploader } from "./BulkUploader";
import { CellInspector } from "./CellInspector";
import { emptyQuestion, SingleQuestionForm } from "./QuestionEditor";
import { RoomFilePicker } from "./RoomFilePicker";
import "./grids.css";

const ROW_HEIGHT = 48;
const COL_WIDTH = 196;
const FIRST_COL_WIDTH = 250;
const ROW_OVERSCAN = 8;
const COL_OVERSCAN = 3;

type QuickFilter = "all" | "flagged" | "unanswered" | "failed";
type SortState = { key: "file" | string; dir: "asc" | "desc" } | null;

function confidenceTooltip(cell: GridCellBrief): string {
  if (cell.checked_by_person === "correction") return "Corrected by a team member";
  if (cell.checked_by_person === "confirmation") return "Confirmed by a team member";
  if (cell.flag === "check") return cell.flag_reason || "Couldn't confirm this answer in the document";
  if (cell.confidence === "high") return "High confidence — quote and figure checked in the document";
  if (cell.confidence === "medium") return "Medium confidence — check the quoted passage to be sure";
  if (cell.confidence === "low") return "Low confidence — open the source to verify";
  return "";
}

function compareCells(
  a: GridCellBrief | undefined,
  b: GridCellBrief | undefined,
  col: GridColumn,
  dir: 1 | -1,
): number {
  const aHas = a?.stated === true;
  const bHas = b?.stated === true;
  if (aHas !== bHas) return aHas ? -1 : 1; // Always keep missing/not-stated at bottom
  if (!aHas) return 0;
  if (col.answer_type === "number" && typeof a?.value === "number" && typeof b?.value === "number") {
    return (a.value - b.value) * dir;
  }
  if (col.answer_type === "date" && typeof a?.value === "string" && typeof b?.value === "string") {
    return a.value.localeCompare(b.value) * dir;
  }
  if (col.answer_type === "yes_no" && typeof a?.value === "boolean" && typeof b?.value === "boolean") {
    return (Number(a.value) - Number(b.value)) * dir;
  }
  return String(a?.text ?? "").localeCompare(String(b?.text ?? "")) * dir;
}

export function GridView({
  gridId,
  navigate,
  signInCount = 0,
  onAuthExpired,
}: FeatureViewProps & {
  gridId: string;
  /** Goes up when the person signs in again on an open page, which is when a closed live connection can open again. */
  signInCount?: number;
  onAuthExpired?: () => void;
}) {
  const openEvidence = useOpenEvidence();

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
  const keysRef = useRef<{ rowsKey: string; colsKey: string }>({ rowsKey: "", colsKey: "" });
  const refreshingRef = useRef(false);
  const fullLoadsRef = useRef(0);
  /** A change was announced while rows were being read. They may predate it, so read once more afterwards. */
  const missedRef = useRef(false);
  const refreshRef = useRef<() => void>(() => undefined);
  const probeTimesRef = useRef<number[]>([]);
  const signInSeenRef = useRef(signInCount);
  const onAuthExpiredRef = useRef(onAuthExpired);
  onAuthExpiredRef.current = onAuthExpired;

  // Filters & sort
  const [fileQuery, setFileQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [filterColId, setFilterColId] = useState("");
  const [filterVal, setFilterVal] = useState("");
  const [sort, setSort] = useState<SortState>(null);

  // Selection & phone file index
  const [selected, setSelected] = useState<{ rowId: string; columnId: string } | null>(null);
  const [phoneRowIdx, setPhoneRowIdx] = useState(0);

  // Rename grid inline
  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState("");
  const renameDoneRef = useRef(false);

  // Virtualization scroll state
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scrollState, setScrollState] = useState({ top: 0, left: 0, width: 1000, height: 600 });

  // Column & Ask-again menus
  const [colMenu, setColMenu] = useState<{ col: GridColumn; x: number; y: number } | null>(null);
  const [askMenuOpen, setAskMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Modals
  const [addFilesOpen, setAddFilesOpen] = useState(false);
  const [filesReload, setFilesReload] = useState(0);
  const [pickedArtifacts, setPickedArtifacts] = useState<string[]>([]);
  const [addingFiles, setAddingFiles] = useState(false);

  const [addColOpen, setAddColOpen] = useState(false);
  const [newColDraft, setNewColDraft] = useState<GridQuestion>(emptyQuestion);
  const [questionSets, setQuestionSets] = useState<QuestionSet[]>([]);
  const [addingCol, setAddingCol] = useState(false);

  const [editCol, setEditCol] = useState<{ columnId: string; draft: GridQuestion } | null>(null);
  const [savingCol, setSavingCol] = useState(false);

  const [saveSetOpen, setSaveSetOpen] = useState(false);
  const [saveSetName, setSaveSetName] = useState("");
  const [saveSetDesc, setSaveSetDesc] = useState("");
  const [saveSetShare, setSaveSetShare] = useState(false);
  const [savingSet, setSavingSet] = useState(false);

  // Close any floating source panel when selecting another cell or opening a grid dialog.
  useEffect(() => {
    if (selected || addFilesOpen || addColOpen || editCol || saveSetOpen) {
      closeEvidencePanel();
    }
  }, [selected?.rowId, selected?.columnId, addFilesOpen, addColOpen, editCol, saveSetOpen]);

  const catchUp = useCallback(() => {
    if (!missedRef.current || refreshingRef.current || fullLoadsRef.current > 0) return;
    missedRef.current = false;
    refreshRef.current();
  }, []);

  const loadFull = useCallback(async () => {
    fullLoadsRef.current += 1;
    try {
      const [g, rPage] = await Promise.all([
        gridsApi.getGrid(gridId),
        gridsApi.loadAllRows(gridId),
      ]);
      setGrid(g);
      setRows(rPage.rows);
      setProgress(rPage.progress);
      cursorRef.current = rPage.cursor;
      keysRef.current = { rowsKey: rPage.rows_key, colsKey: rPage.columns_key };
      setError(null);
      setAccessLost(false);
      setLoading(false);
    } catch (err) {
      setLoading(false);
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
        setAccessLost(true);
      } else {
        setError((err as Error).message || "Could not load this review grid.");
      }
    } finally {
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
      if (
        delta.rows_key !== keysRef.current.rowsKey ||
        delta.columns_key !== keysRef.current.colsKey
      ) {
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
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
        setAccessLost(true);
      }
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

  // Live updates through the space's live WebSocket channel
  useEffect(() => {
    if (!grid?.space_id || accessLost) return;
    const handle = live(grid.space_id, (u) => {
      if (u.closedCode === 4403 || u.closedCode === 4404) {
        setAccessLost(true);
        return;
      }
      if (u.closedCode === 4401) {
        // The session ran out. Try again if it is still good (at most twice in 10 seconds), otherwise ask to sign in.
        const now = Date.now();
        probeTimesRef.current = probeTimesRef.current.filter((t) => now - t < 10_000);
        if (probeTimesRef.current.length >= 2) {
          onAuthExpiredRef.current?.();
          return;
        }
        probeTimesRef.current.push(now);
        void api
          .me()
          .then(() => handle.reconnect())
          .catch(() => onAuthExpiredRef.current?.());
        return;
      }
      if (u.reconnected) {
        void loadFull();
        return;
      }
      if (u.space_event?.kind === "grid" || u.space_event?.kind === "file_text") {
        void refreshChanges();
      }
    });
    // A new connection only tells of what happens from now on.
    if (signInSeenRef.current !== signInCount) {
      signInSeenRef.current = signInCount;
      void loadFull();
    }
    return () => handle.close();
  }, [grid?.space_id, accessLost, loadFull, refreshChanges, signInCount]);

  // Gentle fallback polling while work is open or files are still reading
  const isActive =
    progress.open > 0 || rows.some((r) => r.text_state === "waiting" || r.text_state === "reading");
  useEffect(() => {
    if (!grid || !isActive || accessLost) return;
    const t = window.setInterval(() => void refreshChanges(), 4000);
    return () => window.clearInterval(t);
  }, [grid, isActive, accessLost, refreshChanges]);

  // Measure viewport for virtualization
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const sync = () =>
      setScrollState((prev) => ({
        ...prev,
        width: el.clientWidth || 1000,
        height: el.clientHeight || 600,
      }));
    sync();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(el);
    window.addEventListener("resize", sync);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [loading, selected]);

  // Close menus on outside click / Escape
  useEffect(() => {
    if (!colMenu && !askMenuOpen) return;
    const onDoc = () => {
      setColMenu(null);
      setAskMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setColMenu(null);
        setAskMenuOpen(false);
      }
    };
    window.addEventListener("click", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [colMenu, askMenuOpen]);

  const columns = grid?.columns ?? [];

  const filterCol = filterColId ? columns.find((c) => c.column_id === filterColId) : undefined;
  const valueTest = useMemo(
    () => (filterCol ? valueFilter(filterVal, filterCol) : null),
    [filterCol, filterVal],
  );

  const filteredRows = useMemo(() => {
    const fq = fileQuery.trim().toLowerCase();
    let list = rows.filter((r) => {
      if (fq && !r.name.toLowerCase().includes(fq)) return false;
      const cells = Object.values(r.cells);
      if (quickFilter === "flagged" && !cells.some((c) => Boolean(c.flag))) return false;
      if (
        quickFilter === "unanswered" &&
        !columns.some((col) => {
          const c = r.cells[col.column_id];
          return !c || c.stated === false || c.state !== "answered";
        })
      ) {
        return false;
      }
      if (
        quickFilter === "failed" &&
        r.text_state !== "failed" &&
        r.text_state !== "no_text" &&
        !cells.some((c) => c.state === "failed" || Boolean(c.error))
      ) {
        return false;
      }
      if (filterCol && valueTest && !valueTest.test(r.cells[filterCol.column_id])) return false;
      return true;
    });

    if (sort) {
      const dir: 1 | -1 = sort.dir === "asc" ? 1 : -1;
      list = [...list];
      if (sort.key === "file") {
        list.sort((a, b) => a.name.localeCompare(b.name) * dir);
      } else {
        const col = columns.find((c) => c.column_id === sort.key);
        if (col) {
          list.sort((a, b) => compareCells(a.cells[col.column_id], b.cells[col.column_id], col, dir));
        }
      }
    }
    return list;
  }, [rows, columns, fileQuery, quickFilter, filterCol, valueTest, sort]);

  // Keep phone row index in bounds
  useEffect(() => {
    if (phoneRowIdx >= filteredRows.length && filteredRows.length > 0) {
      setPhoneRowIdx(filteredRows.length - 1);
    }
  }, [filteredRows.length, phoneRowIdx]);

  // Virtualization windows
  const totalHeight = 44 + filteredRows.length * ROW_HEIGHT;
  const totalWidth = FIRST_COL_WIDTH + columns.length * COL_WIDTH;

  const startRow = Math.max(0, Math.floor(scrollState.top / ROW_HEIGHT) - ROW_OVERSCAN);
  const endRow = Math.min(
    filteredRows.length,
    Math.ceil((scrollState.top + scrollState.height) / ROW_HEIGHT) + ROW_OVERSCAN,
  );

  const visibleColsWidth = Math.max(200, scrollState.width - FIRST_COL_WIDTH);
  const startCol = Math.max(0, Math.floor(scrollState.left / COL_WIDTH) - COL_OVERSCAN);
  const endCol = Math.min(
    columns.length,
    Math.ceil((scrollState.left + visibleColsWidth) / COL_WIDTH) + COL_OVERSCAN,
  );

  const scrollCellIntoView = useCallback((rIdx: number, cIdx: number) => {
    const el = viewportRef.current;
    if (!el) return;
    const cellTop = rIdx * ROW_HEIGHT;
    const cellBottom = cellTop + ROW_HEIGHT;
    const viewH = el.clientHeight - 44;
    if (cellTop < el.scrollTop) el.scrollTop = cellTop;
    else if (cellBottom > el.scrollTop + viewH) el.scrollTop = Math.max(0, cellBottom - viewH);

    const cellLeft = cIdx * COL_WIDTH;
    const cellRight = cellLeft + COL_WIDTH;
    const viewW = el.clientWidth - FIRST_COL_WIDTH;
    if (cellLeft < el.scrollLeft) el.scrollLeft = cellLeft;
    else if (cellRight > el.scrollLeft + viewW) el.scrollLeft = Math.max(0, cellRight - viewW);
  }, []);

  // Keyboard navigation across the spreadsheet
  const handleGridKeyDown = (e: React.KeyboardEvent) => {
    if (!filteredRows.length || !columns.length) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
      return;
    }
    const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Escape"];
    if (!keys.includes(e.key)) return;

    if (e.key === "Escape") {
      if (selected) {
        e.preventDefault();
        setSelected(null);
      }
      return;
    }

    e.preventDefault();
    let rIdx = selected ? filteredRows.findIndex((r) => r.row_id === selected.rowId) : 0;
    let cIdx = selected ? columns.findIndex((c) => c.column_id === selected.columnId) : 0;
    if (rIdx < 0) rIdx = 0;
    if (cIdx < 0) cIdx = 0;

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
      scrollCellIntoView(rIdx, cIdx);
    }
  };

  // Actions
  const toggleSort = (key: "file" | string) => {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: "asc" };
      if (prev.dir === "asc") return { key, dir: "desc" };
      return null;
    });
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (renameDoneRef.current) return; // Enter and Escape also blur the field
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
          if (replace) {
            await handleAskAgain({ ...opts, replace_corrections: true });
            return;
          }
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

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await gridsApi.exportExcel(gridId, true);
      if (res.saved) {
        toast.success(`Downloaded ${res.filename} and saved a copy in ${grid?.space_name}`);
      } else {
        toast.success(res.saveReason ? `Downloaded ${res.filename}. ${res.saveReason}` : `Downloaded ${res.filename}`);
        if (res.saveReason) {
          setGrid((prev) =>
            prev ? { ...prev, can_save_export: false, export_save_reason: res.saveReason } : prev,
          );
        }
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not export to Excel");
    } finally {
      setExporting(false);
    }
  };

  const openAddFiles = () => {
    if (!grid) return;
    setPickedArtifacts([]);
    setAddFilesOpen(true);
  };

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

  const openAddCol = () => {
    setNewColDraft(emptyQuestion());
    setAddColOpen(true);
    void gridsApi.listQuestionSets().then(setQuestionSets).catch(() => undefined);
  };

  const handleAddSingleCol = async () => {
    if (addingCol || !newColDraft.title.trim() || !newColDraft.question.trim()) return;
    setAddingCol(true);
    try {
      await gridsApi.addColumns(gridId, [{ ...newColDraft, title: newColDraft.title.trim(), question: newColDraft.question.trim() }]);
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
    if (!fresh.length) {
      toast.info("All questions in that set are already in this grid.");
      return;
    }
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

  const handleSaveEditCol = async () => {
    if (!editCol || savingCol) return;
    setSavingCol(true);
    try {
      const res = await gridsApi.patchColumn(gridId, editCol.columnId, editCol.draft);
      setEditCol(null);
      await loadFull();
      if (res.should_ask_again && grid?.can_ask) {
        if (await confirmDialog({ title: "Ask this question again?", body: "The wording changed. The agent will answer it again for every file.", confirm: "Ask again" })) {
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

  const handleRemoveCol = async (col: GridColumn) => {
    if (!(await confirmDialog({ title: `Remove column “${col.title}”?`, body: "All its answers are removed from this grid too.", confirm: "Remove", danger: true }))) return;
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
    if (!(await confirmDialog({ title: `Remove “${row.name}” from this grid?`, body: "The file itself stays in the room.", confirm: "Remove", danger: true }))) return;
    try {
      await gridsApi.removeRow(gridId, row.row_id);
      if (selected?.rowId === row.row_id) setSelected(null);
      toast.success(`Removed “${row.name}”`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove file");
    }
  };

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

  // Permission-lost / error / loading states
  if (accessLost) {
    return (
      <div className="grids-page">
        <div className="grids-scroll">
          <div className="grids-inner">
            <div className="grids-empty">
              <AlertTriangle size={28} style={{ color: "var(--warn-ink)" }} />
              <h2>This review grid isn&apos;t available</h2>
              <p>It may have been deleted, or you may no longer have access to this space.</p>
              <Button variant="outline" onClick={() => navigate({ view: "grids" })}>
                <ArrowLeft size={14} /> Back to Data rooms
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="grids-page">
        <div className="grids-scroll">
          <div className="grids-inner">
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Loader2 size={15} className="animate-spin" /> Loading review grid…
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !grid) {
    return (
      <div className="grids-page">
        <div className="grids-scroll">
          <div className="grids-inner">
            <div className="alert-box" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <span>{error || "Could not load this review grid."}</span>
              <div style={{ display: "flex", gap: 6 }}>
                <Button size="sm" variant="outline" onClick={() => void loadFull()}>
                  <RefreshCw size={12} /> Try again
                </Button>
                <Button size="sm" variant="ghost" onClick={() => navigate({ view: "grids" })}>
                  Back
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const pct = progress.files > 0 ? Math.round((progress.files_done / progress.files) * 100) : 100;
  const existingArtifactIds = new Set(rows.map((r) => r.artifact_id));
  const phoneRow = filteredRows[phoneRowIdx];
  const exportSaveReason = grid.export_save_reason || "";
  const canSaveExport = grid.can_save_export !== false && !exportSaveReason;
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

  return (
    <div className="grid-workspace">
      {/* Topbar */}
      <header className="grid-topbar">
        <div className="grid-topbar-left">
          <Button
            size="icon"
            variant="ghost"
            title="Back to Data rooms"
            aria-label="Back to Data rooms"
            onClick={() => navigate({ view: "grids" })}
          >
            <ArrowLeft size={16} />
          </Button>
          {renaming ? (
            <form onSubmit={(e) => void handleRename(e)} style={{ flex: "0 1 320px" }}>
              <input
                autoFocus
                className="grids-input"
                value={renameVal}
                maxLength={160}
                onChange={(e) => setRenameVal(e.target.value)}
                onBlur={(e) => void handleRename(e)}
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  e.preventDefault();
                  renameDoneRef.current = true;
                  setRenaming(false);
                }}
                aria-label="Grid name"
              />
            </form>
          ) : (
            <button
              type="button"
              className="grid-title-btn"
              title={`${grid.title} — click to rename`}
              onClick={() => {
                if (!grid.can_edit) return;
                setRenameVal(grid.title);
                renameDoneRef.current = false;
                setRenaming(true);
              }}
            >
              {grid.title}
            </button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="max-w-full min-w-0"
            onClick={() => navigate({ view: "space", spaceId: grid.space_id })}
            title={`Open ${grid.space_name}`}
          >
            <span className="truncate" style={{ maxWidth: "min(140px, 45vw)" }}>
              {grid.space_name}
            </span>
            <ExternalLink size={11} className="shrink-0" />
          </Button>
        </div>

        <div className="grid-topbar-actions">
          {progress.open > 0 && (
            <Button size="sm" variant="outline" onClick={() => void handleStop()}>
              <Square size={11} /> Stop
            </Button>
          )}
          {grid.can_ask && (
            <Button size="sm" variant="outline" onClick={() => void openAddFiles()}>
              <FilePlus size={13} /> Add files
            </Button>
          )}
          {grid.can_ask && (
            <Button size="sm" variant="outline" onClick={openAddCol}>
              <Plus size={13} /> Add question
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            title="Save these columns as a reusable question set"
            onClick={() => {
              setSaveSetName(`${grid.title} questions`);
              setSaveSetDesc("");
              setSaveSetShare(false);
              setSaveSetOpen(true);
            }}
          >
            <Bookmark size={13} /> Save questions
          </Button>
          {grid.can_ask && (
            <div style={{ position: "relative" }}>
              <Button
                size="sm"
                variant="outline"
                onClick={(e) => {
                  e.stopPropagation();
                  setAskMenuOpen((o) => !o);
                }}
              >
                <RefreshCw size={12} /> Ask again
              </Button>
              {askMenuOpen && (
                <div
                  className="grid-col-menu"
                  style={{ position: "absolute", right: 0, top: "calc(100% + 4px)" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="grid-menu-item"
                    onClick={() => {
                      setAskMenuOpen(false);
                      void handleAskAgain({ only: "failed" });
                    }}
                  >
                    Ask failed cells again
                  </button>
                  <button
                    type="button"
                    className="grid-menu-item"
                    onClick={() => {
                      setAskMenuOpen(false);
                      void handleAskAgain({ only: "flagged" });
                    }}
                  >
                    Ask flagged cells again
                  </button>
                  <button
                    type="button"
                    className="grid-menu-item"
                    onClick={() => {
                      setAskMenuOpen(false);
                      void handleAskAgain({ only: "not_stated" });
                    }}
                  >
                    Ask “Not stated” cells again
                  </button>
                  <button
                    type="button"
                    className="grid-menu-item"
                    onClick={async () => {
                      setAskMenuOpen(false);
                      if (await confirmDialog({ title: "Ask every cell in this grid again?", body: "Cells a person corrected are kept.", confirm: "Ask again" })) {
                        void handleAskAgain({ only: "all" });
                      }
                    }}
                  >
                    Ask all cells again
                  </button>
                </div>
              )}
            </div>
          )}
          <Button
            size="sm"
            variant="accent"
            disabled={exporting}
            title={exportSaveReason || "Export review grid to Excel"}
            data-testid="grid-export-excel"
            onClick={() => void handleExport()}
          >
            <Download size={13} /> {exporting ? "Exporting…" : canSaveExport ? "Export Excel" : "Download Excel"}
          </Button>
        </div>
      </header>

      {(grid.notice || exportSaveReason) && (
        <div className="grid-notice-banner" role="status" data-testid="grid-export-notice">
          <AlertTriangle size={14} className="shrink-0" style={{ marginTop: 2 }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
            {grid.notice && <span>{grid.notice}</span>}
            {exportSaveReason && <span>{exportSaveReason}</span>}
          </div>
        </div>
      )}

      {/* Filter, Value-Filter & Progress bar */}
      <div className="grid-filterbar">
        <div className="grid-filter-group">
          <div className="grids-input-wrap" style={{ maxWidth: 170, flex: "0 1 170px" }}>
            <Search size={12} />
            <input
              className="grids-input with-icon"
              style={{ height: 28, fontSize: 12 }}
              value={fileQuery}
              onChange={(e) => setFileQuery(e.target.value)}
              placeholder="Filter files…"
              aria-label="Filter files"
            />
          </div>
          {(
            [
              { id: "all", label: `All (${rows.length})` },
              { id: "flagged", label: `Flagged (${progress.flagged})` },
              { id: "unanswered", label: "Unanswered" },
              { id: "failed", label: `Failed${progress.files_failed ? ` (${progress.files_failed})` : ""}` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              className={cn("grid-filter-pill", quickFilter === f.id && "on")}
              onClick={() => setQuickFilter(f.id)}
            >
              {f.label}
            </button>
          ))}

          {/* Filter by column value */}
          {columns.length > 0 && (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <select
                className="grids-select"
                style={{ height: 28, fontSize: 12, maxWidth: 155 }}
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
                <input
                  className="grids-input"
                  style={{ height: 28, width: 120, fontSize: 12 }}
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
              )}
              {valueTest?.problem && (
                <span id="grid-filter-problem" className="lbl" role="status" style={{ color: "var(--warn-ink)" }}>
                  {valueTest.problem}
                </span>
              )}
            </div>
          )}

          {sort && (
            <button
              type="button"
              className="grid-filter-pill on"
              onClick={() => setSort(null)}
              title="Clear sorting"
            >
              Sorted: {sort.key === "file" ? "File" : columns.find((c) => c.column_id === sort.key)?.title ?? ""}{" "}
              {sort.dir === "asc" ? "↑" : "↓"}
              <X size={11} />
            </button>
          )}
        </div>

        <div className="grid-progress-inline" data-testid="grid-progress-summary">
          {progress.open > 0 && <Loader2 size={12} className="animate-spin" style={{ color: "var(--brand-accent)" }} />}
          <span>
            {progress.files === 0
              ? "No files yet"
              : `${progress.files_done.toLocaleString()} of ${progress.files.toLocaleString()} files done`}
            {progress.flagged > 0 ? ` · ${progress.flagged.toLocaleString()} flagged` : ""}
          </span>
          {progress.files > 0 && (
            <div className="grid-progress-track" style={{ width: 84 }}>
              <div
                className={cn("grid-progress-fill", progress.open === 0 && "done")}
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Main Stage: Virtualized Grid (Desktop) + Phone Card View + Cell Inspector */}
      <div className="grid-stage">
        {rows.length === 0 ? (
          <div className="grids-scroll" style={{ flex: 1 }}>
            <div className="grids-inner">
              <div className="grids-empty">
                <FilePlus size={28} style={{ color: "var(--muted-text)" }} />
                <h2>No files in this grid yet</h2>
                <p>Add files from {grid.space_name} or upload a batch to start answering your {columns.length} questions.</p>
                {grid.can_ask && (
                  <Button variant="accent" onClick={() => void openAddFiles()}>
                    <FilePlus size={14} /> Add files
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Virtualized 2D Grid */}
            <div
              ref={viewportRef}
              className="grid-table-viewport"
              tabIndex={0}
              role="grid"
              aria-label={grid.title}
              aria-rowcount={filteredRows.length + 1}
              aria-colcount={columns.length + 1}
              onKeyDown={handleGridKeyDown}
              onScroll={(e) => {
                const t = e.currentTarget;
                setScrollState((prev) => ({
                  ...prev,
                  top: t.scrollTop,
                  left: t.scrollLeft,
                }));
              }}
            >
              <div
                className="grid-virtual-canvas"
                style={{ width: totalWidth, height: Math.max(totalHeight, 240) }}
              >
                {/* Sticky Header Row */}
                <div className="grid-header-row" role="row" style={{ width: totalWidth }}>
                  <div className="grid-corner-cell" role="columnheader" style={{ width: FIRST_COL_WIDTH }}>
                    <button
                      type="button"
                      className="grid-col-sort-btn"
                      onClick={() => toggleSort("file")}
                    >
                      <span>File ({filteredRows.length})</span>
                      {sort?.key === "file" && (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    </button>
                  </div>

                  {columns.slice(startCol, endCol).map((col, offset) => {
                    const ci = startCol + offset;
                    return (
                      <div
                        key={col.column_id}
                        role="columnheader"
                        className="grid-col-header"
                        style={{ left: FIRST_COL_WIDTH + ci * COL_WIDTH, width: COL_WIDTH }}
                        title={col.question}
                      >
                        <button
                          type="button"
                          className="grid-col-sort-btn"
                          onClick={() => toggleSort(col.column_id)}
                        >
                          <span>{col.title}</span>
                          {col.unit && <span className="grid-col-unit">({col.unit})</span>}
                          {sort?.key === col.column_id &&
                            (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                        </button>
                        {grid.can_edit && (
                          <Button
                            size="icon"
                            variant="ghost"
                            style={{ width: 24, height: 24 }}
                            aria-label={`Column options for ${col.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setColMenu({ col, x: Math.min(rect.left, window.innerWidth - 200), y: rect.bottom + 4 });
                            }}
                          >
                            <MoreHorizontal size={13} />
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Virtualized Rows */}
                {filteredRows.length === 0 ? (
                  <div className="lbl" style={{ padding: "28px 18px" }}>
                    No files match the current filter.
                  </div>
                ) : (
                  filteredRows.slice(startRow, endRow).map((row, rOffset) => {
                    const ri = startRow + rOffset;
                    const top = 44 + ri * ROW_HEIGHT;
                    return (
                      <div
                        key={row.row_id}
                        role="row"
                        className={cn("grid-row-abs", ri % 2 === 1 && "alt")}
                        style={{ top, width: totalWidth }}
                      >
                        {/* Sticky File Cell */}
                        <div className="grid-file-cell" role="rowheader" style={{ width: FIRST_COL_WIDTH }}>
                          <div className="grid-file-main">
                            <div className="grid-file-name" title={row.name}>
                              {row.name}
                            </div>
                            <div className="grid-file-sub">
                              {row.text_state === "waiting" && <span>Waiting to read…</span>}
                              {row.text_state === "reading" && (
                                <span>Reading{row.pages_read ? ` p. ${row.pages_read}` : "…"}</span>
                              )}
                              {row.text_state === "no_text" && (
                                <span style={{ color: "var(--warn-ink)" }}>Scan (no text)</span>
                              )}
                              {row.text_state === "failed" && (
                                <span style={{ color: "var(--alert-ink)" }}>Couldn&apos;t read</span>
                              )}
                              {row.text_state === "ready" && (
                                <span>
                                  {row.kind.toUpperCase()}
                                  {row.page_count ? ` · ${row.page_count.toLocaleString()}p` : ""}
                                </span>
                              )}
                              {row.notice && (
                                <span title={row.notice} style={{ color: "var(--warn-ink)" }}>
                                  · Partial
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="grid-file-actions">
                            <Button
                              size="icon"
                              variant="ghost"
                              style={{ width: 24, height: 24 }}
                              title="Open document"
                              aria-label={`Open ${row.name}`}
                              onClick={() =>
                                openEvidence(
                                  {
                                    server: "room_files",
                                    object_ref: row.artifact_id,
                                    artifact_id: row.artifact_id,
                                  },
                                  { spaceId: grid.space_id },
                                )
                              }
                            >
                              <FileText size={12} />
                            </Button>
                            {grid.can_ask && (
                              <Button
                                size="icon"
                                variant="ghost"
                                style={{ width: 24, height: 24 }}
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
                                style={{ width: 24, height: 24 }}
                                title="Remove file from grid"
                                aria-label={`Remove ${row.name}`}
                                onClick={() => void handleRemoveRow(row)}
                              >
                                <Trash2 size={12} />
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* Virtualized Data Cells */}
                        {columns.slice(startCol, endCol).map((col, cOffset) => {
                          const ci = startCol + cOffset;
                          const cell = row.cells[col.column_id];
                          const isSelected =
                            selected?.rowId === row.row_id && selected?.columnId === col.column_id;
                          const isCheckFlag = cell?.flag === "check";
                          const isFlagged = Boolean(cell?.flag) && !isCheckFlag;
                          const tip = cell ? confidenceTooltip(cell) : "";
                          return (
                            <div
                              key={col.column_id}
                              role="gridcell"
                              aria-selected={isSelected}
                              className={cn(
                                "grid-data-cell",
                                isFlagged && "flagged",
                                isCheckFlag && "check-flagged",
                                isSelected && "selected",
                              )}
                              style={{ left: FIRST_COL_WIDTH + ci * COL_WIDTH, width: COL_WIDTH }}
                              title={cell?.flag_reason || cell?.error || cell?.text || tip}
                              onClick={() => setSelected({ rowId: row.row_id, columnId: col.column_id })}
                            >
                              <div className="grid-cell-top">
                                {cell?.stated !== undefined ? (
                                  <span
                                    className={cn(
                                      "grid-cell-val",
                                      col.answer_type === "number" && cell.stated && "num",
                                      cell.stated === false && "muted",
                                    )}
                                  >
                                    {cell.text}
                                  </span>
                                ) : cell?.state === "running" ? (
                                  <span className="grid-cell-val muted" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                    <Loader2 size={11} className="animate-spin" /> Reading…
                                  </span>
                                ) : cell?.state === "queued" ? (
                                  <span className="grid-cell-val muted">Queued</span>
                                ) : cell?.state === "failed" ? (
                                  <span className="grid-cell-val err">{cell.error || "Failed"}</span>
                                ) : cell?.state === "cancelled" ? (
                                  <span className="grid-cell-val muted">Stopped</span>
                                ) : (
                                  <span className="grid-cell-val muted">—</span>
                                )}

                                {cell?.flag && (
                                  <Flag
                                    size={11}
                                    className="shrink-0"
                                    style={{ color: isCheckFlag ? "var(--alert-ink)" : "var(--warn-ink)" }}
                                    aria-label={cell.flag_reason || "Flagged"}
                                  />
                                )}
                              </div>

                              {cell && (cell.where || cell.confidence || cell.checked_by_person) && (
                                <div className="grid-cell-bottom">
                                  <span
                                    style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                                    title={tip}
                                  >
                                    {cell.checked_by_person ? (
                                      <Check size={11} style={{ color: "var(--ok)" }} />
                                    ) : cell.confidence ? (
                                      <span className={cn("grid-conf-dot", cell.confidence)} />
                                    ) : null}
                                    <span>
                                      {cell.checked_by_person === "correction"
                                        ? "Corrected"
                                        : cell.checked_by_person === "confirmation"
                                          ? "Confirmed"
                                          : cell.confidence === "high"
                                            ? "High"
                                            : cell.confidence === "medium"
                                              ? "Medium"
                                              : cell.confidence === "low"
                                                ? "Low"
                                                : ""}
                                    </span>
                                  </span>
                                  {cell.where && (
                                    <button
                                      type="button"
                                      className="grid-source-chip"
                                      title={`Open ${cell.where}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const where = (cell.where ?? "").trim();
                                        const pageNum = /^p\.\s*(\d+)$/i.exec(where);
                                        const bang = where.lastIndexOf("!");
                                        const bareCell =
                                          !pageNum &&
                                          bang < 0 &&
                                          /^\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?$/i.test(where);
                                        openEvidence(
                                          {
                                            server: "room_files",
                                            object_ref: row.artifact_id,
                                            artifact_id: row.artifact_id,
                                            page: pageNum ? Number(pageNum[1]) : null,
                                            sheet:
                                              bang > 0
                                                ? where.slice(0, bang).trim()
                                                : !pageNum && !bareCell && where
                                                  ? where
                                                  : null,
                                            cell:
                                              bang > 0
                                                ? where.slice(bang + 1).trim()
                                                : bareCell
                                                  ? where
                                                  : null,
                                          },
                                          { spaceId: grid.space_id },
                                        );
                                      }}
                                    >
                                      {cell.where}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Phone layout: one file at a time */}
            <div className="grid-phone-view" data-testid="grid-phone-view">
              {filteredRows.length === 0 ? (
                <div className="lbl" style={{ padding: 12 }}>
                  No files match the current filter.
                </div>
              ) : (
                <>
                  <div className="grid-phone-nav">
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="Previous file"
                      disabled={phoneRowIdx <= 0}
                      onClick={() => setPhoneRowIdx((i) => Math.max(0, i - 1))}
                    >
                      <ChevronLeft size={15} />
                    </Button>
                    <select
                      className="grids-select"
                      style={{ flex: 1, minWidth: 0 }}
                      aria-label="Choose file"
                      value={phoneRowIdx}
                      onChange={(e) => setPhoneRowIdx(Number(e.target.value))}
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
                      onClick={() => setPhoneRowIdx((i) => Math.min(filteredRows.length - 1, i + 1))}
                    >
                      <ChevronRight size={15} />
                    </Button>
                  </div>

                  {phoneRow && (
                    <>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", minWidth: 0 }}>
                        <span className="lbl">
                          {phoneRow.kind.toUpperCase()}
                          {phoneRow.page_count ? ` · ${phoneRow.page_count} pages` : ""}
                        </span>
                        <div style={{ display: "flex", gap: 6 }}>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              openEvidence(
                                {
                                  server: "room_files",
                                  object_ref: phoneRow.artifact_id,
                                  artifact_id: phoneRow.artifact_id,
                                },
                                { spaceId: grid.space_id },
                              )
                            }
                          >
                            <FileText size={12} /> Open file
                          </Button>
                          {grid.can_ask && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleAskAgain({ row_ids: [phoneRow.row_id] })}
                            >
                              <RefreshCw size={12} /> Rerun
                            </Button>
                          )}
                        </div>
                      </div>

                      {columns.map((col) => {
                        const cell = phoneRow.cells[col.column_id];
                        return (
                          <button
                            key={col.column_id}
                            type="button"
                            className={cn(
                              "grid-phone-card",
                              cell?.flag === "check" && "check-flagged",
                              cell?.flag && cell.flag !== "check" && "flagged",
                            )}
                            onClick={() => setSelected({ rowId: phoneRow.row_id, columnId: col.column_id })}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, width: "100%" }}>
                              <span className="lbl" style={{ fontWeight: 600 }}>
                                {col.title}
                              </span>
                              {cell?.where && (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  className="grid-source-chip"
                                  title={`Open ${cell.where}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const where = (cell.where ?? "").trim();
                                    const pageNum = /^p\.\s*(\d+)$/i.exec(where);
                                    const bang = where.lastIndexOf("!");
                                    const bareCell =
                                      !pageNum &&
                                      bang < 0 &&
                                      /^\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?$/i.test(where);
                                    openEvidence(
                                      {
                                        server: "room_files",
                                        object_ref: phoneRow.artifact_id,
                                        artifact_id: phoneRow.artifact_id,
                                        page: pageNum ? Number(pageNum[1]) : null,
                                        sheet:
                                          bang > 0
                                            ? where.slice(0, bang).trim()
                                            : !pageNum && !bareCell && where
                                              ? where
                                              : null,
                                        cell:
                                          bang > 0
                                            ? where.slice(bang + 1).trim()
                                            : bareCell
                                              ? where
                                              : null,
                                      },
                                      { spaceId: grid.space_id },
                                    );
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      e.currentTarget.click();
                                    }
                                  }}
                                >
                                  {cell.where}
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                fontSize: 14,
                                fontWeight: 500,
                                color: cell?.stated === false ? "var(--muted-text)" : "var(--text)",
                                fontStyle: cell?.stated === false ? "italic" : "normal",
                                overflowWrap: "anywhere",
                              }}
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
                                style={{
                                  fontSize: 12,
                                  color: cell.flag === "check" ? "var(--alert-ink)" : "var(--warn-ink)",
                                }}
                              >
                                {cell.flag_reason}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </>
                  )}
                </>
              )}
            </div>
          </>
        )}

        {/* Selected Cell Side Panel */}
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
            onRowsUpdated={(updated) => {
              const byId = new Map(updated.map((r) => [r.row_id, r]));
              setRows((prev) => prev.map((r) => byId.get(r.row_id) ?? r));
              void refreshChanges();
            }}
            onAskAgain={handleAskAgain}
          />
        )}
      </div>

      {/* Column Context Menu */}
      {colMenu && (
        <div
          className="grid-col-menu"
          style={{ left: colMenu.x, top: colMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="grid-menu-item"
            onClick={() => {
              const { column_id, ...q } = colMenu.col;
              setEditCol({ columnId: column_id, draft: q });
              setColMenu(null);
            }}
          >
            <Pencil size={13} /> Edit question / flag rule
          </button>
          {grid.can_ask && (
            <button
              type="button"
              className="grid-menu-item"
              onClick={() => {
                const id = colMenu.col.column_id;
                setColMenu(null);
                void handleAskAgain({ column_ids: [id] });
              }}
            >
              <RefreshCw size={13} /> Ask this column again
            </button>
          )}
          <button
            type="button"
            className="grid-menu-item"
            disabled={columns[0]?.column_id === colMenu.col.column_id}
            onClick={() => {
              const id = colMenu.col.column_id;
              setColMenu(null);
              void handleMoveCol(id, -1);
            }}
          >
            <ArrowLeft size={13} /> Move left
          </button>
          <button
            type="button"
            className="grid-menu-item"
            disabled={columns[columns.length - 1]?.column_id === colMenu.col.column_id}
            onClick={() => {
              const id = colMenu.col.column_id;
              setColMenu(null);
              void handleMoveCol(id, 1);
            }}
          >
            <ArrowRight size={13} /> Move right
          </button>
          <button
            type="button"
            className="grid-menu-item danger"
            onClick={() => {
              const c = colMenu.col;
              setColMenu(null);
              void handleRemoveCol(c);
            }}
          >
            <Trash2 size={13} /> Remove column
          </button>
        </div>
      )}

      {/* Add Files Modal */}
      {addFilesOpen && (
        <div
          className="grids-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Add files to grid"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddFilesOpen(false);
          }}
        >
          <div className="grids-modal">
            <div className="grids-modal-head">
              <h2>Add files to {grid.title}</h2>
              <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setAddFilesOpen(false)}>
                <X size={15} />
              </Button>
            </div>
            <div className="grids-modal-body">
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
            </div>
            <div className="grids-modal-foot">
              <span className="lbl">
                {pickedArtifacts.length} file{pickedArtifacts.length === 1 ? "" : "s"} selected
              </span>
              <div style={{ display: "flex", gap: 8 }}>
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
            </div>
          </div>
        </div>
      )}

      {/* Add Question Modal */}
      {addColOpen && (
        <div
          className="grids-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Add question"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddColOpen(false);
          }}
        >
          <div className="grids-modal">
            <div className="grids-modal-head">
              <h2>Add a question</h2>
              <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setAddColOpen(false)}>
                <X size={15} />
              </Button>
            </div>
            <div className="grids-modal-body">
              <div className="lbl">Only the new question will be asked of each file; existing answers stay untouched.</div>
              <SingleQuestionForm
                value={newColDraft}
                onChange={setNewColDraft}
                submitLabel={addingCol ? "Adding…" : "Add question"}
                onSubmit={() => void handleAddSingleCol()}
                onCancel={() => setAddColOpen(false)}
              />
              {questionSets.length > 0 && (
                <div>
                  <div className="lbl" style={{ marginBottom: 6 }}>
                    Or append a saved / starter question set
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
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
          </div>
        </div>
      )}

      {/* Edit Question Modal */}
      {editCol && (
        <div
          className="grids-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Edit question"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditCol(null);
          }}
        >
          <div className="grids-modal">
            <div className="grids-modal-head">
              <h2>Edit question</h2>
              <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setEditCol(null)}>
                <X size={15} />
              </Button>
            </div>
            <div className="grids-modal-body">
              <div className="lbl">
                Changes to flag rules take effect immediately. Existing answers stay until you ask this question again.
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
          </div>
        </div>
      )}

      {/* Save Questions as Question Set Modal */}
      {saveSetOpen && (
        <div
          className="grids-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Save question set"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSaveSetOpen(false);
          }}
        >
          <div className="grids-modal sm">
            <div className="grids-modal-head">
              <h2>Save question set</h2>
              <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setSaveSetOpen(false)}>
                <X size={15} />
              </Button>
            </div>
            <form onSubmit={(e) => void handleSaveQuestionsAsSet(e)}>
              <div className="grids-modal-body">
                <div>
                  <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                    Name
                  </label>
                  <input
                    className="grids-input"
                    value={saveSetName}
                    maxLength={120}
                    onChange={(e) => setSaveSetName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                    Description (optional)
                  </label>
                  <input
                    className="grids-input"
                    value={saveSetDesc}
                    maxLength={400}
                    onChange={(e) => setSaveSetDesc(e.target.value)}
                  />
                </div>
                <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={saveSetShare}
                    onChange={(e) => setSaveSetShare(e.target.checked)}
                  />
                  Share with members of {grid.space_name}
                </label>
                <div className="lbl">Saves all {columns.length} columns in this grid for reuse.</div>
              </div>
              <div className="grids-modal-foot">
                <span />
                <div style={{ display: "flex", gap: 8 }}>
                  <Button variant="ghost" onClick={() => setSaveSetOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="accent" disabled={savingSet || !saveSetName.trim()}>
                    {savingSet ? "Saving…" : "Save set"}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
