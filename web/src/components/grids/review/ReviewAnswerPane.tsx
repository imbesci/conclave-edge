import type { PdfDocumentHandle, PdfSelection } from "@/components/review/pdf/pdf-document-types";
import type { ArtifactDrawerHandle } from "@/components/viewers/artifact/artifact-drawer-props";
import { pageOfWhere } from "@/lib/grids/grid-review";
import type { GridDetail, GridRow, GridColumn } from "@/lib/grids/grid-types";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { PdfPane } from "./PdfPane";
import { ReviewQuestionList } from "./ReviewQuestionList";
import { ReviewStepper } from "./ReviewStepper";
import { FilePane } from "./FilePane";
import type { Passage } from "./grid-review-types";
import { Button } from "@/components/ui/Button";
import type { EvidenceContext } from "@/components/viewers/evidence/evidence-viewer-types";
import type { EvidenceRef } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CheckCircle2 } from "lucide-react";
import type { AskAgain } from "../cell/useCellAnswer";
import { useReviewNavigation } from "./hooks/useReviewNavigation";
import { useReviewPanel } from "./hooks/useReviewPanel";
import { ReviewHeader } from "./ReviewHeader";
import { ReviewProgress } from "./ReviewProgress";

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
export function ReviewDocument({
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
type ReviewShortcutsProps = { isPdf: boolean };
export function ReviewShortcuts({ isPdf }: ReviewShortcutsProps) {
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
type ReviewAnswerBodyProps = { props: ReviewAnswerPaneProps };

function ReviewAnswerBody({ props }: ReviewAnswerBodyProps) {
  const {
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
    fileChecked,
    fileUnchecked,
    fileAttentionCols,
    fileHasAlert,
    activeAttentionIdx,
  } = props;
  const { panelRef, goTo, filterMode, setFilterMode } = reviewNavigation;
  const { listed, panelWidth } = reviewPanel;
  return (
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
          <span className="lbl">All flagged or low-confidence answers in {row.name} have been handled.</span>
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
  );
}

export function ReviewAnswerPane(props: ReviewAnswerPaneProps) {
  const {
    grid,
    me,
    rows,
    openEvidence,
    columns,
    row,
    column,
    rowIdx,
    reviewNavigation,
    close,
    reviewPanel,
    placeKey,
    shown,
    useSelectionRef,
    setPassageFound,
    total,
    done,
    isPdf,
  } = props;
  const { drawerRef } = reviewNavigation;
  const { pdfRef, dragging, startDrag } = reviewPanel;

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

        <ReviewAnswerBody props={props} />
      </div>
    </section>
  );
}
