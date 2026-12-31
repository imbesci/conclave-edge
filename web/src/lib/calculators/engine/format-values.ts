import { toDate, MIN_DAY, MAX_DAY, dayNumber } from "@/lib/calculators/engine/dates";
import { compare } from "./compare";
import type {
  Value,
  ScenarioInput,
  ScenarioOutput,
  Format,
  InputType,
  InputValue,
} from "@/lib/calculators/engine/engine-types";
import { Failure } from "@/lib/calculators/engine/failure";
import { roundHalfAway, SCALE } from "@/lib/calculators/engine/numbers";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const CANT = "Can't be calculated";

export function placesOf(x: number): number {
  const text = Number(x.toExponential(9)).toFixed(10).replace(/0+$/, "");
  return Math.min(6, text.split(".")[1]?.length ?? 0);
}
export const CURRENCY_UNIT = /^([A-Z]{0,3}[$€£¥₹])\s*(.*)$/;

export function withUnit(value: number, places: number, format: Format | InputType, unit = ""): string {
  const x = roundHalfAway(value, places);
  const sign = x < 0 ? "-" : "";
  const big = Math.abs(x);
  const [whole, rest] = big >= 1e15 ? [big.toExponential(3)] : big.toFixed(places).split(".");
  const body = (big >= 1e15 ? whole! : whole!.replace(/\B(?=(\d{3})+$)/g, ",")) + (rest ? `.${rest}` : "");
  if (format === "percent") return `${sign}${body}%`;
  if (format === "bps") return `${sign}${body} bps`;
  if (format === "multiple") return `${sign}${body}x`;
  const symbol = CURRENCY_UNIT.exec(unit);
  if (symbol) return `${sign}${symbol[1]}${body}${symbol[2]}`;
  return unit ? `${sign}${body} ${unit}` : `${sign}${body}`;
}

export function formatDay(day: number): string {
  const d = toDate(day);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatValue(v: Value | null, format: Format, unit = "", decimals?: number): string {
  if (v === null || v instanceof Failure) return CANT;
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string") return v;
  if (format === "date") return v >= MIN_DAY && v < MAX_DAY + 1 ? formatDay(v) : CANT;
  const x = v * (SCALE[format] ?? 1);
  const usual = { percent: 1, bps: 0, multiple: 2, currency: 1 }[format as string];
  return withUnit(x, decimals ?? usual ?? Math.min(2, placesOf(roundHalfAway(x, 2))), format, unit);
}

export function formatInput(i: Pick<ScenarioInput, "type" | "unit">, v: InputValue): string {
  if (Array.isArray(v)) return v.map((x) => formatInput(i, x)).join(", ");
  if (i.type === "choice") return String(v);
  if (i.type === "switch") return v ? "On" : "Off";
  if (i.type === "date") return formatDay(dayNumber(String(v)));
  return withUnit(Number(v), placesOf(Number(v)), i.type, i.unit);
}

export function toneOf(out: ScenarioOutput, v: Value | null): "" | "good" | "bad" {
  if (v === null || v instanceof Failure) return "";
  for (const tone of ["bad", "good"] as const) {
    const rule = out[tone];
    if (!rule) continue;
    const hit =
      typeof v === "number" && typeof rule.value === "number"
        ? compare(rule.op, v * (SCALE[out.format] ?? 1), rule.value)
        : v === rule.value;
    if (hit) return tone;
  }
  return "";
}
