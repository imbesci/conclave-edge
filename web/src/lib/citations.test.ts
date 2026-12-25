import { expect, it } from "vitest";

import { indexCitations, isFigure, rehypeCitations } from "./citations";
import { groupSteps, mergeSteps, type RunStep } from "./run-steps";

const sources = [
  { server: "docs", object_ref: "doc-a#0" },
  { server: "docs", object_ref: "doc-a#1" },
  { server: "store1", object_ref: "exp-b" },
  { server: "docs", object_ref: "unused" },
];
const text = (value: string) => ({ type: "text", value });
const code = (value: string) => ({ type: "element", tagName: "code", children: [text(value)] });

it("numbers sources in the order the answer cites them", () => {
  const index = indexCitations("B (`exp-b`). A (`doc-a#1`, `doc-a#0`). Run `make up`.", sources);
  expect(index.cited.map((g) => g.baseRef)).toEqual(["exp-b", "doc-a"]);
  expect(index.others.map((g) => g.baseRef)).toEqual(["unused"]);
  expect(index.resolve("doc-a#1")).toMatchObject({ n: 2, source: { object_ref: "doc-a#1" } });
  expect(index.resolve("make up")).toBeNull();
});

it("replaces a bracketed run of ids with one marker and leaves other brackets alone", () => {
  const p = { type: "element", tagName: "p", children: [text("A ("), code("a"), text(", "), code("b"), text("). See ("), code("x"), text(")")] };
  rehypeCitations({ isSource: (id) => id !== "x" })({ type: "root", children: [p] });
  expect(p.children.map((k) => ("value" in k ? k.value : k.tagName))).toEqual(["A", "cite-ref", ". See (", "code", ")"]);
  expect((p.children[1] as { properties?: unknown }).properties).toEqual({ dataRefs: ["a", "b"] });
});

it("tells figures from code", () => {
  for (const f of ["$337.0M", "+45 bps", "$182.0M / $250.0M", "3.75%–4.00%", "4.10x"]) expect(isFigure(f), f).toBe(true);
  for (const c of ["exp-northwind", "HY-1", "art_5b5", "2026-01-02", "SELECT 1"]) expect(isFigure(c), c).toBe(false);
});

it("groups similar steps, and never lets a late live update reopen a finished one", () => {
  const step = (id: string, tool: string, over: Partial<RunStep> = {}): RunStep => ({ id, tool, label: tool, role: "lead", status: "done", ...over });
  const saved = [step("1", "store1.search"), step("2", "docs.read", { args: "doc=a" }), step("3", "sandbox.office_create", { args: "path=x/Deck.pptx · format=pptx" })];
  const merged = mergeSteps(saved, [step("1", "store1.search", { status: "running" }), step("4", "sandbox.python", { status: "running" })]);
  expect(groupSteps(merged).map((g) => [g.title, g.steps.length, g.running])).toEqual([
    ["Searched the warehouse, read 1 source", 2, false],
    ["Created Deck.pptx", 1, false],
    ["Running Python", 1, true],
  ]);
});

it("also takes ids in plain brackets, when every one of them is a source", () => {
  const answer = "Debt rose (exp-b). Rates fell [doc-a#1; exp-b]. See (note 4) and (exp-b, exp-zz).";
  expect(indexCitations(answer, sources).cited.map((g) => g.baseRef)).toEqual(["exp-b", "doc-a"]);
  const known = new Set(["exp-b", "doc-a#1"]);
  const p = { type: "element", tagName: "p", children: [text(answer)] };
  rehypeCitations({ isSource: (id) => known.has(id) })({ type: "root", children: [p] });
  expect(p.children.map((k) => ("value" in k ? k.value : (k as unknown as { properties: { dataRefs: string[] } }).properties.dataRefs))).toEqual([
    "Debt rose",
    ["exp-b"],
    ". Rates fell",
    ["doc-a#1", "exp-b"],
    ". See (note 4) and (exp-b, exp-zz).",
  ]);
});
