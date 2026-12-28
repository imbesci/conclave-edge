import type { XlsxCellAddress, XlsxCellRange, XlsxSheetData, XlsxViewerController } from "@extend-ai/react-xlsx/vanilla";

import { sumUp, type SelectionSum } from "./formula-refs";

const MAX_CELLS = 20_000; // adding up more isn't worth keeping the page busy
const ROWS_AT_ONCE = 128; // what the viewer itself reads in one go

type CellStyle = { numberFormat?: { isDateFormat?: boolean } | null };
const isDate = (style: unknown) => Boolean((style as CellStyle | null | undefined)?.numberFormat?.isDateFormat);

type WorkerCell = {
  col: number;
  value?: string | null;
  numericValue?: number;
  isMergedSecondary?: boolean;
  style?: CellStyle;
};
type WorkerRow = { index: number; cells?: WorkerCell[] };

export type SelectionRead = {
  /** What several cells come to. */
  sums: SelectionSum | null;
  /** The number in the active cell with all its digits, where the sheet shows it rounded. */
  number: number | null;
};

const inherited = (sheet: XlsxSheetData, row: number, col: number) =>
  sheet.styleById[sheet.rowStyleIds[row] ?? sheet.colStyleIds[col] ?? -1];

/**
 * Reads the selected cells of the open sheet. Null when there is too much in them, or when `wanted` says that
 * the selection has moved on: a drag passes over many selections, and only the last one is worth reading.
 */
export async function readSelection(
  ctrl: XlsxViewerController,
  box: XlsxCellRange,
  wanted: () => boolean,
): Promise<SelectionRead | null> {
  await new Promise((resolve) => setTimeout(resolve, 100));
  const sheet = ctrl.activeSheet;
  if (!sheet || !wanted()) return null;
  const [top, left] = [Math.min(box.start.row, box.end.row), Math.min(box.start.col, box.end.col)];
  // A whole column or row counts as far as the sheet is filled.
  const bottom = Math.min(Math.max(box.start.row, box.end.row), sheet.maxUsedRow);
  const right = Math.min(Math.max(box.start.col, box.end.col), sheet.maxUsedCol);
  if ((bottom - top + 1) * (right - left + 1) > MAX_CELLS) return null;

  const cells: { raw: unknown; isDate: boolean }[] = [];
  let number: number | null = null;
  const add = (row: number, col: number, raw: unknown, isDate: boolean) => {
    cells.push({ raw, isDate });
    if (typeof raw === "number" && !isDate && row === ctrl.activeCell?.row && col === ctrl.activeCell.col) number = raw;
  };
  const worksheet = ctrl.isWorkerBacked ? null : ctrl.getActiveWorksheet();
  if (worksheet) {
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++) {
        if (worksheet.isMergedSecondary(row, col)) continue;
        const value = worksheet.getFormulaAt(row, col) ? worksheet.getCalculatedValueAt(row, col) : worksheet.getCellAt(row, col);
        try {
          if (!value.is_empty)
            add(row, col, value.is_error ? "#" : value.toJs(), isDate(worksheet.getCellStyleAt(row, col) ?? inherited(sheet, row, col)));
        } finally {
          value.free();
        }
      }
  }
  for (let start = top; !worksheet && start <= bottom; start += ROWS_AT_ONCE) {
    if (!wanted()) return null;
    const count = Math.min(ROWS_AT_ONCE, bottom - start + 1);
    const rows = (await ctrl.getRowsBatchAsync?.(sheet.workbookSheetIndex, start, count)) as WorkerRow[] | null | undefined;
    for (const r of rows ?? [])
      for (const c of r.cells ?? [])
        if (c.col >= left && c.col <= right && !c.isMergedSecondary)
          add(r.index, c.col, c.numericValue ?? c.value ?? null, isDate(c.style ?? inherited(sheet, r.index, c.col)));
  }
  return { sums: sumUp(cells), number };
}

const SLASHED = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

/** Whether a date can be read both month first and day first, as 3/4/2025 can. */
export function ambiguousDate(text: string): boolean {
  const [, a, b] = (SLASHED.exec(text.trim()) ?? []).map(Number);
  return Boolean(a && b) && a !== b && a! <= 12 && b! <= 12;
}

/**
 * What to store for something typed. The viewer takes only bare numbers as numbers: "$1,500", "15%" or a date
 * would become text, and every formula that uses the cell would break. A date with two readings stays as typed.
 */
export function typedValue(text: string, dateCell: boolean): string {
  const t = text.trim();
  const amount = /^(-?)[$£€]?(\d+|\d{1,3}(?:,\d{3})+)?(\.\d+)?(%?)$/.exec(t);
  if (amount && (amount[2] || amount[3])) {
    const n = Number(`${amount[1]}${(amount[2] ?? "").replaceAll(",", "")}${amount[3] ?? ""}`);
    return String(amount[4] ? Number((n / 100).toPrecision(15)) : n);
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const slashed = SLASHED.exec(t);
  const dayFirst = Number(slashed?.[1]) > 12;
  const [y, m, d] = (
    iso ? iso.slice(1) : slashed ? [slashed[3], slashed[dayFirst ? 2 : 1], slashed[dayFirst ? 1 : 2]] : []
  ).map(Number);
  if (!dateCell || ambiguousDate(t) || !y || !m || !d) return text;
  const day = new Date(Date.UTC(y, m - 1, d));
  return day.getUTCMonth() === m - 1 ? String(day.getTime() / 86_400_000 + 25_569) : text; // days since 1900, as Excel counts
}

/** Puts what was typed in the formula bar into a cell of the open sheet. True if it is a date left as text, for having two readings. */
export function enterText(ctrl: XlsxViewerController, at: XlsxCellAddress, text: string): boolean {
  if (text.startsWith("=")) {
    ctrl.setCellFormula(at, text);
    return false;
  }
  const sheet = ctrl.activeSheet;
  const style = ctrl.getActiveWorksheet()?.getCellStyleAt(at.row, at.col) ?? (sheet && inherited(sheet, at.row, at.col));
  ctrl.setCellValue(at, typedValue(text, isDate(style)));
  return isDate(style) && ambiguousDate(text);
}
