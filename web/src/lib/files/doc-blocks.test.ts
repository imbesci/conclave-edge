import { expect, it } from "vitest";

import { blockWithQuote, rowTexts } from "./doc-blocks";

const table = (n: number, rows: string[][]) =>
  rows.flatMap((cells, r) => cells.map((text, c) => ({ ref: `t${n}r${r}c${c}p0`, text, place: "" })));
const blocks = [
  { ref: "p0", text: "Sources and uses", place: "" },
  ...table(1, [
    ["New debt", "1,250.0"],
    ["Total", "1,400.0"],
  ]),
  { ref: "p2", text: "Capital structure at close, with leverage", place: "" },
  ...table(3, [
    ["Senior", "900.0", "2.9x"],
    ["Total", "1,250.0", "4.1x"],
  ]),
];

it("finds a table row by its cells together, not by one that other rows have too", () => {
  const hit = blockWithQuote(blocks, "Total | 1,250.0 | 4.1x")!;
  expect(hit.ref).toBe("t3r1c0p0");
  expect(rowTexts(blocks, hit)).toEqual(["Total", "1,250.0", "4.1x"]);
  expect(blockWithQuote(blocks, "Equity | 1,250.0 | 9.9x")).toBeUndefined();
  expect(
    blockWithQuote([...blocks, ...table(9, [["Total", "1,250.0", "4.1x"]])], "Total | 1,250.0 | 4.1x"),
  ).toBeUndefined();
});

it("still finds a paragraph", () => {
  expect(blockWithQuote(blocks, "structure at close")?.ref).toBe("p2");
});
