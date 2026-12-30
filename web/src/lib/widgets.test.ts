import { expect, it } from "vitest";

import { ago, columnsOf, EMPTY_FORM, formatAmount, formatBig, formFromSpec, periodLabel, pivot, specFromForm, type SourceField, type WidgetSpec } from "./widgets";

const fields: SourceField[] = [
  { field: "exposure", label: "Exposure", type: "number", kinds: ["exposure"] },
  { field: "limit", label: "Limit", type: "number", kinds: ["exposure"] },
  { field: "pnl", label: "P&L", type: "number", kinds: ["position"] },
  { field: "sector", label: "Sector", type: "text", kinds: ["exposure"] },
];
const EXPOSURE = { name: "total_exposure", op: "sum" as const, field: "exposure" };
const LIMIT = { name: "total_limit", op: "sum" as const, field: "limit" };
const USED = [{ name: "used", numerator: "total_exposure", denominator: "total_limit" }];

/** The shapes the server's ready-made widgets have. */
const presets: WidgetSpec[] = [
  { type: "data", block: "number", query: { kind: "exposure", measures: [EXPOSURE] }, value: "total_exposure", labels: { total_exposure: "Exposure" } },
  { type: "data", block: "number", query: { kind: "exposure", measures: [EXPOSURE, LIMIT], ratios: USED }, value: "used", percent: ["used"] },
  { type: "data", block: "bar", query: { kind: "exposure", measures: [EXPOSURE], group_by: ["sector"], sort_by: [{ field: "total_exposure" }] }, value: "total_exposure" },
  { type: "data", block: "table", query: { kind: "exposure", measures: [EXPOSURE, LIMIT], ratios: USED, group_by: ["issuer"], sort_by: [{ field: "used", direction: "desc" }], limit: 10 }, value: "used", percent: ["used"] },
  { type: "data", block: "line", query: { kind: "exposure", measures: [EXPOSURE], series_by: "month", last_days: 365, limit: 100 }, value: "total_exposure" },
];

it("opens every ready-made widget in the form, and makes the same widget from it", () => {
  for (const spec of presets) {
    const form = formFromSpec(spec, fields);
    expect(form, JSON.stringify(spec)).not.toBeNull();
    expect(specFromForm(form!, fields).query!.measures).toEqual(spec.query!.measures);
  }
});

it("says so when the form has no place for part of a widget, so saving can't lose it", () => {
  const spec = presets[2]!;
  expect(formFromSpec({ ...spec, query: { ...spec.query!, group_by: ["sector", "issuer"] } }, fields)).toBeNull();
  expect(formFromSpec({ ...spec, query: { ...spec.query!, share_of_total: ["total_exposure"] } }, fields)).toBeNull();
  expect(formFromSpec({ ...spec, query: { ...spec.query!, sort_by: [{ field: "total_exposure", direction: "asc" }] } }, fields)).toBeNull();
  expect(formFromSpec({ ...spec, query: { ...spec.query!, measures: [{ ...EXPOSURE, op: "median" }] } }, fields)).toBeNull();
});

it("makes a query out of the form", () => {
  const spec = specFromForm({
    ...EMPTY_FORM, block: "number", compareDays: 7,
    filters: [{ field: "sector", op: "eq", value: " Energy " }, { field: "exposure", op: "gt", value: "5" }, { field: "sector", op: "eq", value: "" }],
  }, fields);
  expect(spec.query).toEqual({
    kind: "exposure", measures: [EXPOSURE], compare_days: 7,
    filters: [{ field: "sector", op: "eq", value: "Energy" }, { field: "exposure", op: "gt", value: 5 }],
  });
  const average = specFromForm({ ...EMPTY_FORM, kind: "position", metrics: [{ op: "avg", field: "pnl" }] }, fields);
  expect(average.labels).toEqual({ average_pnl: "Average P&L" });
});

it("names and orders the columns of an answer", () => {
  expect(columnsOf(presets[3]!).map((c) => [c.key, c.kind])).toEqual([
    ["issuer", "text"], ["total_exposure", "number"], ["total_limit", "number"], ["used", "percent"],
  ]);
});

it("writes figures the way people read them", () => {
  expect(formatAmount(1234.567)).toBe("1,235");
  expect(formatAmount(-3.14159)).toBe("−3.14");
  expect(formatAmount(0.8126, "percent")).toBe("81.3%");
  expect(formatAmount(null)).toBe("—");
  expect(formatBig(12_345_678, "number")).toBe("12.35M");
  expect(formatBig(-2_500_000_000, "number")).toBe("−2.5B");
  expect(periodLabel("2026-04-01", "quarter")).toBe("Q2 2026");
  expect(periodLabel("2026-04-01", "month")).toBe("Apr ’26");
  expect(ago("2026-12-30T10:00:00Z", Date.parse("2026-12-30T12:10:00Z"))).toBe("2 h ago");
});

it("splits a line into the groups that are largest at the end", () => {
  const rows = [
    { period: "2026-01-01", sector: "Energy", v: 1 }, { period: "2026-01-01", sector: "Retail", v: 9 }, { period: "2026-01-01", sector: "Tiny", v: 0 },
    { period: "2026-02-01", sector: "Energy", v: 5 }, { period: "2026-02-01", sector: "Retail", v: 2 }, { period: "2026-02-01", sector: "Tiny", v: 0 },
  ];
  expect(pivot(rows, "sector", "v", 2)).toEqual({
    names: ["Energy", "Retail"],
    data: [{ period: "2026-01-01", g0: 1, g1: 9 }, { period: "2026-02-01", g0: 5, g1: 2 }],
  });
});

it("opens a widget made from an answer in the form, whatever its columns were called", () => {
  const asked: WidgetSpec = {
    type: "data", block: "table", value: "utilization", percent: ["utilization"], labels: { exp: "Exposure" },
    query: {
      kind: "exposure", group_by: ["sector"], limit: 50, sort_by: [{ field: "utilization" }],
      measures: [{ name: "exp", op: "sum", field: "exposure" }, { name: "lim", op: "sum", field: "limit" }],
      ratios: [{ name: "utilization", numerator: "exp", denominator: "lim" }],
    },
  };
  const form = formFromSpec(asked, fields)!;
  expect(form).toMatchObject({ block: "table", split: "sector", main: "used", limit: 50 });
  expect(form.metrics.map((m) => m.op)).toEqual(["sum", "sum", "used"]);
  const bar: WidgetSpec = { type: "data", block: "bar", query: { kind: "exposure", group_by: ["sector"], measures: [{ name: "exp", op: "sum", field: "exposure" }] } };
  expect(formFromSpec(bar, fields)).toMatchObject({ block: "bar", main: "total_exposure" });
  const having = { ...bar, query: { ...bar.query!, having: [{ measure: "exp", op: "gt", value: 5 }] } };
  expect(formFromSpec(having, fields)).toBeNull();
});

it("shows how far each figure of a table moved", () => {
  const spec: WidgetSpec = { type: "data", block: "table", query: { kind: "exposure", measures: [EXPOSURE], group_by: ["sector"], compare_days: 7 } };
  expect(columnsOf(spec).map((c) => c.key)).toEqual(["sector", "total_exposure", "total_exposure_change"]);
});
