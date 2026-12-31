import type { PdfDocumentHandle } from "@/components/review/pdf/pdf-document-types";
import { isChecked, needsAttention } from "@/lib/grids/grid-review";
import type { GridRow, GridColumn } from "@/lib/grids/grid-types";
import { useRef, useEffect, useState, type Dispatch, type SetStateAction, type RefObject } from "react";
import { useReviewNavigation } from "./useReviewNavigation";

export const PANEL_KEY = "conclave.reviewPanelWidth";
export const MIN_PANEL = 320;
type UseReviewPanelOptions = {
  rows: GridRow[];
  columns: GridColumn[];
  row: GridRow;
  column: GridColumn;
  rowIdx: number;
  reviewNavigation: ReturnType<typeof useReviewNavigation>;
  close: () => void;
};
type UsePanelDraggingOptions = {
  rows: GridRow[];
  rowIdx: number;
  close: () => void;
  filesOpen: boolean;
  setFilesOpen: Dispatch<SetStateAction<boolean>>;
  openFile: (r: GridRow | null | undefined) => void;
  step: (by: 1 | -1) => void;
  keysRef: RefObject<(e: KeyboardEvent) => void>;
  pdfRef: RefObject<PdfDocumentHandle | null>;
  actionsRef: RefObject<{ confirm: () => void; correct: () => void; cancelEdit: () => boolean } | null>;
};

function usePanelDragging({
  rows,
  rowIdx,
  close,
  filesOpen,
  setFilesOpen,
  openFile,
  step,
  keysRef,
  pdfRef,
  actionsRef,
}: UsePanelDraggingOptions) {
  keysRef.current = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (
      document.querySelector(
        '[role="dialog"], [role="alertdialog"], [data-testid="conclave-command-palette"]',
      )
    )
      return;
    const el = e.target instanceof Element ? e.target : null;
    if (el?.closest('input, textarea, select, [contenteditable="true"], .office-canvas')) return;
    const act = (run: () => void) => {
      e.preventDefault();
      run();
    };
    switch (e.key) {
      case "Escape":
        return act(() => {
          if (filesOpen) setFilesOpen(false);
          else if (!actionsRef.current?.cancelEdit()) close();
        });
      case "ArrowDown":
      case "j":
        return act(() => step(1));
      case "ArrowUp":
      case "k":
        return act(() => step(-1));
      case "[":
        return act(() => openFile(rows[rowIdx - 1]));
      case "]":
        return act(() => openFile(rows[rowIdx + 1]));
      case "/":
        return pdfRef.current ? act(() => pdfRef.current?.find()) : undefined;
      case "e":
        return act(() => actionsRef.current?.correct());
      case "Enter":
        if (el?.closest("button, a") && !el.closest("[data-review-question]")) return;
        return act(() => !e.repeat && actionsRef.current?.confirm());
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keysRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [dragging, setDragging] = useState(false);
  const [panelWidth, setPanelWidth] = useState(() => {
    const kept = Number(localStorage.getItem(PANEL_KEY));
    return kept >= MIN_PANEL && kept <= 900 ? kept : 400;
  });
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const from = e.clientX;
    const width = panelWidth;
    let last = width;
    setDragging(true);
    const move = (ev: PointerEvent) => {
      last = Math.max(MIN_PANEL, Math.min(window.innerWidth * 0.6, 900, width + from - ev.clientX));
      setPanelWidth(last);
    };
    const up = () => {
      setDragging(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      try {
        localStorage.setItem(PANEL_KEY, String(Math.round(last)));
      } catch {}
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return { dragging, panelWidth, startDrag };
}

export function useReviewPanel({
  rows,
  columns,
  row,
  column,
  rowIdx,
  reviewNavigation,
  close,
}: UseReviewPanelOptions) {
  const { filesOpen, setFilesOpen, goTo, filterMode, openFile } = reviewNavigation;

  const listed = !row
    ? columns
    : filterMode === "unchecked"
      ? columns.filter((c) => !isChecked(row, c.column_id) || c === column)
      : filterMode === "attention"
        ? columns.filter((c) => needsAttention(row, c.column_id))
        : columns;
  const step = (by: 1 | -1) => {
    if (!row || !column || listed.length === 0) return;
    const idx = listed.indexOf(column);
    const next = idx >= 0 ? listed[idx + by] : by > 0 ? listed[0] : listed[listed.length - 1];
    if (next) goTo(row.row_id, next.column_id);
  };
  const keysRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  const pdfRef = useRef<PdfDocumentHandle>(null);
  const actionsRef = useRef<{ confirm: () => void; correct: () => void; cancelEdit: () => boolean } | null>(
    null,
  );
  const { dragging, panelWidth, startDrag } = usePanelDragging({
    rows,
    rowIdx,
    close,
    filesOpen,
    setFilesOpen,
    openFile,
    step,
    keysRef,
    pdfRef,
    actionsRef,
  });
  return { listed, pdfRef, actionsRef, dragging, panelWidth, startDrag };
}
