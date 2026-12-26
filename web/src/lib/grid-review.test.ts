import { describe, expect, it } from "vitest";

import {
  attentionCount,
  bestEvidence,
  describeCellProof,
  needsAttention,
  nextFile,
  nextInFile,
  stepAttentionInFile,
  valueFromSelection,
} from "./grid-review";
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

describe("calibrated deal grid proof helpers", () => {
  it("maps flags, missing quotes, not-stated, re-ask errors, confidence, and human sign-off into clear trust tiers", () => {
    expect(describeCellProof({ confidence: "high", stated: true, hasAnswer: true })).toMatchObject({
      tone: "verified",
      label: "Verified",
    });
    expect(describeCellProof({ confidence: "medium", stated: true, hasAnswer: true })).toMatchObject({
      tone: "context",
      label: "Check context",
    });
    expect(describeCellProof({ confidence: "medium", stated: false, hasAnswer: true })).toMatchObject({
      tone: "context",
      label: "Not found",
    });
    expect(describeCellProof({ confidence: "low", stated: true, hasAnswer: true })).toMatchObject({
      tone: "warn",
      label: "Needs a look",
    });
    expect(describeCellProof({ flag: "rule", confidence: "high", hasAnswer: true })).toMatchObject({
      tone: "warn",
      label: "Rule flag",
    });
    expect(describeCellProof({ flag: "rule", checkFailed: true, hasAnswer: true })).toMatchObject({
      tone: "alert",
      label: "Check failed",
    });
    expect(describeCellProof({ flag: "check", confidence: "low" })).toMatchObject({ tone: "alert", label: "Check failed" });
    expect(describeCellProof({ confidence: "high", hasMissingEvidence: true })).toMatchObject({ tone: "alert", label: "Check failed" });
    expect(describeCellProof({ error: "Timed out", hasAnswer: true })).toMatchObject({
      tone: "warn",
      label: "Re-ask failed",
    });
    expect(describeCellProof({ error: "Timed out", hasAnswer: false })).toMatchObject({
      tone: "alert",
      label: "Couldn't answer",
    });
    expect(describeCellProof({ checkedByPerson: "confirmation", createdByName: "Ana", flag: "check" })).toMatchObject({
      tone: "signed",
      label: "Confirmed by Ana",
    });
  });

  it("identifies and steps in column order across unchecked attention items (including from mid-list unflagged items)", () => {
    const columns = [col("a"), col("b"), col("c"), col("d"), col("e")];
    const r = {
      row_id: "r1",
      cells: {
        a: { state: "answered", confidence: "high" },
        b: { state: "answered", flag: "check", confidence: "low" },
        c: { state: "answered", flag: "rule", checked_by_person: "confirmation" },
        d: { state: "answered", confidence: "high" },
        e: { state: "answered", confidence: "low" },
      },
    } as unknown as GridRow;
    expect(needsAttention(r, "a")).toBe(false);
    expect(needsAttention(r, "b")).toBe(true);
    expect(needsAttention(r, "c")).toBe(false); // already confirmed by person
    expect(needsAttention(r, "d")).toBe(false);
    expect(needsAttention(r, "e")).toBe(true);
    expect(attentionCount(r, columns)).toBe(2);
    // From mid-list unflagged column d, +1 goes forward to e and -1 goes backward to b
    expect(stepAttentionInFile(r, columns, "d", 1)).toBe("e");
    expect(stepAttentionInFile(r, columns, "d", -1)).toBe("b");
    expect(stepAttentionInFile(r, columns, "a", 1)).toBe("b");
    expect(stepAttentionInFile(r, columns, "b", 1)).toBe("e");
    expect(stepAttentionInFile(r, columns, "e", 1)).toBe("b");
    expect(stepAttentionInFile(r, columns, "b", -1)).toBe("e");
  });
});
