import { expect, it } from "vitest";

import { formulaPieces, namesUsed, prettySigns, renameInFormula, suggest, wordAt, type Named } from "./formula-text";

const NAMES: Named[] = [
  { name: "gross_return", label: "Gross return", kind: "input", value: "14%" },
  { name: "carry_rate", label: "Carry rate", kind: "input" },
  { name: "carry_drag", label: "Carry drag", kind: "step" },
  { name: "fee_tiers", label: "Fee tiers", kind: "table" },
];

it("finds the names a formula reads, and leaves functions, numbers and quoted text alone", () => {
  expect(namesUsed('if(rating = "carry_rate", max(Carry_Rate, 5 bps), lookup(fee_tiers, 1e3)) + carry_rate')).toEqual(["rating", "carry_rate", "fee_tiers"]);
  expect(namesUsed("true and not(periods > period)")).toEqual([]);
  expect(formulaPieces("a+b").map((p) => p.text).join("")).toBe("a+b");
});

it("renames one name everywhere without touching longer names or text", () => {
  expect(renameInFormula('carry + carry_rate * "carry" + CARRY', "carry", "carried")).toBe('carried + carry_rate * "carry" + carried');
});

it("writes operators the way people do", () => {
  expect(prettySigns(" * 2 / 3 - 1 >= 0")).toBe(" × 2 ÷ 3 − 1 ≥ 0");
});

it("knows the word at the caret, but not inside quotes or in the middle of a word", () => {
  expect(wordAt("max(car", 7)).toEqual({ start: 4, word: "car" });
  expect(wordAt("carry", 3)).toBeNull();
  expect(wordAt('x = "car', 8)).toBeNull();
  expect(wordAt("1 + ", 4)).toBeNull();
});

it("offers the calculator's own names before functions, matching labels as well as names", () => {
  expect(suggest("car", NAMES).map((s) => s.insert)).toEqual(["carry_rate", "carry_drag"]);
  expect(suggest("ret", NAMES).map((s) => s.insert)).toEqual(["gross_return"]);
  expect(suggest("ma", NAMES).map((s) => s.insert)).toEqual(["max("]);
  expect(suggest("carry_rate", NAMES).map((s) => s.insert)).toEqual([]);
  expect(suggest("g", NAMES)[0]!.hint).toBe("input · 14%");
});
