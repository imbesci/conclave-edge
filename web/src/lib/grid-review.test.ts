import { describe, expect, it } from "vitest";

import { bestEvidence, nextFile, nextInFile, valueFromSelection } from "./grid-review";
import type { AnswerType, GridColumn, GridEvidenceItem, GridRow } from "./grids";

const col = (column_id: string, answer_type: AnswerType = "text", options: string[] = []) =>
  ({ column_id, title: column_id, answer_type, options }) as unknown as GridColumn;
const row = (row_id: string, cells: Record<string, string>) =>
  ({
    row_id,
    cells: Object.fromEntries(
      Object.entries(cells).map(([k, v]) => [k, v === "done" ? { state: "answered", checked_by_person: "confirmation" } : { state: v }]),
    ),
  }) as unknown as GridRow;

describe("finding what still needs a person", () => {
  const columns = [col("a"), col("b"), col("c")];
  it("goes on from the current answer, then around, skipping checked ones and ones being read", () => {
    const r = row("1", { a: "answered", b: "answered", c: "running" });
    expect(nextInFile(r, columns, "a")).toBe("b");
    expect(nextInFile(r, columns, "b")).toBe("a");
    expect(nextInFile(row("2", { a: "done", b: "answered", c: "done" }), columns, "b")).toBeNull();
  });
  it("goes on to the next file with something left", () => {
    const rows = [row("1", { a: "answered" }), row("2", { a: "answered" }), row("3", { a: "done" })];
    expect(nextFile(rows, columns, "2")?.row_id).toBe("1");
    expect(nextFile([rows[2]!], columns, "3")).toBeNull();
  });
});

it("starts with the passage that holds the answer, not the table's heading", () => {
  const e = [{ quote: "Metric ($M) FY 2025A FY 2026A" }, { quote: "Regulated Revenue $3,245 $3,420" }] as GridEvidenceItem[];
  expect(bestEvidence(e, "$3,420m")).toBe(1);
  expect(bestEvidence(e, "Harbor")).toBe(0);
  expect(bestEvidence([], "x")).toBe(0);
});

it("reads an answer out of selected words", () => {
  const n = col("n", "number");
  expect(valueFromSelection(n, "not to exceed $3,420.5 million")).toBe("3420.5");
  expect(valueFromSelection(n, "(12.4)")).toBe("-12.4");
  expect(valueFromSelection(n, "none")).toBeNull();
  const d = col("d", "date");
  expect(valueFromSelection(d, "The Maturity Date is June 3, 2029")).toBe("2029-06-03");
  expect(valueFromSelection(d, "15th day of March 2027")).toBe("2027-03-15");
  expect(valueFromSelection(d, "03/04/2027")).toBeNull(); // could be either month
  expect(valueFromSelection(col("c", "choice", ["Senior", "Junior"]), "senior secured")).toBe("Senior");
  expect(valueFromSelection(col("y", "yes_no"), "The borrower may prepay")).toBeNull();
});
