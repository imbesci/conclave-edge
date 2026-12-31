import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cloneElement, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { waterfallTotals } from "@/lib/files/chart-spec";
import { InlineChart } from "./InlineChart";

afterEach(cleanup);

vi.mock("recharts", async (original) => ({
  ...(await original<typeof import("recharts")>()),
  ResponsiveContainer: ({ children }: { children: ReactElement<{ width: number; height: number }> }) =>
    cloneElement(children, { width: 600, height: 300 }),
}));

function drawnBars(): { fill: string; top: number; bottom: number }[] {
  return [...document.querySelectorAll("path.recharts-rectangle")]
    .filter((p) => p.getAttribute("fill") !== "transparent")
    .map((p) => {
      const [y, h] = [Number(p.getAttribute("y")), Number(p.getAttribute("height"))];
      return { fill: p.getAttribute("fill")!, top: Math.min(y, y + h), bottom: Math.max(y, y + h) };
    });
}

it("shows the stored figures in the data table, not rounded ones", () => {
  render(
    <InlineChart
      spec={{
        type: "bar",
        title: "Rates",
        xKey: "year",
        series: [{ key: "rate", label: "Rate" }],
        data: [
          { year: "2024", rate: 0.0345 },
          { year: "2025", rate: 0.004 },
          { year: "2026", rate: -1234.5678 },
          { year: "2027", rate: 0.1 + 0.2 },
        ],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Data/ }));
  const cells = [...document.querySelectorAll("td.num")].map((c) => c.textContent);
  expect(cells).toEqual(["0.0345", "0.004", "−1,234.5678", "0.3"]);
});

it("shows a missing value as a dash in the data table, not as 0", () => {
  const data = [
    { year: "2024", rate: "" },
    { year: "2025", rate: null },
    { year: "2026" },
    { year: "2027", rate: 0 },
  ];
  render(
    <InlineChart
      spec={{ type: "bar", xKey: "year", series: [{ key: "rate", label: "Rate" }], data } as never}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Data/ }));
  expect([...document.querySelectorAll("td.num")].map((c) => c.textContent)).toEqual(["—", "—", "—", "0"]);
});

it("stacks a negative part below zero, not over the positive ones", () => {
  render(
    <InlineChart
      spec={{
        type: "stacked_bar",
        xKey: "year",
        series: [
          { key: "core", label: "Core", color: "#111111" },
          { key: "newco", label: "NewCo", color: "#222222" },
          { key: "other", label: "Other", color: "#333333" },
        ],
        data: [{ year: "2026", core: 100, newco: -30, other: 20 }],
      }}
    />,
  );
  const [core, newco, other] = ["#111111", "#222222", "#333333"].map((c) =>
    drawnBars().find((b) => b.fill === c)!,
  );
  expect(newco!.top).toBeCloseTo(core!.bottom);
  expect(newco!.bottom).toBeGreaterThan(core!.bottom);
  expect(other!.bottom).toBeCloseTo(core!.top);
});

describe("waterfall", () => {
  const show = (rows: [string, number, boolean?][], key = "val") =>
    render(
      <InlineChart
        spec={{
          type: "waterfall",
          xKey: "stage",
          series: [{ key, label: "Value" }],
          data: rows.map(([stage, val, isTotal]) => ({
            stage,
            [key]: val,
            ...(isTotal === undefined ? {} : { isTotal }),
          })),
        }}
      />,
    );
  const TOTAL = "#2563eb";

  it.each([
    ["Closing", 4.1],
    ["FY24 EBITDA", 4.1],
    ["Closing", 4.12],
    ["Total", 9],
    ["Northwind PF", 4.105],
  ])("draws a closing %s of %s from zero", (label, value) => {
    show([
      ["Opening", 3.5],
      ["Add-on debt", 0.9],
      ["EBITDA growth", value === 4.105 ? -0.295 : -0.3],
      [label, value],
    ]);
    const bars = drawnBars();
    expect(bars[3]!.fill).toBe(TOTAL);
    expect(bars[3]!.bottom).toBeCloseTo(bars[0]!.bottom);
  });

  it("carries on from subtotals", () => {
    show([
      ["Revenue", 100],
      ["Cost of sales", -60],
      ["Gross profit", 40],
      ["Overheads", -25],
      ["Operating profit", 15],
    ]);
    const bars = drawnBars();
    expect(bars.map((b) => b.fill === TOTAL)).toEqual([false, false, true, false, true]);
    expect(bars[3]!.top).toBeCloseTo(bars[2]!.top);
    expect(bars[4]!.top).toBeCloseTo(bars[3]!.bottom);
  });

  it.each([
    [
      [
        ["Price", 12],
        ["Volume", 5],
        ["Mix", -3],
        ["FX", -8],
      ],
    ],
    [
      [
        ["Price", 12],
        ["Volume", 5],
        ["Net new debt", 3],
      ],
    ],
    [
      [
        ["Price", 5],
        ["Volume", 5],
      ],
    ],
    [
      [
        ["Price", 5],
        ["Volume", 3],
        ["Mix", 8],
      ],
    ],
    [
      [
        ["Price", 5.25],
        ["Volume", 3.5],
        ["Volume growth", 8.75],
      ],
    ],
    [
      [
        ["Price", 5, false],
        ["Volume", 3, false],
        ["Mix", 8, false],
      ],
    ],
  ] as [string, number, boolean?][][][])("gives changes alone no total: %j", (rows) => {
    show(rows);
    const bars = drawnBars();
    expect(bars.some((b) => b.fill === TOTAL)).toBe(false);
    const [before, last] = bars.slice(-2);
    const start = rows.at(-2)![1] >= 0 ? before!.top : before!.bottom;
    expect(rows.at(-1)![1] >= 0 ? last!.bottom : last!.top).toBeCloseTo(start);
  });

  it.each([
    [["FY23", "Price", "FX", "FY24"], [100, 12, -3, 110], true],
    [["FY23 EBITDA", "Price", "Volume", "FX", "FY24 EBITDA"], [100, 12, 5, -8, 110], true],
    [["FY23", "Price", "FX", "FY24"], [1000, 120, -30, 1095], true],
    [["Start", "Price", "FX", "LTM"], [100, 12, -3, 110], true],
    [["2024A", "Price", "FX", "2025E"], [100, 12, -3, 110], true],
    [["Q4 23", "Price", "FX", "Q4 24"], [100, 12, -3, 110], true],
    [["Dec-23", "Q1", "Q2", "Dec-24"], [100, 12, -3, 110], true],
    [["Start", "Price", "FX", "EBIT"], [100, 12, -3, 110], true],
    [["Start", "Inflows", "Fees", "NAV"], [100, 12, -3, 110], true],
    [["Opening debt", "Drawn", "Repaid", "Debt"], [100, 12, -3, 110], true],
    [["期初", "价格", "数量", "期末"], [100, 12, -3.5, 108.5], true],
    [["Price", "Volume", "Mix", "FX"], [12, 5, -3, -8], false],
    [["Price", "Volume", "Mix"], [5, 3, 8], false],
    [["FY23", "Price", "Volume", "FX"], [100, 12, -3, 110], false],
    [["Start", "Price", "FX", "EBITDA growth"], [100, 12, -3, 110], false],
    [["FY23", "Price", "FX", "FY24"], [100, 12, -3, 130], false],
    [["Q1", "Q2", "Q3"], [10, 5, 15], false],
    [["2022", "2023", "2024E"], [125, 110, 235], false],
  ] as [string[], number[], boolean][])(
    "tells a closing level that is off by rounding: %j %j",
    (labels, values, closes) => {
      expect(waterfallTotals(labels, values)).toEqual(
        labels.map((_, i) => closes && i === labels.length - 1),
      );
    },
  );

  it("starts the changes from an opening row marked as a total", () => {
    show([
      ["Opening", 100, true],
      ["Price", 12],
      ["Exit", 112, true],
    ]);
    const bars = drawnBars();
    expect(bars[1]!.bottom).toBeCloseTo(bars[0]!.top);
  });

  it("does not take a series named total for the mark of a total", () => {
    show(
      [
        ["Price", 12],
        ["Volume", 5],
      ],
      "total",
    );
    expect(drawnBars().some((b) => b.fill === TOTAL)).toBe(false);
  });
});
