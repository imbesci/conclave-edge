import { describeCellProof } from "@/lib/grids/grid-review";
import type { GridCellBrief, GridRow } from "@/lib/grids/grid-types";

export function cellProof(cell: GridCellBrief) {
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
export function buildSelectedCellSig(selected: { rowId: string; columnId: string } | null, rows: GridRow[]) {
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
