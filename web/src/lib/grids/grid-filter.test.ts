import { describe, expect, it } from "vitest";

import { filterDate, filterNumber, valueFilter } from "./grid-filter";

const num = (value: number) => ({ state: "answered" as const, stated: true, value, text: String(value) });
const day = (value: string) => ({ state: "answered" as const, stated: true, value, text: value });

describe("value filter", () => {
  it("reads money, percentages and multiples in the column's unit", () => {
    expect(filterNumber("£50", "£m")).toBe(50);
    expect(filterNumber("$1.5m", "$m")).toBe(1.5);
    expect(filterNumber("$1.5m", "USD")).toBe(1_500_000);
    expect(filterNumber("1,500k", "$m")).toBe(1.5);
    expect(filterNumber("USD 2bn", "USD millions")).toBe(2000);
    expect(filterNumber("4.5x", "x")).toBe(4.5);
    expect(filterNumber("5%", "%")).toBe(5);
    expect(filterNumber("5%", "bps")).toBe(500);
    expect(filterNumber("250 bps", "%")).toBe(2.5);
    expect(filterNumber("-3", "")).toBe(-3);
    expect(filterNumber("5%", "$m")).toBeNull();
    expect(filterNumber("lots", "$m")).toBeNull();
  });

  it("reads dates as they are written, in the reader's order", () => {
    expect(filterDate("1/6/2028", false)).toBe("2028-06-01");
    expect(filterDate("1/6/2028", true)).toBe("2028-01-06");
    expect(filterDate("30/6/2028", true)).toBe("2028-06-30");
    expect(filterDate("1 June 2028", true)).toBe("2028-06-01");
    expect(filterDate("June 1st, 2028", false)).toBe("2028-06-01");
    expect(filterDate("Jun 2028", false)).toBe("2028-06");
    expect(filterDate("2028", false)).toBe("2028");
    expect(filterDate("31/2/2028", false)).toBeNull();
  });

  it("compares, and says so when a comparison can't be read instead of hiding files", () => {
    const money = { answer_type: "number" as const, unit: "£m" };
    expect(valueFilter("> £50", money).test(num(51))).toBe(true);
    expect(valueFilter("> £50", money).test(num(50))).toBe(false);
    expect(valueFilter("> £50", money).test(undefined)).toBe(false);
    const bad = valueFilter("> soon", money);
    expect(bad.problem).not.toBe("");
    expect(bad.test(num(1))).toBe(true);
    const date = { answer_type: "date" as const, unit: "" };
    const after = valueFilter("> 1/6/2028", date, false);
    expect(after.test(day("2028-06-02"))).toBe(true);
    expect(after.test(day("2028-06-01"))).toBe(false);
    expect(after.test(day("2028"))).toBe(false);
    expect(after.test(day("2029"))).toBe(true);
    expect(valueFilter("<= 2028", date).test(day("2028-12-31"))).toBe(true);
    expect(
      valueFilter("yes", { answer_type: "yes_no", unit: "" }).test({
        state: "answered",
        stated: true,
        text: "Yes",
      }),
    ).toBe(true);
  });
});
