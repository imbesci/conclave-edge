import type { XlsxViewerController } from "@extend-ai/react-xlsx/vanilla";
import { expect, it, vi } from "vitest";

import { readSelection, typedValue } from "./sheet-cells";

const always = () => true;
const range = (r1: number, c1: number, r2: number, c2: number) => ({ start: { row: r1, col: c1 }, end: { row: r2, col: c2 } });
const controller = (rows: Record<number, object[]>, maxUsedRow = 200) => {
  const getRowsBatchAsync = vi.fn(async (_sheet: number, start: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ index: start + i, cells: rows[start + i] ?? [] })),
  );
  return {
    ctrl: {
      isWorkerBacked: true,
      activeCell: { row: 4, col: 0 },
      activeSheet: {
        maxUsedRow,
        maxUsedCol: 5,
        workbookSheetIndex: 0,
        rowStyleIds: {},
        colStyleIds: { 3: 7 },
        styleById: { 7: { numberFormat: { isDateFormat: true } } },
      },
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
  const found = await readSelection(ctrl, range(0, 1, 1_048_575, 1), always); // the whole column, as far as it is filled
  expect(found?.sums).toEqual({ count: 3, numbers: 2, sum: 182, average: 91 });
  expect(getRowsBatchAsync).toHaveBeenCalledTimes(2);
});

it("gives a single number with all its digits", async () => {
  const { ctrl } = controller({ 4: [{ col: 0, value: "33.3%", numericValue: 0.33333 }] });
  expect(await readSelection(ctrl, range(4, 0, 4, 0), always)).toEqual({ sums: null, number: 0.33333 });
  expect(await readSelection(ctrl, range(4, 0, 6, 0), always)).toEqual({ sums: null, number: 0.33333 });
  expect(await readSelection(ctrl, range(900, 0, 900, 0), always)).toEqual({ sums: null, number: null });
});

it("does not pass off another cell's number as the active one's, nor a date as a number", async () => {
  const { ctrl } = controller({ 5: [{ col: 0, value: "7", numericValue: 7 }], 6: [{ col: 3, value: "1/5/27", numericValue: 46392 }] });
  expect((await readSelection(ctrl, range(4, 0, 8, 0), always))?.number).toBeNull();
  expect((await readSelection(ctrl, range(4, 0, 8, 3), always))?.sums).toEqual({ count: 2, numbers: 1, sum: 7, average: 7 });
});

it("stops reading once the selection has moved on", async () => {
  const { ctrl, getRowsBatchAsync } = controller({});
  const wanted = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValue(false);
  expect(await readSelection(ctrl, range(0, 0, 200, 0), wanted)).toBeNull();
  expect(getRowsBatchAsync).toHaveBeenCalledTimes(1);
});

it("stores typed amounts, percentages and dates as numbers, and other text as it is", () => {
  const stored = (text: string, dateCell = false) => typedValue(text, dateCell);
  expect(["200", "$1,500.5", "-1,234,567", "15%", ".5"].map((t) => stored(t))).toEqual(["200", "1500.5", "-1234567", "0.15", "0.5"]);
  expect([stored("2030-05-06", true), stored("5/6/2030", true)]).toEqual(["47609", "47609"]);
  for (const text of ["2030-05-06", "1,23", "4.10x", "007A", "", "$", "'15%"]) expect(stored(text)).toBe(text);
  expect(stored("2030-02-31", true)).toBe("2030-02-31");
});
