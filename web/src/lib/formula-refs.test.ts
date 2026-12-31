import { expect, it } from "vitest";

import { formulaParts, sumUp } from "./formula-refs";

const refs = (f: string) => formulaParts(f).flatMap((p) => (p.ref ? [[p.ref.sheet, p.ref.range]] : []));

it("finds the cells a formula names", () => {
  expect(refs("=SUM(B2:B11)/$C$4")).toEqual([
    [undefined, "B2:B11"],
    [undefined, "C4"],
  ]);
  expect(refs("=Inputs!B3*'Q1 ''27'!D9")).toEqual([
    ["Inputs", "B3"],
    ["Q1 '27", "D9"],
  ]);
  expect(refs("=SUMIF(A:A,b7,Data!C:C)")).toEqual([
    [undefined, "A:A"],
    [undefined, "B7"],
    ["Data", "C:C"],
  ]);
});

it("leaves names, functions, quotes and other workbooks alone", () => {
  expect(refs('=LOG10(5)&"see B4"&rate_A1&TAX2027_x')).toEqual([]);
  expect(refs("=[1]Prices!A1+[Book2.xlsx]Sheet1!B2")).toEqual([]);
  const f = "=IF('My Sheet'!A1>0,\"yes A1\",B2)";
  expect(
    formulaParts(f)
      .map((p) => p.text)
      .join(""),
  ).toBe(f);
});

it("adds up what is selected", () => {
  const n = (raw: unknown, isDate = false) => ({ raw, isDate });
  expect(sumUp([n(2), n(4), n("x"), n(45000, true), n(null)])).toEqual({
    count: 4,
    numbers: 2,
    sum: 6,
    average: 3,
  });
  expect(sumUp([n(2), n(null)])).toBeNull();
});
