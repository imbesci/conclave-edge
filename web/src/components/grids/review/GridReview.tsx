import { useCallback, useEffect, useRef, useState } from "react";

import { checkedCount, isAlertCell, needsAttention, nextFile, nextInFile } from "@/lib/grids/grid-review";
import type { GridDetail, GridRow } from "@/lib/grids/grid-types";
import { preloadPdfViewer } from "@/lib/files/viewer-preload";
import { type PdfSelection } from "@/components/review/pdf/pdf-document-types";
import { useOpenEvidence } from "@/components/viewers/evidence/EvidenceLink";
import { type AskAgain } from "../cell/useCellAnswer";
import "../grids.css";
import { useReviewPanel } from "./hooks/useReviewPanel";
import type { Passage, ReviewPlace } from "./grid-review-types";
import { useReviewNavigation } from "./hooks/useReviewNavigation";
import { ReviewAnswerPane } from "./ReviewAnswerPane";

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
