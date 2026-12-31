import { expect, it } from "vitest";

import { readValue } from "./read-values";
import { type InputType, type ScenarioInput } from "./engine-types";

const read = (type: InputType, raw: string, unit?: string) => {
  const r = readValue({ name: "x", label: "X", type, default: 0, unit } as ScenarioInput, raw);
  return "value" in r ? r.value : "problem";
};

it("reads a typed number in the input's own unit, and converts between percent and bps", () => {
  expect(read("percent", "5%")).toBe(5);
  expect(read("percent", "50bps")).toBe(0.5);
  expect(read("percent", "50 bps")).toBe(0.5);
  expect(read("bps", "7%")).toBe(700);
  expect(read("bps", "325 bps")).toBe(325);
  expect(read("multiple", "4.5x")).toBe(4.5);
  expect(read("currency", "$1,250.5")).toBe(1250.5);
  expect(read("currency", "$12.5m", "$m")).toBe(12.5);
  expect(read("currency", "-$5", "$m")).toBe(-5);
  expect(read("currency", "$-5", "$m")).toBe(-5);
  expect(read("currency", "($5)")).toBe(-5);
  expect(read("number", "12 months", "months")).toBe(12);
  expect(read("number", "−3")).toBe(-3);
  expect(read("number", ".5")).toBe(0.5);
});

it("refuses a unit of another kind instead of dropping it", () => {
  expect(read("multiple", "5%")).toBe("problem");
  expect(read("number", "50bps")).toBe("problem");
  expect(read("percent", "4x")).toBe("problem");
  expect(read("percent", "$4")).toBe("problem");
  expect(read("currency", "€5", "$m")).toBe("problem");
});

it("takes a comma between thousands only", () => {
  expect(read("number", "1,234,567.5")).toBe(1234567.5);
  expect(read("number", "1 234 567")).toBe(1234567);
  expect(read("number", "12,34,567")).toBe(1234567);
  for (const raw of ["1,5", "1234,5", "1,23", "1.234,5", "", "-", ".", "1e5", "--5"])
    expect(read("number", raw), raw).toBe("problem");
});
