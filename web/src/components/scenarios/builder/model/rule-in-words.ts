import type { Rule, Format } from "@/lib/calculators/engine/engine-types";
import { RULE_WORDS } from "./model-types";

export function ruleInWords(rule: Rule | undefined, format: Format): string {
  if (!rule) return "";
  if (typeof rule.value === "boolean") return rule.value ? "Yes" : "No";
  const unit = format === "percent" ? "%" : format === "bps" ? " bps" : format === "multiple" ? "x" : "";
  return `${RULE_WORDS.find((w) => w.op === rule.op)?.label ?? rule.op} ${rule.value}${unit}`;
}
