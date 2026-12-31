import type { ScenarioDocument } from "@/lib/calculators/scenario-types";

export function starterDocument(): ScenarioDocument {
  return {
    format: 1,
    title: "Fund net return",
    description: "",
    inputs: [
      {
        name: "gross_return",
        label: "Gross return",
        type: "percent",
        default: 14,
        min: -20,
        max: 40,
        step: 0.5,
        group: "Assumptions",
      },
      {
        name: "management_fee",
        label: "Management fee",
        type: "percent",
        default: 1.5,
        min: 0,
        max: 5,
        step: 0.25,
        group: "Fees",
      },
      {
        name: "carry_rate",
        label: "Carry rate",
        type: "percent",
        default: 20,
        min: 0,
        max: 30,
        step: 1,
        group: "Fees",
      },
      {
        name: "preferred_hurdle",
        label: "Preferred hurdle",
        type: "percent",
        default: 8,
        min: 0,
        max: 15,
        step: 0.5,
        group: "Fees",
      },
    ],
    formulas: [
      {
        name: "return_after_fee",
        label: "Return after fee",
        formula: "gross_return - management_fee",
        format: "percent",
        decimals: 2,
      },
      {
        name: "carry_drag",
        label: "Carry drag",
        formula: "max(return_after_fee - preferred_hurdle, 0) * carry_rate",
        format: "percent",
        decimals: 2,
      },
      {
        name: "net_lp_return",
        label: "Net LP return",
        formula: "return_after_fee - carry_drag",
        format: "percent",
        decimals: 2,
      },
    ],
    outputs: [
      {
        name: "net_lp_return",
        label: "Net LP return",
        format: "percent",
        decimals: 2,
        good: { op: ">=", value: 10 },
        bad: { op: "<", value: 6 },
        headline: true,
      },
      { name: "carry_drag", label: "Carry drag", format: "percent", decimals: 2 },
    ],
  };
}
