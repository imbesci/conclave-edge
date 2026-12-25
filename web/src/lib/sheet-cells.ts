import type { XlsxCellRange, XlsxViewerController } from "@extend-ai/react-xlsx/vanilla";

import { sumUp, type SelectionSum } from "./formula-refs";

const MAX_CELLS = 20_000; // adding up more isn't worth keeping the page busy
const ROWS_AT_ONCE = 128; // what the viewer itself reads in one go

type WorkerCell = {
  col: number;
  value?: string | null;
  numericValue?: number;
  isMergedSecondary?: boolean;
  style?: { numberFormat?: { isDateFormat?: boolean } };
};

export type SelectionRead = {
  /** What several cells come to. */
  sums: SelectionSum | null;
  /** The number in a single cell with all its digits, where the sheet shows it rounded. */
  number: number | null;
};

/** Reads the selected cells of the open sheet; null when nothing is in them, or too much. */
export async function readSelection(ctrl: XlsxViewerController, box: XlsxCellRange): Promise<SelectionRead | null> {
  const sheet = ctrl.activeSheet;
  const [top, left] = [Math.min(box.start.row, box.end.row), Math.min(box.start.col, box.end.col)];
  // A whole column or row counts as far as the sheet is filled.
  const bottom = Math.min(Math.max(box.start.row, box.end.row), sheet ? sheet.maxUsedRow : 0);
  const right = Math.min(Math.max(box.start.col, box.end.col), sheet ? sheet.maxUsedCol : 0);
  const size = (bottom - top + 1) * (right - left + 1);
  if (!sheet || bottom < top || right < left || size > MAX_CELLS) return null;

  const cells: { raw: unknown; isDate: boolean }[] = [];
  if (!ctrl.isWorkerBacked || !ctrl.getRowsBatchAsync) {
    ctrl.getClipboardData({
      formatCell: (c) => {
        cells.push(c);
        return c.formatted;
      },
    });
    return read(cells);
  }
  for (let row = top; row <= bottom; row += ROWS_AT_ONCE) {
    const count = Math.min(ROWS_AT_ONCE, bottom - row + 1);
    const rows = (await ctrl.getRowsBatchAsync(sheet.workbookSheetIndex, row, count)) as { cells?: WorkerCell[] }[] | null;
    for (const c of rows?.flatMap((r) => r.cells ?? []) ?? [])
      if (c.col >= left && c.col <= right && !c.isMergedSecondary)
        cells.push({ raw: c.numericValue ?? c.value ?? null, isDate: Boolean(c.style?.numberFormat?.isDateFormat) });
  }
  return read(cells);
}

function read(cells: { raw: unknown; isDate: boolean }[]): SelectionRead {
  const [only, ...more] = cells;
  return {
    sums: sumUp(cells),
    number: only && !more.length && !only.isDate && typeof only.raw === "number" ? only.raw : null,
  };
}
