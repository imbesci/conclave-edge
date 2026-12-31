import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Edit3,
  ExternalLink,
  Flag,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  type Dispatch,
  lazy,
  type RefObject,
  type SetStateAction,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { api, type EvidenceRef } from "@/lib/api";
import {
  attentionCount,
  bestEvidence,
  type CellProofInfo,
  checkedCount,
  describeCellProof,
  isAlertCell,
  isChecked,
  needsAttention,
  nextAttentionInFile,
  nextFile,
  nextInFile,
  pageOfWhere,
  stepAttentionInFile,
  valueFromSelection,
} from "@/lib/grid-review";
import type {
  GridAnswerRecord,
  GridCellDetail,
  GridColumn,
  GridDetail,
  GridEvidenceItem,
  GridRow,
} from "@/lib/grids";
import type { ReviewAnchor } from "@/lib/review";
import { SpaceContext } from "@/lib/space-context";
import { cn } from "@/lib/utils";
import { preloadPdfViewer } from "@/lib/viewer-preload";
import { PdfDocument, type PdfDocumentHandle, type PdfSelection } from "../review/PdfDocument";
import { Button } from "../ui/primitives";
import type { ArtifactDrawerHandle } from "../viewers/ArtifactDrawer";
import { type EvidenceContext, useOpenEvidence } from "../viewers/EvidenceViewer";
import { CorrectionForm } from "./CorrectionForm";
import { HistoryList, ProofBadge, SPOTLIGHT_TONE } from "./ui";
import { useCellAnswer, type AskAgain } from "./use-cell-answer";
import "./grids.css";

const ArtifactDrawer = lazy(() =>
  import("../viewers/ArtifactDrawer").then((m) => ({ default: m.ArtifactDrawer })),
);

const PANEL_KEY = "conclave.reviewPanelWidth";
const MIN_PANEL = 320;

export type ReviewPlace = { rowId: string; columnId: string };

type GridReviewProps = {
  grid: GridDetail;
  me: string;
  rows: GridRow[];
  place: ReviewPlace | null;
  onPlace: (place: ReviewPlace) => void;
  onClose: () => void;
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: AskAgain;
};

const SEG_BTN =
  "inline-flex items-center justify-center gap-[5px] min-h-[30px] [@media(pointer:coarse)]:min-h-[34px] px-[7px] border-0 rounded-[7px] bg-transparent text-[var(--muted-text)] font-[inherit] text-[11.5px] font-[560] cursor-pointer whitespace-nowrap overflow-hidden text-ellipsis transition-colors hover:text-[var(--text)]";
const SEG_BTN_ON = "bg-[var(--card)] text-[var(--text)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]";

function useReviewNavigation(
  onPlace: (place: ReviewPlace) => void,
  columns: GridColumn[],
): {
  drawerRef: RefObject<ArtifactDrawerHandle | null>;
  leave: (go: () => void) => void;
  panelRef: RefObject<HTMLElement | null>;
  filesOpen: boolean;
  setFilesOpen: Dispatch<SetStateAction<boolean>>;
  goTo: (rowId: string, columnId: string, opts?: { focusQuestion?: boolean }) => void;
  filterMode: "all" | "unchecked" | "attention";
  setFilterMode: Dispatch<SetStateAction<"all" | "unchecked" | "attention">>;
  openFile: (r: GridRow | null | undefined) => void;
} {
  const drawerRef = useRef<ArtifactDrawerHandle>(null);
  const leave = useCallback((go: () => void) => {
    if (drawerRef.current) drawerRef.current.ifDiscardable(go);
    else go();
  }, []);
  const panelRef = useRef<HTMLElement>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const goTo = useCallback(
    (rowId: string, columnId: string, opts?: { focusQuestion?: boolean }) => {
      setFilesOpen(false);
      leave(() => {
        onPlace({ rowId, columnId });
        if (opts?.focusQuestion) {
          window.requestAnimationFrame(() => {
            panelRef.current
              ?.querySelector<HTMLButtonElement>('[data-review-question][aria-expanded="true"]')
              ?.focus({ preventScroll: true });
          });
        }
      });
    },
    [leave, onPlace],
  );
  const [filterMode, setFilterMode] = useState<"all" | "unchecked" | "attention">("all");
  const openFile = useCallback(
    (r: GridRow | null | undefined) => {
      if (!r || !columns[0]) return;
      const colId =
        filterMode === "attention"
          ? (columns.find((c) => needsAttention(r, c.column_id))?.column_id ??
            nextInFile(r, columns, null) ??
            columns[0].column_id)
          : (nextInFile(r, columns, null) ?? columns[0].column_id);
      goTo(r.row_id, colId);
    },
    [columns, filterMode, goTo],
  );
  return { drawerRef, leave, panelRef, filesOpen, setFilesOpen, goTo, filterMode, setFilterMode, openFile };
}

type UseReviewPanelOptions = {
  rows: GridRow[];
  columns: GridColumn[];
  row: GridRow;
  column: GridColumn;
  rowIdx: number;
  reviewNavigation: ReturnType<typeof useReviewNavigation>;
  close: () => void;
};

function useReviewPanel({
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
  return { listed, pdfRef, actionsRef, dragging, panelWidth, startDrag };
}

type ReviewHeaderProps = {
  grid: GridDetail;
  rows: GridRow[];
  openEvidence: (evidence: EvidenceRef, context: EvidenceContext) => void;
  columns: GridColumn[];
  row: GridRow;
  rowIdx: number;
  reviewNavigation: ReturnType<typeof useReviewNavigation>;
  close: () => void;
  total: number;
  done: number;
};

function ReviewHeader({
  grid,
  rows,
  openEvidence,
  columns,
  row,
  rowIdx,
  reviewNavigation,
  close,
  total,
  done,
}: ReviewHeaderProps) {
  const { filesOpen, setFilesOpen, openFile } = reviewNavigation;

  return (
    <header className="flex items-center gap-3 max-[820px]:gap-1.5 min-h-[52px] px-3.5 py-2 max-[820px]:px-2 max-[820px]:py-1.5 max-[820px]:pt-[max(6px,env(safe-area-inset-top))] border-b border-[var(--line)] bg-[var(--card)]">
      <Button size="sm" variant="ghost" onClick={close} title="Back to the table (Esc)">
        <ArrowLeft size={15} /> <span className="hide-sm">Table</span>
      </Button>
      <div className="relative flex items-center gap-0.5 flex-1 min-w-0">
        <Button
          size="icon"
          variant="ghost"
          className="shrink-0"
          aria-label="Previous file"
          title="Previous file ( [ )"
          disabled={rowIdx <= 0}
          onClick={() => openFile(rows[rowIdx - 1])}
        >
          <ChevronLeft size={16} />
        </Button>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-2 min-w-0 h-[34px] px-2.5 max-[820px]:px-1.5 border-0 rounded-lg bg-transparent text-[var(--text)] text-sm cursor-pointer hover:bg-[var(--hover)]",
            filesOpen && "bg-[var(--hover)]",
          )}
          aria-expanded={filesOpen}
          title={row.name}
          onClick={() => setFilesOpen((o) => !o)}
        >
          <strong className="truncate font-semibold">{row.name}</strong>
          <span className="lbl flex-none">
            {rowIdx + 1} of {rows.length}
          </span>
          <ChevronDown size={14} className="flex-none" />
        </button>
        <Button
          size="icon"
          variant="ghost"
          className="shrink-0"
          aria-label="Next file"
          title="Next file ( ] )"
          disabled={rowIdx >= rows.length - 1}
          onClick={() => openFile(rows[rowIdx + 1])}
        >
          <ChevronRight size={16} />
        </Button>
        {filesOpen && (
          <>
            <div className="fixed inset-0 z-[1]" onClick={() => setFilesOpen(false)} />
            <ul
              aria-label="Files"
              className="absolute top-[calc(100%+6px)] left-[34px] z-[2] w-[min(440px,calc(100vw-48px))] max-[820px]:fixed max-[820px]:top-[calc(52px+env(safe-area-inset-top))] max-[820px]:left-2 max-[820px]:right-2 max-[820px]:w-auto max-h-[min(60vh,520px)] m-0 p-1.5 overflow-y-auto list-none border border-[var(--line)] rounded-xl bg-[var(--popover)] shadow-[var(--shadow-float)]"
            >
              {rows.map((r) => {
                const n = checkedCount(r, columns);
                const attn = attentionCount(r, columns);
                const hasAlert = attn > 0 && columns.some((c) => isAlertCell(r, c.column_id));
                return (
                  <li key={r.row_id}>
                    <button
                      type="button"
                      className={cn(
                        "flex items-center gap-2.5 w-full px-2.5 py-2 border-0 rounded-lg bg-transparent text-[var(--text)] text-[13px] text-left cursor-pointer hover:bg-[var(--hover)]",
                        r === row && "bg-[var(--hover)]",
                      )}
                      onClick={() => openFile(r)}
                    >
                      {n === columns.length ? (
                        <Check size={14} className="flex-none text-[var(--ok)]" />
                      ) : attn > 0 ? (
                        <Flag
                          size={13}
                          className={cn(
                            "flex-none",
                            hasAlert ? "text-[var(--alert-ink)]" : "text-[var(--warn-ink)]",
                          )}
                        />
                      ) : (
                        <Circle size={14} className="flex-none text-[var(--muted-text)]" />
                      )}
                      <span className="truncate">{r.name}</span>
                      {attn > 0 && (
                        <span
                          className={cn(
                            "flex-none text-[11px] font-semibold px-1.5 py-px rounded-full border",
                            hasAlert
                              ? "text-[var(--alert-ink)] bg-[var(--alert-bg)] border-[var(--alert-line)]"
                              : "text-[var(--warn-ink)] bg-[var(--warn-bg)] border-[var(--warn-line)]",
                          )}
                        >
                          {attn} {attn === 1 ? "needs a look" : "need a look"}
                        </span>
                      )}
                      <span className="lbl ml-auto flex-none tabular-nums">
                        {n}/{columns.length}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      <div
        className="grid-review-progress flex items-center gap-2.5 whitespace-nowrap tabular-nums max-sm:hidden"
        title={`${done} of ${total} answers in this data room checked by a person`}
      >
        <span className="lbl">
          {done} of {total} checked
        </span>
        <progress className="max-[820px]:hidden" max={total || 1} value={done} aria-label="Answers checked" />
      </div>
      <Button
        size="sm"
        variant="ghost"
        title="Comments, versions, extracted text and download"
        onClick={() =>
          openEvidence(
            { server: "room_files", object_ref: row.artifact_id, artifact_id: row.artifact_id },
            { spaceId: grid.space_id },
          )
        }
      >
        <ExternalLink size={13} /> <span className="hide-sm">File details</span>
      </Button>
    </header>
  );
}

type ReviewDocumentProps = {
  grid: GridDetail;
  me: string;
  row: GridRow;
  column: GridColumn;
  drawerRef: RefObject<ArtifactDrawerHandle | null>;
  pdfRef: RefObject<PdfDocumentHandle | null>;
  placeKey: string;
  shown: Passage | null;
  setPassageFound: Dispatch<SetStateAction<boolean>>;
  useSelectionRef: RefObject<((s: PdfSelection) => void) | null>;
  isPdf: boolean;
};

function ReviewDocument({
  grid,
  me,
  row,
  column,
  drawerRef,
  pdfRef,
  placeKey,
  shown,
  setPassageFound,
  useSelectionRef,
  isPdf,
}: ReviewDocumentProps) {
  return (
    <div className="grid-review-doc flex flex-col flex-1 min-w-0 min-h-0 rounded-[14px] overflow-hidden border border-[var(--line)] bg-[var(--card)] max-[820px]:flex-[0_0_44%] max-[820px]:border-0 max-[820px]:rounded-none">
      {isPdf ? (
        <PdfPane
          key={row.artifact_id}
          pdfRef={pdfRef}
          spaceId={grid.space_id}
          artifactId={row.artifact_id}
          page={shown?.evidence?.page ?? pageOfWhere(row.cells[column.column_id]?.where)}
          passage={shown}
          target={placeKey}
          onFound={setPassageFound}
          canUse={grid.can_edit}
          onUse={(s) => useSelectionRef.current?.(s)}
        />
      ) : (
        <FilePane
          key={row.artifact_id}
          drawerRef={drawerRef}
          me={me}
          spaceId={grid.space_id}
          artifactId={row.artifact_id}
          evidence={shown?.evidence ?? null}
          ready={shown !== null}
        />
      )}
    </div>
  );
}

type ReviewProgressProps = {
  columns: GridColumn[];
  row: GridRow;
  column: GridColumn;
  reviewNavigation: ReturnType<typeof useReviewNavigation>;
  fileChecked: number;
  fileUnchecked: number;
  fileAttentionCols: GridColumn[];
  fileHasAlert: boolean;
};

function ReviewProgress({
  columns,
  row,
  column,
  reviewNavigation,
  fileChecked,
  fileUnchecked,
  fileAttentionCols,
  fileHasAlert,
}: ReviewProgressProps) {
  const { goTo, filterMode, setFilterMode } = reviewNavigation;

  return (
    <div className="flex flex-col gap-[9px] px-3.5 pt-3 pb-[11px] max-[820px]:px-2.5 max-[820px]:py-2 max-[820px]:gap-1.5 text-[13px] border-b border-[var(--line)]">
      <div className="flex items-baseline gap-1.5 flex-wrap max-[820px]:hidden">
        <strong>
          {fileChecked} of {columns.length} checked
        </strong>
        <span className="lbl">in this file</span>
      </div>
      <div
        className="grid grid-cols-3 gap-[3px] p-[3px] rounded-[10px] bg-[var(--surface-subtle)] border border-[var(--line)]"
        role="group"
        aria-label="Filter questions"
        data-review-filter
      >
        <button
          type="button"
          className={cn(SEG_BTN, filterMode === "all" && SEG_BTN_ON)}
          aria-pressed={filterMode === "all"}
          onClick={() => setFilterMode("all")}
        >
          All <span className="text-[11px] tabular-nums">{columns.length}</span>
        </button>
        <button
          type="button"
          className={cn(SEG_BTN, filterMode === "unchecked" && SEG_BTN_ON)}
          aria-pressed={filterMode === "unchecked"}
          onClick={() => setFilterMode("unchecked")}
        >
          To check {fileUnchecked > 0 && <span className="text-[11px] tabular-nums">{fileUnchecked}</span>}
        </button>
        <button
          type="button"
          className={cn(SEG_BTN, filterMode === "attention" && SEG_BTN_ON)}
          aria-pressed={filterMode === "attention"}
          onClick={() => {
            setFilterMode("attention");
            if (fileAttentionCols.length > 0 && !needsAttention(row, column.column_id)) {
              goTo(row.row_id, fileAttentionCols[0]!.column_id, { focusQuestion: true });
            }
          }}
        >
          Needs a look{" "}
          {fileAttentionCols.length > 0 && (
            <span
              className={cn(
                "text-[11px] tabular-nums",
                filterMode !== "attention" &&
                  (fileHasAlert ? "text-[var(--alert-ink)]" : "text-[var(--warn-ink)]"),
              )}
            >
              {fileAttentionCols.length}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}

type ReviewStepperProps = {
  columns: GridColumn[];
  row: GridRow;
  column: GridColumn;
  goTo: (rowId: string, columnId: string, opts?: { focusQuestion?: boolean }) => void;
  fileAttentionCols: GridColumn[];
  fileHasAlert: boolean;
  activeAttentionIdx: number;
};

function ReviewStepper({
  columns,
  row,
  column,
  goTo,
  fileAttentionCols,
  fileHasAlert,
  activeAttentionIdx,
}: ReviewStepperProps) {
  return (
    <div
      data-review-stepper
      className={cn(
        "flex items-center justify-between gap-2 mx-2.5 mt-2 mb-0.5 max-[820px]:mt-1.5 max-[820px]:mb-0 py-1 pr-1.5 pl-2.5 max-[820px]:py-[3px] max-[820px]:pl-[9px] rounded-[10px] border text-xs font-[560]",
        fileHasAlert
          ? "border-[var(--alert-line)] bg-[color-mix(in_srgb,var(--alert-bg)_72%,transparent)] text-[var(--alert-ink)]"
          : "border-[var(--warn-line)] bg-[color-mix(in_srgb,var(--warn-bg)_72%,transparent)] text-[var(--warn-ink)]",
      )}
    >
      <span className="inline-flex items-center gap-1.5 min-w-0">
        {fileHasAlert ? <AlertTriangle size={13} /> : <Flag size={13} />}
        {activeAttentionIdx >= 0
          ? `Issue ${activeAttentionIdx + 1} of ${fileAttentionCols.length}`
          : `${fileAttentionCols.length} ${fileAttentionCols.length === 1 ? "needs" : "need"} a look`}
      </span>
      <span className="inline-flex items-center gap-0.5 shrink-0">
        <Button
          size="icon"
          variant="ghost"
          className="w-7 h-7 [@media(pointer:coarse)]:w-8 [@media(pointer:coarse)]:h-8"
          disabled={fileAttentionCols.length === 1 && activeAttentionIdx === 0}
          aria-label="Previous flagged question"
          title="Previous flagged question"
          onClick={() => {
            const prev = stepAttentionInFile(row, columns, column.column_id, -1);
            if (prev) goTo(row.row_id, prev, { focusQuestion: true });
          }}
        >
          <ChevronLeft size={14} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="w-7 h-7 [@media(pointer:coarse)]:w-8 [@media(pointer:coarse)]:h-8"
          disabled={fileAttentionCols.length === 1 && activeAttentionIdx === 0}
          aria-label="Next flagged question"
          title="Next flagged question"
          onClick={() => {
            const next = stepAttentionInFile(row, columns, column.column_id, 1);
            if (next) goTo(row.row_id, next, { focusQuestion: true });
          }}
        >
          <ChevronRight size={14} />
        </Button>
      </span>
    </div>
  );
}

type ReviewShortcutsProps = { isPdf: boolean };

function ReviewShortcuts({ isPdf }: ReviewShortcutsProps) {
  return (
    <footer className="flex flex-wrap gap-x-3.5 gap-y-1.5 px-4 py-2.5 border-t border-[var(--line)] text-[11.5px] lbl hide-sm max-[820px]:hidden [&_kbd]:inline-block [&_kbd]:min-w-[18px] [&_kbd]:mr-[3px] [&_kbd]:px-1 [&_kbd]:border [&_kbd]:border-[var(--line-strong)] [&_kbd]:rounded [&_kbd]:font-[inherit] [&_kbd]:text-[11px] [&_kbd]:text-center">
      <span>
        <kbd>↵</kbd> confirm
      </span>
      <span>
        <kbd>E</kbd> correct
      </span>
      <span>
        <kbd>↑</kbd>
        <kbd>↓</kbd> question
      </span>
      <span>
        <kbd>[</kbd>
        <kbd>]</kbd> file
      </span>
      {isPdf && (
        <span>
          <kbd>/</kbd> find
        </span>
      )}
    </footer>
  );
}

type ReviewQuestionListProps = {
  grid: GridDetail;
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: AskAgain;
  columns: GridColumn[];
  row: GridRow;
  column: GridColumn;
  reviewNavigation: ReturnType<typeof useReviewNavigation>;
  close: () => void;
  reviewPanel: ReturnType<typeof useReviewPanel>;
  placeKey: string;
  setPassage: Dispatch<SetStateAction<Passage | null>>;
  shown: Passage | null;
  useSelectionRef: RefObject<((s: PdfSelection) => void) | null>;
  passageFound: boolean;
  isPdf: boolean;
  following: GridRow | null;
};

function ReviewQuestionList({
  grid,
  onRowsUpdated,
  onAskAgain,
  columns,
  row,
  column,
  reviewNavigation,
  close,
  reviewPanel,
  placeKey,
  setPassage,
  shown,
  useSelectionRef,
  passageFound,
  isPdf,
  following,
}: ReviewQuestionListProps) {
  const { goTo, filterMode, openFile } = reviewNavigation;
  const { listed, pdfRef, actionsRef } = reviewPanel;

  return (
    <ol className="flex-1 min-h-0 m-0 p-2 max-[820px]:pb-0 overflow-y-auto list-none">
      {listed.map((c) => (
        <li
          key={c.column_id}
          className={cn(
            "rounded-xl",
            c === column && "my-1 bg-[var(--surface-subtle)] shadow-[inset_0_0_0_1px_var(--line)]",
          )}
        >
          <QuestionRow
            row={row}
            column={c}
            active={c === column}
            onOpen={() => goTo(row.row_id, c.column_id)}
          />
          {c === column && (
            <ActiveAnswer
              key={placeKey}
              placeKey={placeKey}
              grid={grid}
              row={row}
              column={c}
              isPdf={isPdf}
              filterMode={filterMode}
              passage={shown}
              passageFound={passageFound}
              following={following}
              actionsRef={actionsRef}
              useSelectionRef={useSelectionRef}
              onPassage={setPassage}
              onFind={(words) => pdfRef.current?.find(words)}
              onRowsUpdated={onRowsUpdated}
              onAskAgain={onAskAgain}
              onNext={() => {
                const next =
                  filterMode === "attention"
                    ? nextAttentionInFile(row, columns, c.column_id)
                    : nextInFile(row, columns, c.column_id);
                if (next) goTo(row.row_id, next);
              }}
              onNextFile={() => openFile(following)}
              onDone={close}
            />
          )}
        </li>
      ))}
    </ol>
  );
}

type ReviewAnswerPaneProps = {
  grid: GridDetail;
  me: string;
  rows: GridRow[];
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: AskAgain;
  openEvidence: (evidence: EvidenceRef, context: EvidenceContext) => void;
  columns: GridColumn[];
  row: GridRow;
  column: GridColumn;
  rowIdx: number;
  reviewNavigation: ReturnType<typeof useReviewNavigation>;
  close: () => void;
  reviewPanel: ReturnType<typeof useReviewPanel>;
  placeKey: string;
  setPassage: Dispatch<SetStateAction<Passage | null>>;
  shown: Passage | null;
  useSelectionRef: RefObject<((s: PdfSelection) => void) | null>;
  passageFound: boolean;
  setPassageFound: Dispatch<SetStateAction<boolean>>;
  total: number;
  done: number;
  isPdf: boolean;
  following: GridRow | null;
  fileChecked: number;
  fileUnchecked: number;
  fileAttentionCols: GridColumn[];
  fileHasAlert: boolean;
  activeAttentionIdx: number;
};

function ReviewAnswerPane({
  grid,
  me,
  rows,
  onRowsUpdated,
  onAskAgain,
  openEvidence,
  columns,
  row,
  column,
  rowIdx,
  reviewNavigation,
  close,
  reviewPanel,
  placeKey,
  setPassage,
  shown,
  useSelectionRef,
  passageFound,
  setPassageFound,
  total,
  done,
  isPdf,
  following,
  fileChecked,
  fileUnchecked,
  fileAttentionCols,
  fileHasAlert,
  activeAttentionIdx,
}: ReviewAnswerPaneProps) {
  const { drawerRef, panelRef, goTo, filterMode, setFilterMode } = reviewNavigation;
  const { listed, pdfRef, dragging, panelWidth, startDrag } = reviewPanel;

  return (
    <section
      className={cn(
        "grid-review fixed inset-0 z-[80] flex flex-col bg-[var(--bg)]",
        dragging && "is-dragging cursor-col-resize select-none",
      )}
      aria-label="Check answers"
      data-testid="grid-review"
    >
      <ReviewHeader
        grid={grid}
        rows={rows}
        openEvidence={openEvidence}
        columns={columns}
        row={row}
        rowIdx={rowIdx}
        reviewNavigation={reviewNavigation}
        close={close}
        total={total}
        done={done}
      />

      <div className="flex flex-1 min-h-0 px-2.5 pt-2 pb-2.5 max-[820px]:flex-col max-[820px]:p-0">
        <ReviewDocument
          grid={grid}
          me={me}
          row={row}
          column={column}
          drawerRef={drawerRef}
          pdfRef={pdfRef}
          placeKey={placeKey}
          shown={shown}
          setPassageFound={setPassageFound}
          useSelectionRef={useSelectionRef}
          isPdf={isPdf}
        />

        <div
          className="grid-review-divider flex-none w-2.5 z-[3] cursor-col-resize touch-none max-[820px]:hidden"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the questions"
          title="Drag to resize"
          onPointerDown={startDrag}
        />

        <aside
          ref={panelRef}
          style={{ width: panelWidth }}
          aria-label="Questions"
          className="flex flex-col flex-none max-w-[60vw] min-h-0 bg-[var(--card)] border border-[var(--line)] rounded-2xl shadow-[var(--shadow-card)] overflow-hidden max-[820px]:flex-[1_1_56%] max-[820px]:!w-full max-[820px]:max-w-none max-[820px]:border-0 max-[820px]:border-t max-[820px]:border-[var(--line-strong)] max-[820px]:rounded-none max-[820px]:shadow-none max-[820px]:pb-[env(safe-area-inset-bottom)]"
        >
          <ReviewProgress
            columns={columns}
            row={row}
            column={column}
            reviewNavigation={reviewNavigation}
            fileChecked={fileChecked}
            fileUnchecked={fileUnchecked}
            fileAttentionCols={fileAttentionCols}
            fileHasAlert={fileHasAlert}
          />

          {fileAttentionCols.length > 0 && (
            <ReviewStepper
              columns={columns}
              row={row}
              column={column}
              goTo={goTo}
              fileAttentionCols={fileAttentionCols}
              fileHasAlert={fileHasAlert}
              activeAttentionIdx={activeAttentionIdx}
            />
          )}

          {filterMode === "attention" && listed.length === 0 ? (
            <div
              className="flex-1 flex flex-col items-center justify-center gap-2 px-5 py-7 text-center text-[13px]"
              role="status"
            >
              <CheckCircle2 size={18} className="text-[var(--ok)]" />
              <strong>Nothing needs a look in this file</strong>
              <span className="lbl">
                All flagged or low-confidence answers in {row.name} have been handled.
              </span>
              <Button size="sm" variant="outline" onClick={() => setFilterMode("all")}>
                Show all questions
              </Button>
            </div>
          ) : (
            <ReviewQuestionList
              grid={grid}
              onRowsUpdated={onRowsUpdated}
              onAskAgain={onAskAgain}
              columns={columns}
              row={row}
              column={column}
              reviewNavigation={reviewNavigation}
              close={close}
              reviewPanel={reviewPanel}
              placeKey={placeKey}
              setPassage={setPassage}
              shown={shown}
              useSelectionRef={useSelectionRef}
              passageFound={passageFound}
              isPdf={isPdf}
              following={following}
            />
          )}

          <ReviewShortcuts isPdf={isPdf} />
        </aside>
      </div>
    </section>
  );
}

export function GridReview({
  grid,
  me,
  rows,
  place,
  onPlace,
  onClose,
  onRowsUpdated,
  onAskAgain,
}: GridReviewProps) {
  const openEvidence = useOpenEvidence();
  const columns = grid.columns;
  const row =
    rows.find((r) => r.row_id === place?.rowId) ?? rows.find((r) => nextInFile(r, columns, null)) ?? rows[0];
  const column =
    columns.find((c) => row && place?.rowId === row.row_id && c.column_id === place.columnId) ??
    columns.find((c) => c.column_id === (row && nextInFile(row, columns, null))) ??
    columns[0];
  const rowIdx = row ? rows.indexOf(row) : -1;
  const reviewNavigation = useReviewNavigation(onPlace, columns);
  const { leave } = reviewNavigation;
  const close = useCallback(() => leave(onClose), [leave, onClose]);
  const reviewPanel = useReviewPanel({
    rows,
    columns,
    row,
    column,
    rowIdx,
    reviewNavigation,
    close,
  });

  useEffect(() => {
    void preloadPdfViewer().catch(() => undefined);
  }, []);
  const placeKey = row && column ? `${row.row_id}:${column.column_id}` : "";
  const [passage, setPassage] = useState<Passage | null>(null);
  const shown = passage?.key === placeKey ? passage : null;
  const useSelectionRef = useRef<((s: PdfSelection) => void) | null>(null);
  const [passageFound, setPassageFound] = useState(true);
  if (!row || !column) return null;
  const total = rows.length * columns.length;
  const done = rows.reduce((n, r) => n + checkedCount(r, columns), 0);
  const isPdf = row.kind.toLowerCase() === "pdf";
  const following = nextFile(rows, columns, row.row_id);
  const fileChecked = checkedCount(row, columns);
  const fileUnchecked = columns.length - fileChecked;
  const fileAttentionCols = columns.filter((c) => needsAttention(row, c.column_id));
  const fileHasAlert = fileAttentionCols.some((c) => isAlertCell(row, c.column_id));
  const activeAttentionIdx = fileAttentionCols.findIndex((c) => c.column_id === column.column_id);
  return (
    <ReviewAnswerPane
      grid={grid}
      me={me}
      rows={rows}
      onRowsUpdated={onRowsUpdated}
      onAskAgain={onAskAgain}
      openEvidence={openEvidence}
      columns={columns}
      row={row}
      column={column}
      rowIdx={rowIdx}
      reviewNavigation={reviewNavigation}
      close={close}
      reviewPanel={reviewPanel}
      placeKey={placeKey}
      setPassage={setPassage}
      shown={shown}
      useSelectionRef={useSelectionRef}
      passageFound={passageFound}
      setPassageFound={setPassageFound}
      total={total}
      done={done}
      isPdf={isPdf}
      following={following}
      fileChecked={fileChecked}
      fileUnchecked={fileUnchecked}
      fileAttentionCols={fileAttentionCols}
      fileHasAlert={fileHasAlert}
      activeAttentionIdx={activeAttentionIdx}
    />
  );
}

function QuestionRow({
  row,
  column,
  active,
  onOpen,
}: {
  row: GridRow;
  column: GridColumn;
  active: boolean;
  onOpen: () => void;
}) {
  const cell = row.cells[column.column_id];
  const busy = cell?.state === "queued" || cell?.state === "running";
  const proof = describeCellProof({
    checkedByPerson: cell?.checked_by_person,
    flag: cell?.flag,
    flagReason: cell?.flag_reason,
    error: cell?.error,
    state: cell?.state,
    confidence: cell?.confidence ?? null,
    stated: cell?.stated ?? null,
    hasAnswer: cell?.stated !== undefined,
    checkFailed: Boolean(cell?.check_failed),
  });
  const status = proof.label || "Not checked";
  return (
    <button
      type="button"
      className={cn(
        "flex items-center gap-2.5 w-full min-h-[42px] px-3 py-2 border-0 rounded-xl bg-transparent text-[var(--text)] text-[13.5px] text-left cursor-pointer hover:bg-[var(--hover)]",
        active && "font-semibold",
      )}
      data-review-question
      aria-expanded={active}
      onClick={onOpen}
    >
      <span
        className={cn(
          "grid place-items-center flex-none w-4",
          proof.tone === "signed"
            ? "text-[var(--ok)]"
            : proof.tone === "alert"
              ? "text-[var(--alert-ink)]"
              : proof.tone === "warn"
                ? "text-[var(--warn-ink)]"
                : "text-[var(--muted-text)]",
        )}
        title={proof.tip || status}
      >
        {busy ? (
          <Loader2 size={15} className="animate-spin" />
        ) : cell?.checked_by_person === "correction" ? (
          <Edit3 size={14} />
        ) : cell?.checked_by_person ? (
          <CheckCircle2 size={15} />
        ) : proof.tone === "alert" ? (
          <AlertTriangle size={14} />
        ) : proof.tone === "warn" ? (
          <Flag size={14} />
        ) : proof.tone === "verified" ? (
          <span className="w-2 h-2 rounded-full bg-[var(--ok)] inline-block" />
        ) : (
          <Circle size={14} />
        )}
        <span className="sr-only">{status}</span>
      </span>
      <span className="flex-1 min-w-[80px] truncate">{column.title}</span>
      {!active && (
        <span
          className={cn(
            "flex-[0_1_auto] max-w-[55%] truncate tabular-nums",
            !cell?.stated ? "text-[var(--muted-text)] font-normal" : "font-medium",
          )}
        >
          {cell?.text ?? (busy ? "Reading…" : cell?.state === "failed" ? "Failed" : "—")}
        </span>
      )}
    </button>
  );
}

type Passage = { key: string; evidence: GridEvidenceItem | null; others: GridEvidenceItem[] };

const placeOf = (e: GridEvidenceItem): string =>
  e.cell ? `${e.sheet ? `${e.sheet}!` : ""}${e.cell}` : e.page ? `Page ${e.page}` : e.sheet || "Document";

type AnswerCardProps = {
  column: GridColumn;
  state: ReturnType<typeof useCellAnswer>;
  detail: GridCellDetail;
  answer: GridAnswerRecord | null;
  showNotes: boolean;
  setShowNotes: Dispatch<SetStateAction<boolean>>;
  proof: CellProofInfo;
  showReasonsUpfront: boolean;
  reasons: string[];
};

function AnswerCard({
  column,
  state,
  detail,
  answer,
  showNotes,
  setShowNotes,
  proof,
  showReasonsUpfront,
  reasons,
}: AnswerCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 px-3 py-[11px] rounded-[11px] border border-[var(--line)] bg-[var(--card)]",
        SPOTLIGHT_TONE[proof.tone],
      )}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[10.5px] font-[620] text-[var(--muted-text)] uppercase tracking-[0.03em]">
          In this cell
        </span>
        <ProofBadge tone={proof.tone} label={proof.label} answerKind={answer?.kind} />
      </div>

      {answer ? (
        <div
          className={cn(
            "whitespace-pre-wrap [overflow-wrap:anywhere] tracking-[-0.015em]",
            !answer.stated
              ? "text-base font-medium italic text-[var(--muted-text)] leading-[1.28]"
              : "text-xl leading-[1.28] font-[620]",
            column.answer_type === "number" && answer.stated && "tabular-nums",
          )}
        >
          {answer.display}
        </div>
      ) : (
        !detail.error && (
          <div className="lbl">
            {detail.state === "queued"
              ? "Waiting to be read."
              : detail.state === "running"
                ? "Reading this document now…"
                : "No answer yet."}
          </div>
        )
      )}

      <p className="m-0 text-[12.5px] leading-[1.48] text-[var(--muted-text)]">{column.question}</p>

      {(detail.flag || detail.error) && (
        <div
          className={cn(
            "flex gap-2 px-[11px] py-[9px] border rounded-[9px] text-[12.5px] leading-[1.45]",
            detail.flag === "check" || detail.error
              ? "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]"
              : "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
          )}
        >
          {detail.flag === "check" || detail.error ? (
            <AlertTriangle size={13} className="flex-none mt-[3px]" />
          ) : (
            <Flag size={13} className="flex-none mt-[3px]" />
          )}
          <span>{detail.error || detail.flag_reason || "Flagged for review"}</span>
        </div>
      )}
      {detail.file.state === "failed" && (
        <div className="flex gap-2 px-[11px] py-[9px] border rounded-[9px] text-[12.5px] leading-[1.45] border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]">
          <AlertTriangle size={13} className="flex-none mt-[3px]" />
          <span>
            The file couldn&apos;t be read: {detail.file.error}{" "}
            <button type="button" className="link-btn" onClick={() => void state.handleReadFileAgain()}>
              Read it again
            </button>
          </span>
        </div>
      )}
      {detail.file.notice && <div className="lbl">{detail.file.notice}</div>}
      {answer?.reason && <div className="lbl">Note: {answer.reason}</div>}
      {answer?.kind === "correction" && detail.agent_answer && (
        <div className="lbl">The agent answered: {detail.agent_answer.display}</div>
      )}
      {reasons.length > 0 &&
        (showReasonsUpfront ? (
          <ul className="m-0 pl-4 list-disc text-[var(--muted-text)] text-[12.5px] leading-normal">
            {reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        ) : (
          <div>
            <button
              type="button"
              className="inline-flex items-center gap-[5px] py-0.5 border-0 bg-transparent text-[var(--muted-text)] font-[inherit] text-[11.5px] font-semibold cursor-pointer hover:text-[var(--text)]"
              aria-expanded={showNotes}
              onClick={() => setShowNotes((v) => !v)}
            >
              {showNotes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {proof.tone === "verified" ? "Why verified" : "Check notes"} ({reasons.length})
            </button>
            {showNotes && (
              <ul className="mt-1.5 mb-0 pl-4 list-disc text-[var(--muted-text)] text-[12.5px] leading-normal">
                {reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
    </div>
  );
}

type AnswerEvidenceProps = {
  placeKey: string;
  isPdf: boolean;
  passage: Passage | null;
  passageFound: boolean;
  onPassage: (p: Passage) => void;
  evidence: GridEvidenceItem[];
};

function AnswerEvidence({
  placeKey,
  isPdf,
  passage,
  passageFound,
  onPassage,
  evidence,
}: AnswerEvidenceProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-[10.5px] font-[620] text-[var(--muted-text)] uppercase tracking-[0.03em]">
        What the document says
      </div>
      {evidence.map((ev, i) => {
        const on = passage?.evidence === ev;
        const notFound = Boolean(ev.missing || (on && isPdf && !passageFound));
        return (
          <button
            key={i}
            type="button"
            aria-pressed={on}
            onClick={() => onPassage({ key: placeKey, evidence: ev, others: evidence })}
            className={cn(
              "flex flex-col gap-1 px-[11px] py-[9px] border border-l-[2.5px] rounded-[10px] text-[var(--text)] text-left cursor-pointer transition-colors",
              notFound
                ? "border-[var(--alert-line)] border-l-[var(--destructive)] bg-[color-mix(in_srgb,var(--alert-bg)_45%,var(--card))]"
                : on
                  ? "border-[var(--line)] border-l-[var(--brand-accent)] bg-[color-mix(in_srgb,var(--accent-bg)_35%,var(--card))]"
                  : "border-[var(--line)] border-l-[var(--line-strong)] bg-[var(--card)] hover:border-[var(--line-strong)]",
            )}
          >
            <span
              className={cn(
                "inline-flex items-center gap-[5px] text-[11.5px] font-semibold",
                notFound
                  ? "text-[var(--alert-ink)]"
                  : on
                    ? "text-[var(--accent-ink)]"
                    : "text-[var(--muted-text)]",
              )}
            >
              {notFound && <AlertTriangle size={11} />}
              {placeOf(ev)}
            </span>
            {ev.quote && (
              <span
                className={cn(
                  "text-[12.5px] leading-normal [overflow-wrap:anywhere]",
                  on ? "line-clamp-[8]" : "line-clamp-3",
                )}
              >
                “{ev.quote}”
              </span>
            )}
            {notFound && (
              <span className="text-[var(--alert-ink)] text-xs font-medium">
                These words weren&apos;t found in the document
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

type AnswerActionsProps = {
  grid: GridDetail;
  following: GridRow | null;
  state: ReturnType<typeof useCellAnswer>;
  detail: GridCellDetail;
  answerEditing: ReturnType<typeof useAnswerEditing>;
  showHistory: boolean;
  setShowHistory: Dispatch<SetStateAction<boolean>>;
};

function AnswerActions({
  grid,
  following,
  state,
  detail,
  answerEditing,
  showHistory,
  setShowHistory,
}: AnswerActionsProps) {
  const { justChanged, saving, rerunning } = state;
  const { checked, busy, canConfirm, left, goOn, save } = answerEditing;

  return (
    <div className="flex items-center gap-2 flex-wrap max-[820px]:sticky max-[820px]:bottom-0 max-[820px]:z-10 max-[820px]:-mx-3 max-[820px]:-mb-[13px] max-[820px]:rounded-b-xl max-[820px]:px-3 max-[820px]:py-2 max-[820px]:bg-[var(--card)] max-[820px]:border-t max-[820px]:border-[var(--line)]">
      {canConfirm && (
        <Button variant="accent" disabled={saving || justChanged} onClick={() => void save("confirm")}>
          <Check size={15} /> Confirm
        </Button>
      )}
      {checked && (left || following) && (
        <Button variant="accent" onClick={goOn}>
          {left ? "Next question" : "Next file"} <ArrowRight size={14} />
        </Button>
      )}
      {grid.can_edit && (
        <Button onClick={() => state.startCorrect()}>
          <Edit3 size={13} /> Correct
        </Button>
      )}
      {grid.can_edit && checked && detail.agent_answer && (
        <Button
          variant="ghost"
          size="icon"
          title="Undo: use the agent's answer"
          aria-label="Undo: use the agent's answer"
          disabled={saving || justChanged}
          onClick={() => void state.submitChange("withdraw")}
        >
          <RotateCcw size={14} />
        </Button>
      )}
      {grid.can_ask && (
        <Button
          variant="ghost"
          size="icon"
          title="Ask the agent again"
          aria-label="Ask the agent again"
          disabled={rerunning || busy}
          onClick={() => void state.handleRerunCell()}
        >
          <RefreshCw size={14} className={cn((rerunning || busy) && "animate-spin")} />
        </Button>
      )}
      {detail.history.length > 0 && (
        <Button
          variant="ghost"
          size="icon"
          title="History"
          aria-label="History"
          aria-expanded={showHistory}
          onClick={() => setShowHistory((s) => !s)}
        >
          <History size={14} />
        </Button>
      )}
    </div>
  );
}

type ConfirmedNoticeProps = { following: GridRow | null; onDone: () => void };

function ConfirmedNotice({ following, onDone }: ConfirmedNoticeProps) {
  return (
    <div className="flex items-start gap-2 text-[var(--ok-ink)] text-[12.5px] leading-[1.45]" role="status">
      <CheckCircle2 size={15} className="flex-none mt-0.5" />
      {following
        ? `Nothing left to check in this file. Next: ${following.name}`
        : "Every answer has been checked."}
      {!following && (
        <button type="button" className="link-btn" onClick={onDone}>
          Back to the table
        </button>
      )}
    </div>
  );
}

type UseAnswerEditingOptions = {
  placeKey: string;
  grid: GridDetail;
  row: GridRow;
  column: GridColumn;
  filterMode: "all" | "unchecked" | "attention";
  following: GridRow | null;
  actionsRef: React.RefObject<{ confirm: () => void; correct: () => void; cancelEdit: () => boolean } | null>;
  useSelectionRef: React.RefObject<((s: PdfSelection) => void) | null>;
  onPassage: (p: Passage) => void;
  onNext: () => void;
  onNextFile: () => void;
  onDone: () => void;
  state: ReturnType<typeof useCellAnswer>;
};

function useAnswerEditing({
  placeKey,
  grid,
  row,
  column,
  filterMode,
  following,
  actionsRef,
  useSelectionRef,
  onPassage,
  onNext,
  onNextFile,
  onDone,
  state,
}: UseAnswerEditingOptions) {
  const { detail, justChanged, saving } = state;

  const { editing, setEditing } = state.form;
  const answer = detail?.answer ?? null;
  const evidence = useMemo(
    () => (answer?.evidence.length ? answer.evidence : (detail?.agent_answer?.evidence ?? [])),
    [answer, detail?.agent_answer],
  );
  const shownAtRef = useRef(0);
  useEffect(() => {
    if (!detail) return;
    shownAtRef.current = Date.now();
    const at = bestEvidence(evidence, answer?.display ?? "");
    onPassage({ key: placeKey, evidence: evidence[at] ?? null, others: evidence });
  }, [detail?.answer?.answer_id, detail?.agent_answer?.answer_id, Boolean(detail), placeKey]);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (editing) box?.scrollIntoView?.({ block: "end" });
    else box?.closest("li")?.scrollIntoView?.({ block: "nearest" });
  }, [detail, editing]);
  const checked = answer?.kind === "correction" || answer?.kind === "confirmation";
  const busy = detail?.state === "queued" || detail?.state === "running";
  const canConfirm = grid.can_edit && Boolean(detail?.agent_answer) && !checked;
  const left =
    filterMode === "attention"
      ? nextAttentionInFile(row, grid.columns, column.column_id)
      : nextInFile(row, grid.columns, column.column_id);
  const goOn = () => (left ? onNext() : following ? onNextFile() : onDone());
  const save = async (action: "correct" | "confirm") => {
    if ((await state.submitChange(action)) && left) onNext();
  };
  actionsRef.current = {
    confirm: () => {
      if (!detail || editing || saving || justChanged || Date.now() - shownAtRef.current < 350) return;
      if (canConfirm) void save("confirm");
      else if (checked || !grid.can_edit) goOn();
    },
    correct: () => {
      if (grid.can_edit && detail && !editing) state.startCorrect();
    },
    cancelEdit: () => {
      if (!editing) return false;
      setEditing(false);
      return true;
    },
  };
  useSelectionRef.current = (s) => {
    const value = valueFromSelection(column, s.text);
    if (editing) {
      if (value !== null) {
        state.form.setEditStated(true);
        state.form.setEditValue(value);
      }
      state.form.setEditSource({ quote: s.text, page: s.page });
    } else {
      const kept = answer?.stated && value === null ? answer.display : "";
      state.startCorrect({ value: value ?? kept, quote: s.text, page: s.page });
    }
  };
  return { editing, setEditing, answer, evidence, boxRef, checked, busy, canConfirm, left, goOn, save };
}

type AnswerBodyPaneProps = {
  placeKey: string;
  grid: GridDetail;
  column: GridColumn;
  isPdf: boolean;
  passage: Passage | null;
  passageFound: boolean;
  following: GridRow | null;
  onPassage: (p: Passage) => void;
  onFind: (words: string) => void;
  onDone: () => void;
  state: ReturnType<typeof useCellAnswer>;
  detail: GridCellDetail;
  answerEditing: ReturnType<typeof useAnswerEditing>;
  showNotes: boolean;
  setShowNotes: Dispatch<SetStateAction<boolean>>;
  showHistory: boolean;
  setShowHistory: Dispatch<SetStateAction<boolean>>;
  proof: CellProofInfo;
  showReasonsUpfront: boolean;
  reasons: string[];
};

function AnswerBodyPane({
  placeKey,
  grid,
  column,
  isPdf,
  passage,
  passageFound,
  following,
  onPassage,
  onFind,
  onDone,
  state,
  detail,
  answerEditing,
  showNotes,
  setShowNotes,
  showHistory,
  setShowHistory,
  proof,
  showReasonsUpfront,
  reasons,
}: AnswerBodyPaneProps) {
  const { saving } = state;
  const { editing, setEditing, answer, evidence, boxRef, checked, left, save } = answerEditing;

  return (
    <div className="flex flex-col gap-[11px] px-3 pt-0.5 pb-[13px]" ref={boxRef}>
      <AnswerCard
        column={column}
        state={state}
        detail={detail}
        answer={answer}
        showNotes={showNotes}
        setShowNotes={setShowNotes}
        proof={proof}
        showReasonsUpfront={showReasonsUpfront}
        reasons={reasons}
      />

      {evidence.length > 0 ? (
        <AnswerEvidence
          placeKey={placeKey}
          isPdf={isPdf}
          passage={passage}
          passageFound={passageFound}
          onPassage={onPassage}
          evidence={evidence}
        />
      ) : (
        isPdf &&
        answer && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 self-start p-0 border-0 bg-transparent text-[var(--brand-accent)] text-[12.5px] text-left cursor-pointer hover:underline"
            onClick={() => onFind(column.title)}
          >
            <Search size={12} /> Look for “{column.title}” in the document
          </button>
        )
      )}

      {editing ? (
        <CorrectionForm
          column={column}
          form={state.form}
          saving={saving}
          onSave={() => void save("correct")}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <AnswerActions
          grid={grid}
          following={following}
          state={state}
          detail={detail}
          answerEditing={answerEditing}
          showHistory={showHistory}
          setShowHistory={setShowHistory}
        />
      )}

      {checked && !left && <ConfirmedNotice following={following} onDone={onDone} />}

      {showHistory && <HistoryList items={detail.history} />}
    </div>
  );
}

function ActiveAnswer({
  placeKey,
  grid,
  row,
  column,
  isPdf,
  filterMode,
  passage,
  passageFound,
  following,
  actionsRef,
  useSelectionRef,
  onPassage,
  onFind,
  onRowsUpdated,
  onAskAgain,
  onNext,
  onNextFile,
  onDone,
}: {
  placeKey: string;
  grid: GridDetail;
  row: GridRow;
  column: GridColumn;
  isPdf: boolean;
  filterMode: "all" | "unchecked" | "attention";
  passage: Passage | null;
  passageFound: boolean;
  following: GridRow | null;
  actionsRef: React.RefObject<{ confirm: () => void; correct: () => void; cancelEdit: () => boolean } | null>;
  useSelectionRef: React.RefObject<((s: PdfSelection) => void) | null>;
  onPassage: (p: Passage) => void;
  onFind: (words: string) => void;
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: AskAgain;
  onNext: () => void;
  onNextFile: () => void;
  onDone: () => void;
}) {
  const cell = row.cells[column.column_id];
  const state = useCellAnswer({
    gridId: grid.grid_id,
    spaceId: grid.space_id,
    rowId: row.row_id,
    columnId: column.column_id,
    cellSignature: JSON.stringify([row.text_state, row.text_error, row.notice, cell]),
    onRowsUpdated,
    onAskAgain,
    quiet: true,
  });
  const { detail, loading, error } = state;
  const answerEditing = useAnswerEditing({
    placeKey,
    grid,
    row,
    column,
    filterMode,
    following,
    actionsRef,
    useSelectionRef,
    onPassage,
    onNext,
    onNextFile,
    onDone,
    state,
  });
  const { answer, evidence, boxRef, checked } = answerEditing;
  const [showNotes, setShowNotes] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  if (loading || error || !detail) {
    return (
      <div className="flex flex-col gap-[11px] px-3 pt-0.5 pb-[13px]" ref={boxRef}>
        {error ? (
          <div className="alert-box">{error}</div>
        ) : (
          <div className="lbl">
            <Loader2 size={13} className="animate-spin inline" /> Loading answer…
          </div>
        )}
      </div>
    );
  }
  const hasMissingEvidence = evidence.some((e) => Boolean(e.missing));
  const checkFailed = Boolean(answer?.check_flag) || hasMissingEvidence;
  const proof = describeCellProof({
    checkedByPerson:
      answer?.kind === "correction" ? "correction" : answer?.kind === "confirmation" ? "confirmation" : "",
    createdByName: answer?.created_by_name,
    flag: detail.flag,
    flagReason: detail.flag_reason,
    error: detail.error,
    state: detail.state,
    confidence: answer?.confidence ?? null,
    stated: answer?.stated ?? null,
    hasAnswer: Boolean(answer),
    checkFailed,
    hasMissingEvidence,
  });
  const showReasonsUpfront = Boolean(
    detail.flag || detail.error || hasMissingEvidence || proof.tone === "warn" || proof.tone === "alert",
  );
  const reasons = !checked && answer ? answer.reasons : [];
  return (
    <AnswerBodyPane
      placeKey={placeKey}
      grid={grid}
      column={column}
      isPdf={isPdf}
      passage={passage}
      passageFound={passageFound}
      following={following}
      onPassage={onPassage}
      onFind={onFind}
      onDone={onDone}
      state={state}
      detail={detail}
      answerEditing={answerEditing}
      showNotes={showNotes}
      setShowNotes={setShowNotes}
      showHistory={showHistory}
      setShowHistory={setShowHistory}
      proof={proof}
      showReasonsUpfront={showReasonsUpfront}
      reasons={reasons}
    />
  );
}

function PdfPane({
  pdfRef,
  spaceId,
  artifactId,
  page,
  passage,
  target,
  onFound,
  canUse,
  onUse,
}: {
  pdfRef: React.RefObject<PdfDocumentHandle | null>;
  spaceId: string;
  artifactId: string;
  page: number | null;
  passage: Passage | null;
  target: string;
  onFound: (found: boolean) => void;
  canUse: boolean;
  onUse: (s: PdfSelection) => void;
}) {
  const url = useMemo(() => api.artifactContentUrl(artifactId), [artifactId]);
  const quotes = useMemo(
    () =>
      (passage?.others ?? [])
        .filter((e) => e.quote && !e.missing)
        .map((e) => ({ quote: e.quote!, page: e.page, active: e === passage?.evidence })),
    [passage],
  );

  return (
    <PdfDocument
      ref={pdfRef}
      url={url}
      spaceId={spaceId}
      artifactId={artifactId}
      page={page}
      target={target}
      quotes={quotes}
      onQuoteFound={onFound}
      selectionAction={
        canUse
          ? (s, done) => (
              <Button
                size="sm"
                variant="accent"
                onClick={() => {
                  onUse(s);
                  done();
                }}
              >
                <Edit3 size={12} /> Use as the answer
              </Button>
            )
          : undefined
      }
    />
  );
}

function FilePane({
  drawerRef,
  me,
  spaceId,
  artifactId,
  evidence,
  ready,
}: {
  drawerRef: React.RefObject<ArtifactDrawerHandle | null>;
  me: string;
  spaceId: string;
  artifactId: string;
  evidence: GridEvidenceItem | null;
  ready: boolean;
}) {
  const [shown, setShown] = useState(artifactId);
  const keptRef = useRef<GridEvidenceItem | null>(null);
  const everRef = useRef(false);
  if (ready) {
    if (evidence) keptRef.current = evidence;
    everRef.current = true;
  }
  const at = keptRef.current;
  const anchor = useMemo<ReviewAnchor | null>(
    () =>
      at?.cell || at?.sheet
        ? {
            kind: "cell",
            ...(at.sheet ? { sheet: at.sheet } : {}),
            range: at.cell ?? "",
            ...(at.quote ? { quote: at.quote } : {}),
          }
        : null,
    [at],
  );
  const context = useMemo(() => ({ spaceId, me }), [spaceId, me]);
  if (!everRef.current) return <div className="lbl p-6">Opening the document…</div>;
  return (
    <SpaceContext value={context}>
      <Suspense fallback={<div className="lbl p-6">Opening the document…</div>}>
        <ArtifactDrawer
          ref={drawerRef}
          layout="embedded"
          escapeDisabled
          spaceId={spaceId}
          me={me}
          artifactId={shown}
          initialPage={at?.page ?? null}
          initialFocusAnchor={anchor}
          highlight={at?.quote ?? null}
          onClose={() => undefined}
          onSelectArtifact={setShown}
        />
      </Suspense>
    </SpaceContext>
  );
}
