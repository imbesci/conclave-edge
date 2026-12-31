import { stop } from "./failure";
import { Format, type InputType } from "@/lib/calculators/engine/engine-types";

export const SCALE: Partial<Record<Format | InputType, number>> = { percent: 100, bps: 10000 };
export function sameNumber(a: number, b: number): boolean {
  return a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b));
}

export function roundHalfAway(x: number, digits = 0): number {
  const scale = 10 ** Math.abs(digits);
  const scaled = digits >= 0 ? Math.abs(x) * scale : Math.abs(x) / scale;
  if (scaled >= 1e15) return x;
  const whole = Math.floor(Number(scaled.toExponential(14)) + 0.5);
  const out = digits >= 0 ? whole / scale : whole * scale;
  return x < 0 ? -out : out;
}

export function finite(x: number): number {
  if (!Number.isFinite(x)) throw stop("the result is too large");
  return x;
}

export function divide(a: number, b: number): number {
  if (b === 0) throw stop("it divides by zero");
  return finite(a / b);
}

export function power(a: number, b: number): number {
  if (a === 0 && b <= 0) throw stop("zero to the power of zero or less has no value");
  if (a < 0 && b !== Math.floor(b)) throw stop("a negative number has no fractional power");
  return finite(a ** b);
}

export function wholeNumber(x: number, what: string): number {
  const n = Math.floor(x + 0.5);
  if (!sameNumber(x, n)) throw stop(`${what} must be a whole number`);
  return n;
}
