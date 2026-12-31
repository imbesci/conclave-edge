import { inCalendar } from "@/lib/calculators/engine/dates";
import { stop } from "@/lib/calculators/engine/failure";
import { finite, divide } from "@/lib/calculators/engine/numbers";

const NO_RATE = "no rate makes these cash flows balance";
const MANY_RATES = "more than one rate makes these cash flows balance, so none of them is the return";
const NO_RETURN = "a return needs money going out and money coming back";
function signChanges(flows: number[]): number {
  const signs = flows.filter((v) => v !== 0).map((v) => v > 0);
  return signs.filter((s, i) => i > 0 && s !== signs[i - 1]).length;
}
function solve(f: (x: number) => number, grid: number[], unique: boolean): number {
  const points = unique ? [grid[0]!, grid[grid.length - 1]!] : grid;
  const brackets: [number, number, number][] = [];
  let lastX = points[0]!;
  let lastY = f(lastX);
  if (lastY === 0) brackets.push([lastX, lastX, 0]);
  for (const x of points.slice(1)) {
    const y = f(x);
    if (y === 0) brackets.push([x, x, 0]);
    else if (lastY !== 0 && lastY < 0 !== y < 0) brackets.push([lastX, x, lastY]);
    lastX = x;
    lastY = y;
  }
  if (!brackets.length) throw stop(NO_RATE);
  if (brackets.length > 1) throw stop(MANY_RATES);
  let [lo, hi, atLo] = brackets[0]!;
  if (atLo === 0) return lo;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (mid <= lo || mid >= hi) break;
    const y = f(mid);
    if (y === 0) return mid;
    if (y < 0 === atLo < 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
const MIN_LOG_RATE = -Math.log(100);
const MAX_LOG_RATE = Math.log(10000);
const FACTORS = Array.from({ length: 401 }, (_, k) => 10 ** (-4 + (6 * k) / 400));
const LOG_RATES = Array.from(
  { length: 401 },
  (_, k) => MIN_LOG_RATE + ((MAX_LOG_RATE - MIN_LOG_RATE) * k) / 400,
);
function scaleFlows(flows: number[]): number[] {
  let peak = 0;
  for (const v of flows) if (Math.abs(v) > peak) peak = Math.abs(v);
  const scale = peak > 0 ? 2 ** Math.floor(Math.log2(peak)) : 1;
  return scale > 0 && Number.isFinite(scale) ? flows.map((v) => v / scale) : flows;
}

export function irr(all: number[]): number {
  const start = all.findIndex((v) => v !== 0);
  let end = all.length;
  while (end > start && all[end - 1] === 0) end--;
  const flows = start < 0 ? [] : all.slice(start, end);
  const changes = signChanges(flows);
  if (!changes) throw stop(NO_RETURN);
  const scaled = scaleFlows(flows);
  const worth = (x: number) => {
    let total = 0;
    if (x <= 1) {
      for (let k = scaled.length - 1; k >= 0; k--) total = total * x + scaled[k]!;
    } else {
      const inv = 1 / x;
      for (let k = 0; k < scaled.length; k++) total = total * inv + scaled[k]!;
    }
    return total;
  };
  return 1 / solve(worth, FACTORS, changes === 1) - 1;
}

export function xirr(flows: number[], days: number[]): number {
  days.forEach(inCalendar);
  const whole = days.map((d) => Math.floor(d));
  if (whole.some((d) => d < whole[0]!)) throw stop("the first date must be the earliest");
  const net = new Map<number, number>();
  const mag = new Map<number, number>();
  for (let k = 0; k < whole.length; k++) {
    const d = whole[k]!;
    const v = flows[k]!;
    net.set(d, finite((net.get(d) ?? 0) + v));
    mag.set(d, finite((mag.get(d) ?? 0) + Math.abs(v)));
  }
  const pairs = [...net.entries()]
    .filter(([d, v]) => Math.abs(v) > 1e-12 * mag.get(d)!)
    .sort((a, b) => a[0] - b[0]);
  if (pairs.length < 2) throw stop("a return needs cash flows on more than one date");
  const orderedFlows = scaleFlows(pairs.map((p) => p[1]));
  const changes = signChanges(orderedFlows);
  if (!changes) throw stop(NO_RETURN);
  const firstDay = pairs[0]![0];
  const years = pairs.map((p) => (p[0] - firstDay) / 365);
  const longest = years[years.length - 1]!;
  const worth = (u: number) => {
    const origin = u < 0 ? longest : 0;
    return orderedFlows.reduce((total, v, k) => total + v * Math.exp(-u * (years[k]! - origin)), 0);
  };
  return Math.exp(solve(worth, LOG_RATES, changes === 1)) - 1;
}
function growth(rate: number, n: number): number {
  if (rate <= -1) throw stop("the rate must be above -100%");
  return finite(Math.expm1(n * Math.log1p(rate)));
}
export function pmt(rate: number, n: number, pv: number, fv = 0): number {
  if (n <= 0) throw stop("the number of payments must be above zero");
  const g = growth(rate, n);
  return g === 0 ? -(pv + fv) / n : (-rate * (pv * (g + 1) + fv)) / g;
}
export function pv(rate: number, n: number, each: number, fv = 0): number {
  const g = growth(rate, n);
  return g === 0 ? -(fv + each * n) : divide(-((each * g) / rate + fv), g + 1);
}
export function fv(rate: number, n: number, each: number, start = 0): number {
  const g = growth(rate, n);
  return g === 0 ? -(start + each * n) : -(start * (g + 1) + (each * g) / rate);
}
