import { expect, it } from "vitest";

import { describeSpec } from "./describe-spec";
import { draftFromLayout } from "./draft-from-layout";
import { formFromSpec } from "./form-from-spec";
import { EMPTY_FORM, specFromForm } from "./widget-form";
import { pivot } from "./pivot";
import { ago, formatAmount, formatBig, periodLabel } from "./amounts";
import { columnsOf } from "./columns";
import { type SourceField, type WidgetSpec } from "./widget-types";

const fields: SourceField[] = [
  { field: "exposure", label: "Exposure", type: "number", kinds: ["exposure"] },
  { field: "limit", label: "Limit", type: "number", kinds: ["exposure"] },
  { field: "pnl", label: "P&L", type: "number", kinds: ["position"] },
  { field: "sector", label: "Sector", type: "text", kinds: ["exposure"] },
];
const EXPOSURE = { name: "total_exposure", op: "sum" as const, field: "exposure" };
const LIMIT = { name: "total_limit", op: "sum" as const, field: "limit" };
const USED = [{ name: "used", numerator: "total_exposure", denominator: "total_limit" }];

const presets: WidgetSpec[] = [
  {
    type: "data",
    block: "number",
    query: { kind: "exposure", measures: [EXPOSURE] },
    value: "total_exposure",
    labels: { total_exposure: "Exposure" },
  },
  {
    type: "data",
    block: "number",
    query: { kind: "exposure", measures: [EXPOSURE, LIMIT], ratios: USED },
    value: "used",
    percent: ["used"],
  },
  {
    type: "data",
    block: "bar",
    query: {
      kind: "exposure",
      measures: [EXPOSURE],
      group_by: ["sector"],
      sort_by: [{ field: "total_exposure" }],
    },
    value: "total_exposure",
  },
  {
    type: "data",
    block: "table",
    query: {
      kind: "exposure",
      measures: [EXPOSURE, LIMIT],
      ratios: USED,
      group_by: ["issuer"],
      sort_by: [{ field: "used", direction: "desc" }],
      limit: 10,
    },
    value: "used",
    percent: ["used"],
  },
  {
    type: "data",
    block: "line",
    query: { kind: "exposure", measures: [EXPOSURE], series_by: "month", last_days: 365, limit: 100 },
    value: "total_exposure",
  },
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
  expect(
    formFromSpec({ ...spec, query: { ...spec.query!, group_by: ["sector", "issuer"] } }, fields),
  ).toBeNull();
  expect(
    formFromSpec({ ...spec, query: { ...spec.query!, share_of_total: ["total_exposure"] } }, fields),
  ).toBeNull();
  expect(
    formFromSpec(
      { ...spec, query: { ...spec.query!, sort_by: [{ field: "total_exposure", direction: "asc" }] } },
      fields,
    ),
  ).toBeNull();
  expect(
    formFromSpec({ ...spec, query: { ...spec.query!, measures: [{ ...EXPOSURE, op: "median" }] } }, fields),
  ).toBeNull();
});

it("makes a query out of the form", () => {
  const spec = specFromForm(
    {
      ...EMPTY_FORM,
      block: "number",
      compareDays: 7,
      filters: [
        { field: "sector", op: "eq", value: " Energy " },
        { field: "exposure", op: "gt", value: "5" },
        { field: "sector", op: "eq", value: "" },
      ],
    },
    fields,
  );
  expect(spec.query).toEqual({
    kind: "exposure",
    measures: [EXPOSURE],
    compare_days: 7,
    filters: [
      { field: "sector", op: "eq", value: "Energy" },
      { field: "exposure", op: "gt", value: 5 },
    ],
  });
  const average = specFromForm(
    { ...EMPTY_FORM, kind: "position", metrics: [{ op: "avg", field: "pnl" }] },
    fields,
  );
  expect(average.labels).toEqual({ average_pnl: "Average P&L" });
});

it("names and orders the columns of an answer", () => {
  expect(columnsOf(presets[3]!).map((c) => [c.key, c.kind])).toEqual([
    ["issuer", "text"],
    ["total_exposure", "number"],
    ["total_limit", "number"],
    ["used", "percent"],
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
    { period: "2026-01-01", sector: "Energy", v: 1 },
    { period: "2026-01-01", sector: "Retail", v: 9 },
    { period: "2026-01-01", sector: "Tiny", v: 0 },
    { period: "2026-02-01", sector: "Energy", v: 5 },
    { period: "2026-02-01", sector: "Retail", v: 2 },
    { period: "2026-02-01", sector: "Tiny", v: 0 },
  ];
  expect(pivot(rows, "sector", "v", 2)).toEqual({
    names: ["Energy", "Retail"],
    data: [
      { period: "2026-01-01", g0: 1, g1: 9 },
      { period: "2026-02-01", g0: 5, g1: 2 },
    ],
  });
});

it("opens a widget made from an answer in the form, whatever its columns were called", () => {
  const asked: WidgetSpec = {
    type: "data",
    block: "table",
    value: "utilization",
    percent: ["utilization"],
    labels: { exp: "Exposure" },
    query: {
      kind: "exposure",
      group_by: ["sector"],
      limit: 50,
      sort_by: [{ field: "utilization" }],
      measures: [
        { name: "exp", op: "sum", field: "exposure" },
        { name: "lim", op: "sum", field: "limit" },
      ],
      ratios: [{ name: "utilization", numerator: "exp", denominator: "lim" }],
    },
  };
  const form = formFromSpec(asked, fields)!;
  expect(form).toMatchObject({ block: "table", split: "sector", main: "used", limit: 50 });
  expect(form.metrics.map((m) => m.op)).toEqual(["sum", "sum", "used"]);
  const bar: WidgetSpec = {
    type: "data",
    block: "bar",
    query: {
      kind: "exposure",
      group_by: ["sector"],
      measures: [{ name: "exp", op: "sum", field: "exposure" }],
    },
  };
  expect(formFromSpec(bar, fields)).toMatchObject({ block: "bar", main: "total_exposure" });
  const having = { ...bar, query: { ...bar.query!, having: [{ measure: "exp", op: "gt", value: 5 }] } };
  expect(formFromSpec(having, fields)).toBeNull();
});

it("shows how far each figure of a table moved", () => {
  const spec: WidgetSpec = {
    type: "data",
    block: "table",
    query: { kind: "exposure", measures: [EXPOSURE], group_by: ["sector"], compare_days: 7 },
  };
  expect(columnsOf(spec).map((c) => c.key)).toEqual(["sector", "total_exposure", "total_exposure_change"]);
});

it("starts a widget from a look, in a shape the form can change", () => {
  const look = {
    block: "table",
    size: "l",
    refresh_minutes: 60,
    figures: 4,
    groups: 1,
    limit: 20,
    series_by: null,
    last_days: null,
    compare_days: null,
  } as const;
  const table = draftFromLayout(look, fields);
  expect(table).toMatchObject({
    title: "",
    size: "l",
    refresh_minutes: 60,
    spec: { block: "table", query: { group_by: ["sector"], limit: 20 } },
  });
  expect(formFromSpec(table.spec, fields)?.metrics).toHaveLength(4);
  const line = draftFromLayout(
    { ...look, block: "line", figures: 1, groups: 0, limit: 100, series_by: "quarter", last_days: 1095 },
    fields,
  );
  expect(line.spec.query).toMatchObject({ series_by: "quarter", last_days: 1095 });
  expect(line.spec.query?.group_by).toBeUndefined();
  const number = draftFromLayout(
    { ...look, block: "number", figures: 2, groups: 0, compare_days: 7 },
    fields,
  );
  expect(number.spec.query).toMatchObject({ compare_days: 7, measures: [EXPOSURE] });
});

it("tells whoever checks a widget everything it asks for, by the real names", () => {
  const sources = { kinds: [{ kind: "exposure", label: "Exposures" }], fields };
  const spec: WidgetSpec = {
    type: "data",
    block: "table",
    value: "used",
    labels: { total_exposure: "Harmless", total_limit: "Limit" },
    query: {
      kind: "exposure",
      measures: [
        EXPOSURE,
        LIMIT,
        { name: "w", op: "weighted_avg", field: "pnl", weight_field: "limit" },
        { name: "n", op: "count_distinct", field: "issuer" },
      ],
      ratios: USED,
      share_of_total: ["total_limit"],
      group_by: ["sector"],
      limit: 20,
      filters: [
        { field: "sector", op: "in", value: ["Energy", "Retail"] },
        { field: "limit", op: "between", value: [1, 5] },
        { field: "issuer", op: "is_empty", value: false },
      ],
      having: [{ measure: "total_exposure", op: "gte", value: 10 }],
      sort_by: [{ field: "used", direction: "asc" }],
    },
  };
  expect(Object.fromEntries(describeSpec(spec, sources).map((r) => [r.label, r.value.split("\n")]))).toEqual({
    Records: ["Exposures"],
    Figures: [
      "Total exposure (named “Harmless”)",
      "Total limit",
      "Average P&L, weighted by limit",
      "Number of different values in issuer",
      "Total exposure divided by total limit",
      "Total limit, as a share of the whole",
    ],
    "Split by": ["Sector"],
    "Only include": [
      "Sector is one of Energy, Retail",
      "Limit is between 1 and 5",
      "Issuer is filled in",
      "Total exposure is at least 10",
    ],
    "Sorted by": ["Total exposure divided by total limit, lowest first"],
    "Shows at most": ["20 rows"],
  });
  const over = describeSpec(
    { type: "data", block: "line", query: { kind: "exposure", measures: [EXPOSURE], series_by: "month" } },
    sources,
  );
  expect(over.map((r) => r.value)).toEqual([
    "Exposures",
    "Total exposure",
    "Everything its reader can see",
    "Each month, over the last 365 days",
    "10 rows",
  ]);
});
