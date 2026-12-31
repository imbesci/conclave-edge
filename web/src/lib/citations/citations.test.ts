import { expect, it } from "vitest";

import { isFigure, startOf } from "./figures";
import { withSourceList } from "./source-list";
import { rehypeCitations } from "./rehype-citations";
import { indexCitations } from "./citation-index";
import { groupSteps } from "../runs/steps/step-groups";
import { mergeSteps, type RunStep } from "../runs/steps/run-step";
import { preview } from "../format/preview";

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
  const p = {
    type: "element",
    tagName: "p",
    children: [text("A ("), code("a"), text(", "), code("b"), text("). See ("), code("x"), text(")")],
  };
  rehypeCitations({ isSource: (id) => id !== "x" })({ type: "root", children: [p] });
  expect(p.children.map((k) => ("value" in k ? k.value : k.tagName))).toEqual([
    "A",
    "cite-ref",
    " See (",
    "code",
    ")",
  ]);
  expect((p.children[1] as { properties?: unknown }).properties).toEqual({
    dataRefs: ["a", "b"],
    dataTail: ".",
  });
});

it("tells figures from code", () => {
  for (const f of ["$337.0M", "+45 bps", "$182.0M / $250.0M", "3.75%–4.00%", "4.10x"])
    expect(isFigure(f), f).toBe(true);
  for (const c of ["exp-northwind", "HY-1", "art_5b5", "2026-01-02", "SELECT 1"])
    expect(isFigure(c), c).toBe(false);
});

it("groups similar steps, and never lets a late live update reopen a finished one", () => {
  const step = (id: string, tool: string, over: Partial<RunStep> = {}): RunStep => ({
    id,
    tool,
    label: tool,
    role: "lead",
    status: "done",
    ...over,
  });
  const saved = [
    step("1", "store1.search"),
    step("2", "docs.read", { args: "doc=a" }),
    step("3", "sandbox.office_create", { args: "path=x/Deck.pptx · format=pptx" }),
  ];
  const merged = mergeSteps(saved, [
    step("1", "store1.search", { status: "running" }),
    step("4", "sandbox.python", { status: "running" }),
  ]);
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
  expect(
    p.children.map((k) =>
      "value" in k ? k.value : (k as unknown as { properties: { dataRefs: string[] } }).properties.dataRefs,
    ),
  ).toEqual([
    "Debt rose",
    ["exp-b"],
    " Rates fell",
    ["doc-a#1", "exp-b"],
    " See (note 4) and (exp-b, exp-zz).",
  ]);
});

it("reads the short ways agents write several passages of one document", () => {
  const many = [0, 1, 2, 3, 4].map((n) => ({
    server: "room_files",
    object_ref: `art_9#${n}`,
    title: "Memo.pdf",
  }));
  const index = indexCitations("A `art_9#1,#3`. B `#4`.", many);
  expect(index.cited).toHaveLength(1);
  const known = new Set(many.map((m) => m.object_ref));
  const p = {
    type: "element",
    tagName: "p",
    children: [
      text("A "),
      code("art_9#1,#3"),
      text(". B "),
      code("#4"),
      text(". C "),
      code("art_9#0-2"),
      text("."),
    ],
  };
  rehypeCitations({ isSource: (id) => known.has(id) })({ type: "root", children: [p] });
  const refs = p.children.flatMap((k) =>
    "tagName" in k && k.tagName === "cite-ref"
      ? [(k as unknown as { properties: { dataRefs: string[] } }).properties.dataRefs]
      : [],
  );
  expect(refs).toEqual([["art_9#1", "art_9#3"], ["art_9#4"], ["art_9#0", "art_9#1", "art_9#2"]]);
});

it("leaves a plain (#12) in a sentence alone, unless that passage was read", () => {
  const read = [1, 13].map((n) => ({ server: "room_files", object_ref: `art_9#${n}`, title: "Memo.pdf" }));
  const known = new Set(["art_9#1", "art_9#13"]);
  const p = {
    type: "element",
    tagName: "p",
    children: [text("A "), code("art_9#1"), text(", ranked (#12) in the league table (#13).")],
  };
  rehypeCitations({ isSource: (id) => id.startsWith("art_9"), isPassage: (id) => known.has(id) })({
    type: "root",
    children: [p],
  });
  expect(p.children.flatMap((k) => ("value" in k ? [k.value] : [])).join("")).toContain(
    "ranked (#12) in the league table",
  );
  expect(p.children.filter((k) => "tagName" in k && k.tagName === "cite-ref")).toHaveLength(2);
  expect(indexCitations("A `art_9#1`, ranked (#12).", read).cited).toHaveLength(1);
});

it("falls back to the whole document when the passage named was never opened on its own", () => {
  const index = indexCitations("A `doc-w#7`.", [
    { server: "docs", object_ref: "doc-w#1" },
    { server: "docs", object_ref: "doc-w" },
  ]);
  expect(index.resolve("doc-w#7")).toMatchObject({ n: 1, exact: false, source: { object_ref: "doc-w" } });
  expect(index.resolve("doc-w#1")).toMatchObject({ exact: true });
});

it("never leaves an id a reader can't open, and hides them all while an answer is being written", () => {
  const show = (kids: unknown[], opts: Parameters<typeof rehypeCitations>[0]) => {
    const p = { type: "element", tagName: "p", children: kids as ReturnType<typeof text>[] };
    rehypeCitations(opts)({ type: "root", children: [p] });
    return p.children
      .map((k) =>
        "value" in k ? k.value : (k as unknown as { tagName: string }).tagName === "code" ? "CODE" : "",
      )
      .join("");
  };
  expect(show([text("Up 4% ("), code("calc_0a1b2c3d4e"), text(").")], {})).toBe("Up 4%.");
  expect(show([text("Up 4% ("), code("doc-new#2"), text(").")], { hideUnknown: true })).toBe("Up 4%.");
  expect(show([text("Run "), code("make up"), text(".")], { hideUnknown: true })).toBe("Run CODE.");
});

it("copies an answer with numbers and a list of sources, or without either", () => {
  const answer = "Debt rose (`exp-b`). Rates fell `doc-a#1`.\n\n```\nx = `exp-b`\n```";
  const index = indexCitations(answer, sources);
  expect(withSourceList(answer, index, true)).toBe(
    "Debt rose [1]. Rates fell [2].\n\n```\nx = `exp-b`\n```\n\nSources\n[1] exp-b\n[2] doc-a",
  );
  expect(withSourceList(answer, index, false)).toBe("Debt rose. Rates fell.\n\n```\nx = `exp-b`\n```");
});

it("leaves source ids out of a short quote", () => {
  expect(
    preview("Leverage is 4.1x (`art_0123abcd#2`, `doc-1#3`). See `gpt-4` and [Q3 (2026)] `docs:memo#1`."),
  ).toBe("Leverage is 4.1x. See gpt-4 and [Q3 (2026)].");
});

it("reads a passage number that follows a full id in the same brackets, though that passage was never opened", () => {
  const read = [
    { server: "docs", object_ref: "art_1#0" },
    { server: "docs", object_ref: "art_1#1" },
  ];
  expect(
    withSourceList(
      "Net leverage was 4.1x (art_1#1, #3).",
      indexCitations("Net leverage was 4.1x (art_1#1, #3).", read),
      true,
    ),
  ).toContain("Sources");
  const p = { type: "element", tagName: "p", children: [text("Net leverage was 4.1x (art_1#1, #3).")] };
  rehypeCitations({ isSource: (id) => id.startsWith("art_1"), isPassage: (id) => id === "art_1#1" })({
    type: "root",
    children: [p],
  });
  expect(p.children.map((k) => ("value" in k ? k.value : k.tagName))).toEqual([
    "Net leverage was 4.1x",
    "cite-ref",
    "",
  ]);
});

it("never cuts a long answer inside an id or a bracket", () => {
  expect(startOf("Short.", 20)).toBe("Short.");
  expect(startOf("One `doc-a#1`. Two is longer `doc-b#1`.", 34)).toBe("One `doc-a#1`. Two is longer…");
  expect(startOf("One (doc-a#1). Two is longer (doc-b#1).", 34)).toBe("One (doc-a#1). Two is longer…");
  expect(startOf("One is longer (`doc-a#1`, `doc-b#1`).", 32)).toBe("One is longer…");
});
