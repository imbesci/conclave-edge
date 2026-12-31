import { dayNumber, isoDay, MIN_DAY, MAX_DAY } from "@/lib/calculators/engine/dates";
import type { ScenarioInput } from "@/lib/calculators/engine/engine-types";
import { CURRENCY_UNIT, formatInput } from "@/lib/calculators/engine/format-values";
import type { InputType } from "@/lib/calculators/engine/engine-types";

const PLAIN_NUMBER = /^(\d+|\d{1,3}(,\d{3})+|\d{1,3}(\s\d{3})+|\d{1,2}(,\d{2})*,\d{3})?(\.\d*)?$/;
const SUFFIX_FOR: Partial<Record<InputType, string>> = { percent: "%", bps: "bps", multiple: "x" };
function readNumber(i: ScenarioInput, text: string): number | string {
  let t = text.replace(/−/g, "-");
  let sign = 1;
  const minus = () => {
    if (t.startsWith("-")) {
      sign = -sign;
      t = t.slice(1).trim();
    }
  };
  const bracketed = /^\((.*)\)$/.exec(t);
  if (bracketed) {
    sign = -1;
    t = bracketed[1]!.trim();
  } else minus();
  const money = CURRENCY_UNIT.exec(i.unit ?? "");
  const drop = (part: string) => {
    if (!part) return;
    const low = t.toLowerCase();
    if (low.startsWith(part.toLowerCase())) t = t.slice(part.length).trim();
    else if (low.endsWith(part.toLowerCase())) t = t.slice(0, -part.length).trim();
  };
  drop((money ? money[2]! : (i.unit ?? "")).trim());
  if (money) {
    drop(money[1]!);
    drop(money[1]!.slice(-1));
  } else if (i.type === "currency") t = t.replace(/^[$€£¥₹]\s*|\s*[$€£¥₹]$/, "");
  if (!bracketed && sign === 1) minus();
  let scale = 1;
  const suffix = /\s*(%|bps?|x)$/i.exec(t);
  if (suffix) {
    const kind = suffix[1]!.toLowerCase().replace(/^bp$/, "bps");
    if (kind === "bps" && i.type === "percent") scale = 0.01;
    else if (kind === "%" && i.type === "bps") scale = 100;
    else if (kind !== SUFFIX_FOR[i.type]) return `This value is not in ${kind}. Enter a number.`;
    t = t.slice(0, suffix.index);
  }
  if (!/\d/.test(t)) return "Enter a number.";
  if (!PLAIN_NUMBER.test(t)) {
    return /^[\d.,\s]+$/.test(t)
      ? "Write thousands with commas and decimals with a point, such as 1,234.5."
      : "Enter a number.";
  }
  const n = sign * Number(t.replace(/[,\s]/g, ""));
  return scale === 1 ? n : Number((n * scale).toPrecision(12));
}

export function readValue(
  i: ScenarioInput,
  raw: string | boolean,
): { value: number | string | boolean } | { problem: string } {
  if (typeof raw === "boolean") return { value: raw };
  const text = raw.trim();
  if (i.type === "choice")
    return i.options?.includes(text) ? { value: text } : { problem: "Pick one of the choices." };
  let value: number | string;
  if (i.type === "date") {
    const day = dayNumber(text);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(day) || isoDay(day) !== text)
      return { problem: "Enter a date." };
    if (day < MIN_DAY || day > MAX_DAY) return { problem: "Enter a date between 1900 and 2199." };
    value = text;
  } else {
    const typed = readNumber(i, text);
    if (typeof typed === "string") return { problem: typed };
    value = typed;
    if (Math.abs(value) >= 1e15) return { problem: "That number is too large." };
  }
  if ((i.min !== undefined && value < i.min) || (i.max !== undefined && value > i.max)) {
    const from = i.min !== undefined ? formatInput(i, i.min) : "";
    const to = i.max !== undefined ? formatInput(i, i.max) : "";
    return {
      problem:
        from && to
          ? `Enter a value from ${from} to ${to}.`
          : from
            ? `The lowest is ${from}.`
            : `The highest is ${to}.`,
    };
  }
  return { value };
}

export function snap(i: ScenarioInput, v: number): number {
  const low = Number(i.min);
  const high = Number(i.max);
  const step = i.step ?? (high - low) / 200;
  return Number(Math.min(high, Math.max(low, low + Math.round((v - low) / step) * step)).toPrecision(12));
}
