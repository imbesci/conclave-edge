import { describe, expect, it } from "vitest";

import type { CalculatorTestCase } from "@/lib/calculators/library-types";

import { coerceDocument } from "./model/model";
import { starterDocument } from "./model/starter-document";
import { layoutMap } from "./model/layout-map";
import { removeItem } from "./model/remove-item";
import { patchItem } from "./model/patch-item";
import { renameItem } from "./model/rename-item";
import { followingNames } from "./model/named-items";
import { placeIssues } from "./model/place-issues";
import { setPeriodCount, setPerPeriod } from "./model/periods";
import { setResult, usedBy } from "./model/results";
import { adoptYesNo } from "./model/adopt-yes-no";
import { lostWith } from "./model/lost-with";
import { addStep } from "./model/add-item";
import { cleanName, nameFromLabel } from "./model/rename-from-label";
import { toIdentifier, uniqueName } from "./model/item-names";
import { inputOfType } from "./model/item-types";

const tests = (): CalculatorTestCase[] => [
  {
    name: "Base",
    inputs: { gross_return: 14 },
    expect: { net_lp_return: { value: 11.6 }, carry_drag: { value: 0.9 } },
  },
];
const draft = () => ({ doc: starterDocument(), tests: tests() });

describe("names", () => {
  it("makes a formula name from a label", () => {
    expect(toIdentifier("Net LP return (%)")).toBe("net_lp_return");
    expect(toIdentifier("2nd lien")).toBe("v_2nd_lien");
    expect(toIdentifier("Sum")).toBe("sum_value");
    expect(toIdentifier("  ", "x")).toBe("x");
    expect(uniqueName("fee", ["fee", "fee_2"])).toBe("fee_3");
  });

  it("starts with every name following its label", () => {
    expect(followingNames(starterDocument()).size).toBe(7);
  });

  it("renames everywhere: formulas, results, tests, charts and the two-way table", () => {
    const start = draft();
    start.doc.charts = [{ title: "c", type: "line", over: "gross_return", show: ["carry_drag"] }];
    start.doc.sensitivity = {
      output: "carry_drag",
      rows: { input: "gross_return", values: [] },
      columns: { input: "carry_rate", values: [] },
    };
    const a = renameItem(start, "carry_drag", "carry_cost");
    expect(a.doc.formulas.map((f) => f.formula)[2]).toBe("return_after_fee - carry_cost");
    expect(a.doc.outputs.map((o) => o.name)).toEqual(["net_lp_return", "carry_cost"]);
    expect(Object.keys(a.tests[0]!.expect)).toEqual(["net_lp_return", "carry_cost"]);
    expect(a.doc.charts![0]!.show).toEqual(["carry_cost"]);
    const b = renameItem(a, "gross_return", "gross");
    expect(b.doc.formulas[0]!.formula).toBe("gross - management_fee");
    expect(b.tests[0]!.inputs).toEqual({ gross: 14 });
    expect(b.doc.charts![0]!.over).toBe("gross");
    expect(b.doc.sensitivity).toEqual({
      output: "carry_cost",
      rows: { input: "gross", values: [] },
      columns: { input: "carry_rate", values: [] },
    });
  });

  it("makes the formula name from a finished label", () => {
    const ref = { kind: "input", index: 1 } as const;
    const labelled = (label: string) => nameFromLabel(patchItem(draft(), ref, { label }), ref);
    const followed = labelled("Mgmt fee");
    expect(followed.doc.inputs[1]).toMatchObject({ label: "Mgmt fee", name: "mgmt_fee" });
    expect(followed.doc.formulas[0]!.formula).toBe("gross_return - mgmt_fee");
    expect(labelled("Carry rate").doc.inputs[1]!.name).toBe("carry_rate_2");
    expect(labelled("").doc.inputs[1]!.name).toBe("management_fee");
  });

  it("cleans a typed name and keeps it unlike the others", () => {
    const { doc } = draft();
    expect(cleanName(doc, { kind: "input", index: 0 }, "Carry Rate")).toBe("carry_rate_2");
    expect(cleanName(doc, { kind: "input", index: 0 }, "gross_return")).toBe("gross_return");
    expect(cleanName(doc, { kind: "input", index: 0 }, "!!")).toBe("");
  });
});

describe("steps and results", () => {
  it("keeps a result's look in step with its step, and drops its targets when the format changes", () => {
    const ref = { kind: "step", index: 2 } as const;
    const relabelled = patchItem(draft(), ref, { label: "Net return", decimals: 1 });
    expect(relabelled.doc.outputs[0]).toMatchObject({
      label: "Net return",
      decimals: 1,
      good: { op: ">=", value: 10 },
    });
    const own = draft();
    own.doc.outputs[0]!.decimals = 4;
    expect(patchItem(own, ref, { decimals: 0 }).doc.outputs[0]!.decimals).toBe(0);
    expect(patchItem(own, ref, { decimals: undefined }).doc.outputs[0]!.decimals).toBeUndefined();
    const reformatted = patchItem(draft(), ref, { format: "number" }).doc.outputs[0]!;
    expect(reformatted.format).toBe("number");
    expect(reformatted.good).toBeUndefined();
  });

  it("marks a step yes/no when the server says its formula is a test, and drops number targets", () => {
    const start = draft();
    const checked = {
      ...start.doc,
      formulas: start.doc.formulas.map((f, k) => (k === 2 ? { ...f, format: "yes_no" as const } : f)),
    };
    const after = adoptYesNo(start, checked);
    expect(after.doc.formulas[2]!.format).toBe("yes_no");
    expect(after.doc.outputs[0]).toMatchObject({ format: "yes_no" });
    expect(after.doc.outputs[0]!.good).toBeUndefined();
    expect(adoptYesNo(after, checked)).toBe(after);
  });

  it("leaves a result's own wording alone", () => {
    const start = draft();
    start.doc.outputs[0]!.label = "Net to LPs";
    expect(patchItem(start, { kind: "step", index: 2 }, { label: "Net return" }).doc.outputs[0]!.label).toBe(
      "Net to LPs",
    );
  });

  it("shows a step as a result and stops showing it", () => {
    const { doc } = draft();
    const on = setResult(doc, doc.formulas[0]!, true);
    expect(on.outputs[2]).toEqual({
      name: "return_after_fee",
      label: "Return after fee",
      format: "percent",
      decimals: 2,
    });
    expect(setResult(on, doc.formulas[0]!, false).outputs).toHaveLength(2);
    const first = setResult({ ...doc, outputs: [] }, doc.formulas[0]!, true);
    expect(first.outputs[0]!.headline).toBe(true);
  });

  it("removes a step with its result and its test checks, and says who still reads it", () => {
    const start = draft();
    expect(usedBy(start.doc, "carry_drag").map((f) => f.name)).toEqual(["net_lp_return"]);
    const after = removeItem(start, { kind: "step", index: 1 });
    expect(after.doc.formulas.map((f) => f.name)).toEqual(["return_after_fee", "net_lp_return"]);
    expect(after.doc.outputs.map((o) => o.name)).toEqual(["net_lp_return"]);
    expect(Object.keys(after.tests[0]!.expect)).toEqual(["net_lp_return"]);
    expect(removeItem(start, { kind: "input", index: 0 }).tests[0]!.inputs).toEqual({});
  });

  it("says what else goes with an item before it is removed", () => {
    const start = draft();
    start.tests.push({ name: "Drag only", inputs: {}, expect: { carry_drag: { value: 0.9 } } });
    start.doc.charts = [{ title: "c", type: "line", over: "gross_return", show: ["carry_drag"] }];
    start.doc.sensitivity = {
      output: "carry_drag",
      rows: { input: "gross_return", values: [] },
      columns: { input: "carry_rate", values: [] },
    };
    expect(lostWith(start, { kind: "step", index: 1 })).toEqual([
      "1 test that checks only this",
      "1 test check",
      "1 chart",
      "the two-way table",
    ]);
    expect(lostWith(start, { kind: "input", index: 0 })).toEqual([
      "1 value set in a test",
      "1 chart",
      "the two-way table",
    ]);
    expect(lostWith(start, { kind: "step", index: 0 })).toEqual([]);
  });

  it("adds a step with a name nothing else has", () => {
    const { doc, ref } = addStep(renameItem(draft(), "carry_drag", "step_4").doc);
    expect(ref).toEqual({ kind: "step", index: 3 });
    expect(doc.formulas[3]!.name).toBe("step_4_2");
  });
});

describe("inputs and periods", () => {
  it("resets what no longer applies when an input changes type", () => {
    const input = starterDocument().inputs[0]!;
    expect(inputOfType(input, "switch", 0)).toMatchObject({ type: "switch", default: false });
    expect(inputOfType(input, "switch", 0).max).toBeUndefined();
    expect(inputOfType(input, "choice", 0).options).toEqual(["Option A", "Option B"]);
    expect(inputOfType({ ...input, per_period: true, default: [1, 2] }, "currency", 2).default).toEqual([
      0, 0,
    ]);
  });

  it("stretches and flattens per-period values with the number of periods", () => {
    const doc = setPeriodCount(starterDocument(), 3);
    expect(doc.periods).toEqual({ count: 3, labels: ["Year 1", "Year 2", "Year 3"] });
    const each = { ...doc, inputs: [setPerPeriod(doc.inputs[0]!, true, 3), ...doc.inputs.slice(1)] };
    expect(each.inputs[0]!.default).toEqual([14, 14, 14]);
    expect(setPeriodCount(each, 5).inputs[0]!.default).toEqual([14, 14, 14, 14, 14]);
    const flat = setPeriodCount(each, 0);
    expect(flat.periods).toBeUndefined();
    expect(flat.inputs[0]).toMatchObject({ default: 14 });
    expect(flat.inputs[0]!.per_period).toBeUndefined();
  });
});

describe("the map", () => {
  it("puts each step one column after the last thing it reads", () => {
    const { nodes, edges } = layoutMap(starterDocument());
    const column = Object.fromEntries(nodes.map((n) => [n.name, n.column]));
    expect(column).toMatchObject({ gross_return: 0, return_after_fee: 1, carry_drag: 2, net_lp_return: 3 });
    expect(nodes.find((n) => n.name === "net_lp_return")).toMatchObject({ isResult: true, headline: true });
    expect(edges).toContainEqual({ from: "return_after_fee", to: "carry_drag" });
    expect(edges).toHaveLength(7);
    expect(nodes.find((n) => n.name === "return_after_fee")!.row).toBe(0.5);
    const rows = nodes.filter((n) => n.column === 0).map((n) => n.row);
    expect(rows).toEqual([0, 1, 2, 3]);
  });

  it("keeps steps of one column apart", () => {
    const doc = starterDocument();
    doc.formulas = [1, 2, 3].map((k) => ({
      name: `s${k}`,
      label: `S${k}`,
      formula: "gross_return",
      format: "number",
    }));
    expect(
      layoutMap(doc)
        .nodes.filter((n) => n.column === 1)
        .map((n) => n.row),
    ).toEqual([0, 1, 2]);
  });

  it("survives a circle and a name nothing defines", () => {
    const doc = starterDocument();
    doc.formulas[0]!.formula = "net_lp_return + nothing_here";
    const { nodes, edges } = layoutMap(doc);
    expect(nodes).toHaveLength(7);
    expect(edges.some((e) => e.from === "nothing_here")).toBe(false);
  });
});

describe("problems", () => {
  it("puts each of the server's problems beside its row", () => {
    const doc = starterDocument();
    const { byItem, general } = placeIssues(
      [
        "formulas.carry_drag: there is no `carry_rat`; did you mean `carry_rate`?",
        "inputs[1]: needs a `name` in lower case letters",
        "inputs.gross_return.max: must be a number",
        "outputs.net_lp_return.good: is too large",
        "outputs[1]: `x` is not one of the formulas",
        "a calculator needs at least one output: the name of a formula",
      ],
      doc,
    );
    expect(byItem.get("step:1")).toEqual([
      "there is no carry_rat; did you mean carry_rate?",
      "x is not one of the formulas",
    ]);
    expect(byItem.get("input:1")).toEqual(["needs a name in lower case letters"]);
    expect(byItem.get("input:0")).toEqual(["max: must be a number"]);
    expect(byItem.get("step:2")).toEqual(["good: is too large"]);
    expect(general).toEqual(["a calculator needs at least one output: the name of a formula"]);
  });
});

describe("an imported document", () => {
  it("is refused only when it is not an object", () => {
    expect(coerceDocument([])).toBeNull();
    expect(coerceDocument("x")).toBeNull();
    expect(coerceDocument({ title: 3, tables: "x" })).toEqual({
      format: 1,
      title: "Untitled calculator",
      description: "",
      inputs: [],
      formulas: [],
      outputs: [],
    });
  });

  it("gets everything the screens read, however little it says", () => {
    const doc = coerceDocument({
      title: "Bare",
      periods: { count: 3 },
      inputs: [{ name: "debt" }, { name: "rating", type: "choice", options: ["A", "B"] }, 7],
      tables: [{ name: "spreads", keys: ["A", "B"], values: [1] }],
      formulas: [{ name: "interest_cost", formula: "debt * 5%" }, { name: "empty" }],
      outputs: ["interest_cost", { name: "empty", label: "Nothing" }],
      charts: [{ show: "x" }],
      sensitivity: { output: "interest_cost", rows: {} },
    })!;
    expect(doc.periods).toEqual({ count: 3, labels: ["Period 1", "Period 2", "Period 3"] });
    expect(doc.inputs).toEqual([
      { name: "debt", label: "Debt", type: "number", default: 0 },
      { name: "rating", label: "Rating", type: "choice", options: ["A", "B"], default: "A" },
    ]);
    expect(doc.tables![0]).toMatchObject({
      label: "Spreads",
      type: "number",
      keys: ["A", "B"],
      values: [1, 0],
    });
    expect(doc.formulas[1]).toEqual({ name: "empty", label: "Empty", formula: "", format: "number" });
    expect(doc.outputs).toEqual([
      { name: "interest_cost", label: "Interest cost", format: "number" },
      { name: "empty", label: "Nothing", format: "number" },
    ]);
    expect(doc.charts).toEqual([{ title: "", type: "line", over: "periods", show: [] }]);
    expect(doc.sensitivity).toBeUndefined();
    expect(layoutMap(doc).nodes).toHaveLength(5);
  });

  it("is left as it is when it is already whole", () => {
    expect(coerceDocument(starterDocument())).toEqual(starterDocument());
  });
});
