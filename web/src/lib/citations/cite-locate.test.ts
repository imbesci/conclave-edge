import { beforeEach, expect, it, vi } from "vitest";

import { api, clearClientCaches, type CitationEvidence } from "../api";
import { cellAnchor, locateCitation, placeOf } from "./cite-locate";

const PASSAGES: Record<string, Record<string, unknown>> = {
  "art_1#0": { text: "Safe harbor statement. Forward-looking statements involve risk.", page: 1 },
  "art_1#3": {
    text: "Other matters.\n\nNet leverage was 4.10x at year end, with covenant headroom of 18%.",
    page: 4,
  },
  art_1: {
    text: "Safe harbor statement.\n\nNet leverage was 4.10x at year end, with covenant headroom of 18%.",
    page: 1,
    pages: 9,
  },
};
const src = (object_ref: string) => ({ server: "room_files", object_ref, title: "Credit.pdf" });

beforeEach(() => {
  clearClientCaches();
  vi.restoreAllMocks();
});

const serve = (table: Record<string, Record<string, unknown>>) =>
  vi.spyOn(api, "citation").mockImplementation(async ({ server, object_ref }) => {
    if (!table[object_ref]) throw new Error("citation not found");
    return {
      server,
      object_ref,
      kind: "passage",
      title: "Credit.pdf",
      evidence: table[object_ref],
      related_artifacts: [],
    } as unknown as CitationEvidence;
  });

const claim = "Net leverage stands at 4.1x with 18% covenant headroom";

it("finds the sentence in the passage the agent named, and asks for that passage once", async () => {
  const spy = serve(PASSAGES);
  const target = {
    source: src("art_1#3"),
    allSources: [src("art_1#0"), src("art_1#3")],
    claimContext: claim,
    messageId: "m1",
  };
  const at = await locateCitation(target);
  expect(at).toMatchObject({
    page: 4,
    ord: 3,
    quote: "Net leverage was 4.10x at year end, with covenant headroom of 18%.",
  });
  expect(placeOf(at)).toBe("Page 4");
  await locateCitation(target);
  expect(spy).toHaveBeenCalledTimes(1);
});

it("looks in the other passages when the one named doesn't hold the statement", async () => {
  serve(PASSAGES);
  const at = await locateCitation({
    source: src("art_1#0"),
    allSources: [src("art_1#0"), src("art_1#3"), src("art_1#8")],
    claimContext: claim,
  });
  expect(at).toMatchObject({ ord: 3, page: 4 });
});

it("looks further when the passage named has the words but none of the figures", async () => {
  serve({
    "art_1#1": {
      text: "Stress case, FY27: freight volume falls and covenant headroom narrows on the downside.",
      page: 1,
    },
    "art_1#2": {
      text: "Severe downside (+300bp, -12% volume): covenant waiver discussion likely by Q4 2027.",
      page: 2,
    },
  });
  const at = await locateCitation({
    source: src("art_1#1"),
    allSources: [src("art_1#1"), src("art_1#2")],
    claimContext: "In the severe downside (+300bp, −12% volume) a covenant waiver is likely by Q4 2027",
  });
  expect(at).toMatchObject({ ord: 2, page: 2 });
});

it("takes the page from a passage, not from the whole document", async () => {
  serve(PASSAGES);
  const whole = { source: src("art_1"), claimContext: claim, exact: false };
  expect(await locateCitation({ ...whole, allSources: [src("art_1"), src("art_1#3")] })).toMatchObject({
    ord: 3,
    page: 4,
  });
  expect(await locateCitation({ ...whole, allSources: [src("art_1")] })).toMatchObject({
    ord: null,
    page: null,
    quote: expect.stringContaining("4.10x"),
  });
});

it("marks nothing when no words carry the statement, and stays at the passage named", async () => {
  serve(PASSAGES);
  const at = await locateCitation({
    source: src("art_1#0"),
    allSources: [src("art_1#0"), src("art_1#3")],
    claimContext: "All data comes from the desk's own files",
  });
  expect(at).toMatchObject({ ord: 0, page: 1, ranges: [], quote: null });
});

it("doesn't keep an error", async () => {
  const table: typeof PASSAGES = {};
  serve(table);
  await expect(locateCitation({ source: src("art_1#3") })).rejects.toThrow("citation not found");
  table["art_1#3"] = PASSAGES["art_1#3"]!;
  await expect(locateCitation({ source: src("art_1#3") })).resolves.toMatchObject({ ord: 3 });
});

it("names the cell of a sheet, or the row when no single cell has the number", () => {
  const text = "Facility | Maturity | Drawn\nTerm Loan B | 2030 | 231.75\nRevolver | 2029 | 18.1";
  const row = text.indexOf("Revolver");
  const best: [number, number] = [row, text.length];
  expect(cellAnchor("Sheet: Debt · rows 4-6", text, best, "The revolver has $18.1M drawn")).toEqual({
    kind: "cell",
    sheet: "Debt",
    range: "C6",
  });
  expect(cellAnchor("Sheet: Debt · rows 4-6", text, best, "The revolver matures first")).toEqual({
    kind: "cell",
    sheet: "Debt",
    range: "A6:C6",
  });
  expect(cellAnchor("CSV Table · rows 1-3", text, best, "The revolver has $18.1M drawn")).toEqual({
    kind: "cell",
    range: "C3",
  });
  expect(cellAnchor("Risk factors", text, best, "x")).toBeNull();
});

it("counts the empty cells at the start of a row", () => {
  const text = " | FY2024 | FY2025\n | Revenue | 120.5 | 131.2";
  const said = "Revenue was $131.2 million in FY2025";
  const best: [number, number] = [text.indexOf("| Revenue"), text.length];
  expect(cellAnchor("Sheet: P&L · rows 3-4", text, best, said)).toEqual({
    kind: "cell",
    sheet: "P&L",
    range: "D4",
  });
});

it("opens the sheet without a cell when two rows fit equally well", async () => {
  serve({
    "art_1#0": {
      text: "Facility | Drawn\nTerm Loan A | 250.0\nTerm Loan B | 250.0",
      heading: "Sheet: Debt · rows 4-6",
    },
  });
  const at = await locateCitation({
    source: src("art_1#0"),
    allSources: [src("art_1#0")],
    claimContext: "The term loan is $250.0 million",
  });
  expect(at).toMatchObject({
    ranges: [],
    best: null,
    quote: null,
    anchor: { kind: "cell", sheet: "Debt", range: "" },
  });
});

it("reads every passage when the one the agent named was never opened", async () => {
  serve({
    ...PASSAGES,
    "art_1#1": { text: "Management discussed net leverage and covenant headroom at length.", page: 2 },
  });
  const at = await locateCitation({
    source: src("art_1#1"),
    allSources: [src("art_1#1"), src("art_1#3")],
    claimContext: claim,
    exact: false,
  });
  expect(at).toMatchObject({ ord: 3, page: 4 });
});
