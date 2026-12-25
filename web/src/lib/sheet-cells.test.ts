import type { XlsxViewerController } from "@extend-ai/react-xlsx/vanilla";
import { expect, it, vi } from "vitest";

import { readSelection } from "./sheet-cells";

const range = (r1: number, c1: number, r2: number, c2: number) => ({ start: { row: r1, col: c1 }, end: { row: r2, col: c2 } });
const controller = (rows: Record<number, object[]>, maxUsedRow = 200) => {
  const getRowsBatchAsync = vi.fn(async (_sheet: number, start: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ index: start + i, cells: rows[start + i] ?? [] })),
  );
  return {
    ctrl: {
      isWorkerBacked: true,
      activeSheet: { maxUsedRow, maxUsedCol: 5, workbookSheetIndex: 0 },
      getRowsBatchAsync,
    } as unknown as XlsxViewerController,
    getRowsBatchAsync,
  };
};

it("adds up the numbers of the selected columns only, without dates and merged copies", async () => {
  const { ctrl, getRowsBatchAsync } = controller({
    1: [{ col: 1, value: "$150.0", numericValue: 150 }, { col: 2, value: "9", numericValue: 9 }],
    2: [{ col: 1, value: "$32.0", numericValue: 32 }],
    3: [{ col: 1, value: "1/5/2027", numericValue: 46392, style: { numberFormat: { isDateFormat: true } } }],
    150: [{ col: 1, value: "", isMergedSecondary: true, numericValue: 1000 }],
  });
  const found = await readSelection(ctrl, range(0, 1, 1_048_575, 1)); // the whole column, as far as it is filled
  expect(found?.sums).toEqual({ count: 3, numbers: 2, sum: 182, average: 91 });
  expect(getRowsBatchAsync).toHaveBeenCalledTimes(2);
});

it("gives a single number with all its digits", async () => {
  const { ctrl } = controller({ 4: [{ col: 0, value: "33.3%", numericValue: 0.33333 }] });
  expect(await readSelection(ctrl, range(4, 0, 4, 0))).toEqual({ sums: null, number: 0.33333 });
  expect(await readSelection(ctrl, range(5, 0, 5, 0))).toEqual({ sums: null, number: null });
  expect(await readSelection(ctrl, range(900, 0, 900, 0))).toBeNull();
});
