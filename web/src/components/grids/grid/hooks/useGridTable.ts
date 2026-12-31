import type { GridRow, GridColumn } from "@/lib/grids/grid-types";
import { useVirtualizer } from "@tanstack/react-virtual";
import { type Dispatch, type SetStateAction, useRef, useMemo, useState, useEffect } from "react";
import type { ReviewPlace } from "../../review/grid-review-types";
import { type SortState, COL_WIDTH, FIRST_COL_WIDTH } from "../grid-types";

export const HEADER_HEIGHT = 44;
export const ROW_HEIGHT = 48;
export const ROW_OVERSCAN = 8;
export const COL_OVERSCAN = 3;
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
type UseGridWindowOptions = {
  review: (place?: ReviewPlace | null) => void;
  selected: { rowId: string; columnId: string } | null;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  columns: GridColumn[];
  setSort: Dispatch<SetStateAction<SortState>>;
  filteredRows: GridRow[];
};

function useGridWindow({
  review,
  selected,
  setSelected,
  columns,
  setSort,
  filteredRows,
}: UseGridWindowOptions) {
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

export function useGridTable({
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
  const {
    phoneRowIdx,
    setPhoneRowIdx,
    setViewportEl,
    virtualRows,
    virtualCols,
    totalHeight,
    totalWidth,
    handleGridKeyDown,
    toggleSort,
  } = useGridWindow({ review, selected, setSelected, columns, setSort, filteredRows });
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
