import { describe, expect, it } from "vitest";

import { findAll, findQuoteRanges } from "./pdf-text";

const read = (items: string[], ranges: { item: number; start: number; end: number }[]) =>
  ranges.map((r) => items[r.item]!.slice(r.start, r.end)).join("|");

describe("finding a quote on a PDF page", () => {
  it("ignores how the page splits its text, its spaces and its punctuation marks", () => {
    const page = ["Harbor Utilities ", "\u2014", " 2027 Grid", "Capex & Credit Review", "Other"];
    expect(read(page, findQuoteRanges(page, "utilities - 2027 grid capex"))).toBe(
      "Utilities|\u2014|2027 Grid|Capex",
    );
  });

  it("finds a table row whose cells come in another order", () => {
    const page = ["Metric", "Total Debt", "$4,460", "$4,210", "$4,720", "Net Debt", "$3,995"];
    expect(read(page, findQuoteRanges(page, "Total Debt $4,210 $4,460 $4,720"))).toBe(
      "Total Debt|$4,460|$4,210|$4,720",
    );
  });

  it("finds nothing rather than something else", () => {
    const page = ["The covenant caps leverage at 4.5x."];
    expect(findQuoteRanges(page, "Total Debt $4,210 $4,460")).toEqual([]);
    expect(findQuoteRanges(page, "12.5%")).toEqual([]);
    expect(findAll(page, "   ")).toEqual([]);
  });

  it("finds every place a word appears", () => {
    const page = ["Debt and net debt", "Debts"];
    expect(findAll(page, "debt")).toHaveLength(3);
  });
});
