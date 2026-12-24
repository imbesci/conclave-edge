// Runs a calculator in the page, so results move with the slider. The server checks a document before it stores it and says
// in which order to work out the formulas; this file only reads and walks them. It is the same language as
// `scenario_lang.py` and `scenario_model.py` in conclave-core, and `tests/test_scenarios.py` holds both to the same answers.
// Nothing here runs text as code. No imports and no TypeScript-only syntax, so Node can run the file as it is.

export type InputType = "number" | "percent" | "bps" | "multiple" | "currency" | "date" | "choice" | "switch";
export type Format = "number" | "percent" | "bps" | "multiple" | "currency" | "date" | "yes_no";
export type InputValue = number | string | boolean | (number | string)[];
export type Values = Record<string, InputValue>;

export type ScenarioInput = {
  name: string;
  label: string;
  type: InputType;
  default: InputValue;
  min?: number | string;
  max?: number | string;
  step?: number;
  unit?: string;
  options?: string[];
  per_period?: boolean;
};
export type ScenarioTable = { name: string; label: string; type: InputType; keys: (string | number)[]; values: number[]; unit?: string };
export type ScenarioFormula = {
  name: string;
  label: string;
  formula: string;
  format: Format;
  unit?: string;
  decimals?: number;
  per_period?: boolean;
};
export type Rule = { op: "=" | "!=" | "<" | "<=" | ">" | ">="; value: number | boolean };
export type ScenarioOutput = {
  name: string;
  label: string;
  format: Format;
  unit?: string;
  decimals?: number;
  good?: Rule;
  bad?: Rule;
  headline?: boolean;
};
export type EngineDoc = {
  periods?: { count: number; labels: string[] };
  inputs: ScenarioInput[];
  tables?: ScenarioTable[];
  formulas: ScenarioFormula[];
  outputs: ScenarioOutput[];
  sensitivity?: { output: string; rows: { input: string; values: InputValue[] }; columns: { input: string; values: InputValue[] } };
};

const MAX_NODES = 240;
const MAX_DEPTH = 24;
const MAX_STEPS = 400_000;
const DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);
const MIN_DAY = 61;
const MAX_DAY = 109_574;
const SCALE: Partial<Record<Format | InputType, number>> = { percent: 100, bps: 10_000 };

/** A value that can't be calculated, why, and the name it started at. */
export class Failure {
  reason: string;
  at: string;
  constructor(reason: string, at = "") {
    this.reason = reason;
    this.at = at;
  }
}

class Stop extends Error {
  failure: Failure;
  constructor(failure: Failure) {
    super(failure.reason);
    this.failure = failure;
  }
}

const stop = (reason: string) => new Stop(new Failure(reason));

type Scalar = number | string | boolean;
export type Value = Scalar | Failure;

// ------------------------------------------------------------------------------------------- reading

type Node =
  | { k: "num"; v: number }
  | { k: "bool"; v: boolean }
  | { k: "text"; v: string }
  | { k: "name"; v: string }
  | { k: "period" }
  | { k: "periods" }
  | { k: "neg"; a: Node }
  | { k: "op"; op: string; a: Node; b: Node }
  | { k: "call"; fn: string; args: Node[] };

type Token = { kind: "num"; v: number } | { kind: "name" | "op" | "text"; v: string };

const TOKEN = /\s*(?:((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(\s*%|\s?bps\b)?|([A-Za-z_][A-Za-z0-9_]*)|"([^"]*)"|'([^']*)'|(\*\*|==|!=|<>|<=|>=|[-+*/^(),=<>]))/y;
const TIDY: Record<string, string> = { "×": "*", "÷": "/", "−": "-", "–": "-", "≤": "<=", "≥": ">=", "≠": "!=", "“": '"', "”": '"' };
const SAME_OP: Record<string, string> = { "**": "^", "==": "=", "<>": "!=" };
const COMPARE = new Set(["=", "!=", "<", "<=", ">", ">="]);
const FLEXIBLE = new Set(["sum", "avg", "min", "max"]);
const FUNCTIONS = new Set(
  ("if and or not prev sum avg min max abs round floor ceil sqrt pow exp ln npv irr xirr pmt pv fv at first last lookup " +
    "date year month day edate yearfrac").split(" "),
);

function tokens(text: string): Token[] {
  const src = text.replace(/[×÷−–≤≥≠“”]/g, (c) => TIDY[c]!).trimEnd();
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const m = TOKEN.exec(src);
    if (!m) throw new Error("can't read the formula");
    if (m[1] !== undefined) {
      const unit = (m[2] ?? "").trim();
      const v = Number(m[1]);
      out.push({ kind: "num", v: unit === "%" ? v / 100 : unit === "bps" ? v / 10_000 : v });
    } else if (m[3] !== undefined) out.push({ kind: "name", v: m[3].toLowerCase() });
    else if (m[6] !== undefined) out.push({ kind: "op", v: SAME_OP[m[6]] ?? m[6] });
    else out.push({ kind: "text", v: m[4] ?? m[5] ?? "" });
  }
  return out;
}

export function parse(text: string): Node {
  const toks = tokens(text.trim().replace(/^=/, ""));
  let i = 0;
  let nodes = 0;
  let depth = 0;
  const isOp = (...ops: string[]) => toks[i]?.kind === "op" && ops.includes(toks[i]!.v as string);
  const isWord = (w: string) => toks[i]?.kind === "name" && toks[i]!.v === w;
  const made = <T extends Node>(n: T): T => {
    if (++nodes > MAX_NODES) throw new Error("the formula is too long");
    return n;
  };
  const deeper = <T>(f: () => T): T => {
    if (++depth > MAX_DEPTH) throw new Error("the formula is nested too deeply");
    const out = f();
    depth--;
    return out;
  };
  const close = () => {
    if (!isOp(")")) throw new Error("a bracket is missing");
    i++;
  };
  const either = (word: string, next: () => Node) => (): Node => {
    let left = next();
    while (isWord(word)) {
      i++;
      left = made({ k: "call", fn: word, args: [left, next()] });
    }
    return left;
  };
  const chain = (ops: string[], next: () => Node) => (): Node => {
    let left = next();
    while (isOp(...ops)) {
      const op = toks[i++]!.v as string;
      left = made({ k: "op", op, a: left, b: next() });
    }
    return left;
  };
  const atom = (): Node => {
    const t = toks[i++];
    if (!t) throw new Error("the formula ends too early");
    if (t.kind === "num") return made({ k: "num", v: t.v });
    if (t.kind === "text") return made({ k: "text", v: t.v });
    if (t.kind === "op") {
      if (t.v !== "(") throw new Error(`didn't expect ${t.v}`);
      const inner = expression();
      close();
      return inner;
    }
    if (isOp("(")) {
      if (!FUNCTIONS.has(t.v)) throw new Error(`there is no function ${t.v}`);
      i++;
      const args: Node[] = [];
      if (!isOp(")")) {
        args.push(expression());
        while (isOp(",")) {
          i++;
          args.push(expression());
        }
      }
      close();
      return made({ k: "call", fn: t.v, args });
    }
    if (t.v === "true" || t.v === "false") return made({ k: "bool", v: t.v === "true" });
    if (t.v === "period" || t.v === "periods") return made({ k: t.v });
    return made({ k: "name", v: t.v });
  };
  const power = (): Node => {
    const base = atom();
    if (!isOp("^")) return base;
    i++;
    const minus = isOp("-");
    if (minus) i++;
    const exponent = atom();
    return made({ k: "op", op: "^", a: base, b: minus ? made({ k: "neg", a: exponent }) : exponent });
  };
  const signed = (): Node => {
    if (!isOp("-", "+")) return power();
    const minus = toks[i++]!.v === "-";
    const inner = deeper(signed);
    return minus ? made({ k: "neg", a: inner }) : inner;
  };
  const addition = chain(["+", "-"], chain(["*", "/"], signed));
  const comparison = (): Node => {
    const left = addition();
    if (!isOp(...COMPARE)) return left;
    const op = toks[i++]!.v as string;
    return made({ k: "op", op, a: left, b: addition() });
  };
  const negation = (): Node => {
    if (!isWord("not")) return comparison();
    i++;
    return made({ k: "call", fn: "not", args: [deeper(negation)] });
  };
  const disjunction = either("or", either("and", negation));
  function expression(): Node {
    return deeper(disjunction);
  }
  const tree = expression();
  if (i < toks.length) throw new Error("the formula has something left over");
  return tree;
}

/** Whether an argument has a value for each period. */
function varies(n: Node, isSeries: (name: string) => boolean): boolean {
  switch (n.k) {
    case "period":
      return true;
    case "name":
      return isSeries(n.v);
    case "neg":
      return varies(n.a, isSeries);
    case "op":
      return varies(n.a, isSeries) || varies(n.b, isSeries);
    case "call": {
      const { fn, args } = n;
      if (fn === "prev") return true;
      if (FLEXIBLE.has(fn) && args.length === 1) return false;
      if (fn === "at" || fn === "lookup") return varies(args[1]!, isSeries);
      if (fn === "npv") return varies(args[0]!, isSeries);
      if (fn === "irr" || fn === "xirr" || fn === "first" || fn === "last") return false;
      return args.some((a) => varies(a, isSeries));
    }
    default:
      return false;
  }
}

function reads(n: Node, into: Set<string>): Set<string> {
  if (n.k === "name") into.add(n.v);
  else if (n.k === "neg") reads(n.a, into);
  else if (n.k === "op") {
    reads(n.a, into);
    reads(n.b, into);
  } else if (n.k === "call") for (const a of n.args) reads(a, into);
  return into;
}

// ------------------------------------------------------------------------------------------- arithmetic

export function sameNumber(a: number, b: number): boolean {
  return a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b));
}

/** Excel's ROUND: halves away from zero, judged on 15 significant digits so 1.005 rounds to 1.01. */
export function roundHalfAway(x: number, digits = 0): number {
  const scale = 10 ** Math.abs(digits);
  const scaled = digits >= 0 ? Math.abs(x) * scale : Math.abs(x) / scale;
  if (scaled >= 1e15) return x;
  const whole = Math.floor(Number(scaled.toExponential(14)) + 0.5);
  const out = digits >= 0 ? whole / scale : whole * scale;
  return x < 0 ? -out : out;
}

function finite(x: number): number {
  if (!Number.isFinite(x)) throw stop("the result is too large");
  return x;
}

function divide(a: number, b: number): number {
  if (b === 0) throw stop("it divides by zero");
  return finite(a / b);
}

function power(a: number, b: number): number {
  if (a === 0 && b <= 0) throw stop("zero to the power of zero or less has no value");
  if (a < 0 && b !== Math.floor(b)) throw stop("a negative number has no fractional power");
  return finite(a ** b);
}

function wholeNumber(x: number, what: string): number {
  const n = Math.floor(x + 0.5);
  if (!sameNumber(x, n)) throw stop(`${what} must be a whole number`);
  return n;
}

function inCalendar(day: number): number {
  if (!(day >= MIN_DAY && day < MAX_DAY + 1)) throw stop("the date is outside 1900 to 2199");
  return day;
}

export const dayNumber = (iso: string): number => (Date.parse(`${iso}T00:00:00Z`) - EPOCH) / DAY;
const toDate = (day: number) => new Date(EPOCH + Math.floor(day) * DAY);
const calendar = (day: number) => toDate(inCalendar(day));
export const isoDay = (day: number): string => toDate(day).toISOString().slice(0, 10);

/** The first day of the `n`-th month since year 0. */
function monthStart(n: number): number {
  const y = Math.floor(n / 12);
  if (!(y >= 1900 && y <= 2199)) throw stop("the date is outside 1900 to 2199");
  return (Date.UTC(y, n - y * 12, 1) - EPOCH) / DAY;
}

function makeDate(y: number, m: number, d: number): number {
  const year = wholeNumber(y, "the year");
  if (!(year >= 1900 && year <= 2199)) throw stop("the date is outside 1900 to 2199");
  const monthIdx = year * 12 + wholeNumber(m, "the month") - 1;
  if (monthIdx < 1900 * 12 + 2) throw stop("the date is outside 1900 to 2199");
  return inCalendar(monthStart(monthIdx) + wholeNumber(d, "the day") - 1);
}

function moveMonths(day: number, months: number): number {
  const d = calendar(day);
  const n = d.getUTCFullYear() * 12 + d.getUTCMonth() + wholeNumber(months, "the number of months");
  const first = monthStart(n);
  const y = Math.floor(n / 12);
  const length = new Date(Date.UTC(y, n - y * 12 + 1, 0)).getUTCDate();
  return inCalendar(first + Math.min(d.getUTCDate(), length) - 1);
}

const NO_RATE = "no rate makes these cash flows balance";
const MANY_RATES = "more than one rate makes these cash flows balance, so none of them is the return";
const NO_RETURN = "a return needs money going out and money coming back";

function signChanges(flows: number[]): number {
  const signs = flows.filter((v) => v !== 0).map((v) => v > 0);
  return signs.filter((s, i) => i > 0 && s !== signs[i - 1]).length;
}

/** The one point on the grid's range where `f` crosses zero. Refuses when there is none, or several. */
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
const MAX_LOG_RATE = Math.log(10_000);
const FACTORS = Array.from({ length: 401 }, (_, k) => 10 ** (-4 + (6 * k) / 400));
const LOG_RATES = Array.from({ length: 401 }, (_, k) => MIN_LOG_RATE + ((MAX_LOG_RATE - MIN_LOG_RATE) * k) / 400);

function scaleFlows(flows: number[]): number[] {
  let peak = 0;
  for (const v of flows) if (Math.abs(v) > peak) peak = Math.abs(v);
  const scale = peak > 0 ? 2 ** Math.floor(Math.log2(peak)) : 1;
  return scale > 0 && Number.isFinite(scale) ? flows.map((v) => v / scale) : flows;
}

function irr(all: number[]): number {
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

function xirr(flows: number[], days: number[]): number {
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

function pmt(rate: number, n: number, pv: number, fv = 0): number {
  if (n <= 0) throw stop("the number of payments must be above zero");
  const g = growth(rate, n);
  return g === 0 ? -(pv + fv) / n : (-rate * (pv * (g + 1) + fv)) / g;
}

function pv(rate: number, n: number, each: number, fv = 0): number {
  const g = growth(rate, n);
  return g === 0 ? -(fv + each * n) : divide(-((each * g) / rate + fv), g + 1);
}

function fv(rate: number, n: number, each: number, start = 0): number {
  const g = growth(rate, n);
  return g === 0 ? -(start + each * n) : -(start * (g + 1) + (each * g) / rate);
}

const SIMPLE: Record<string, (...v: number[]) => number> = {
  abs: Math.abs,
  round: roundHalfAway,
  floor: Math.floor,
  ceil: Math.ceil,
  sqrt: (x) => {
    if (x < 0) throw stop("a negative number has no square root");
    return Math.sqrt(x);
  },
  pow: power,
  exp: (x) => finite(Math.exp(x)),
  ln: (x) => {
    if (x <= 0) throw stop("only a number above zero has a logarithm");
    return Math.log(x);
  },
  pmt: (a, b, c, d) => finite(pmt(a!, b!, c!, d)),
  pv: (a, b, c, d) => finite(pv(a!, b!, c!, d)),
  fv: (a, b, c, d) => finite(fv(a!, b!, c!, d)),
  date: makeDate,
  year: (d) => calendar(d).getUTCFullYear(),
  month: (d) => calendar(d).getUTCMonth() + 1,
  day: (d) => calendar(d).getUTCDate(),
  edate: moveMonths,
  yearfrac: (a, b) => (b! - a!) / 365,
};

// ------------------------------------------------------------------------------------------- walking

export type Run = { values: Record<string, Value | Value[]>; steps: number };
export type Result = { name: string; label: string; value: Scalar | null; text: string; tone: "" | "good" | "bad"; reason: string };

export function toInner(kind: InputType, v: Scalar): Scalar {
  if (kind === "date") return dayNumber(String(v));
  if (kind === "switch" || kind === "choice") return v;
  return Number(v) / (SCALE[kind] ?? 1);
}

export class Engine {
  doc: EngineDoc;
  order: string[][];
  periods: number;
  trees: Record<string, Node> = {};
  inputs: Record<string, ScenarioInput> = {};
  formulas: Record<string, ScenarioFormula> = {};
  tables: Record<string, { label: string; keys: Scalar[]; values: number[] }> = {};

  constructor(doc: EngineDoc, order: string[][]) {
    this.doc = doc;
    this.order = order;
    this.periods = doc.periods?.count ?? 0;
    for (const i of doc.inputs) this.inputs[i.name] = i;
    for (const f of doc.formulas) {
      this.formulas[f.name] = f;
      this.trees[f.name] = parse(f.formula);
    }
    for (const t of doc.tables ?? [])
      this.tables[t.name] = { label: t.label, keys: t.keys, values: t.values.map((v) => toInner(t.type, v) as number) };
  }

  label(name: string): string {
    return this.inputs[name]?.label ?? this.formulas[name]?.label ?? this.tables[name]?.label ?? name;
  }

  starting(): Values {
    return Object.fromEntries(this.doc.inputs.map((i) => [i.name, i.default]));
  }

  /** Works everything out for the starting values changed by `values`. With `base` and `only`, redoes just those. */
  run(values: Values = {}, base?: Run, only?: Set<string>): Run {
    const run: Run = { values: base ? { ...base.values } : {}, steps: 0 };
    for (const [n, v] of Object.entries(base ? values : { ...this.starting(), ...values })) {
      const kind = this.inputs[n]?.type;
      if (kind) run.values[n] = Array.isArray(v) ? v.map((x) => toInner(kind, x)) : toInner(kind, v);
    }
    for (const all of this.order) {
      const group = only ? all.filter((n) => only.has(n)) : all;
      const series = group.filter((n) => this.formulas[n]!.per_period);
      for (const n of group) run.values[n] = this.formulas[n]!.per_period ? [] : this.workOut(run, n, null);
      if (series.length)
        for (let t = 1; t <= this.periods; t++) for (const n of series) (run.values[n] as Value[]).push(this.workOut(run, n, t));
    }
    return run;
  }

  workOut(run: Run, name: string, t: number | null): Value {
    try {
      return this.walk(run, this.trees[name]!, t);
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
      return e.failure.at ? e.failure : new Failure(e.failure.reason, name);
    }
  }

  every(run: Run, n: Node, t: number | null): number[] {
    if (!varies(n, (name) => Array.isArray(run.values[name]))) return [this.walk(run, n, t) as number];
    return Array.from({ length: this.periods }, (_, k) => this.walk(run, n, k + 1) as number);
  }

  read(run: Run, name: string, t: number | null): Scalar {
    let v = run.values[name];
    if (Array.isArray(v)) v = v[(t ?? 1) - 1];
    if (v instanceof Failure) throw new Stop(v);
    if (v === undefined) throw stop("a value is missing");
    return v as Scalar;
  }

  walk(run: Run, n: Node, t: number | null): Scalar {
    if (++run.steps > MAX_STEPS) throw stop("this calculator needs too many steps");
    switch (n.k) {
      case "num":
      case "bool":
      case "text":
        return n.v;
      case "name":
        return this.read(run, n.v, t);
      case "neg":
        return -(this.walk(run, n.a, t) as number);
      case "period":
        return t ?? 0;
      case "periods":
        return this.periods;
      case "op":
        return this.operator(n.op, this.walk(run, n.a, t), this.walk(run, n.b, t));
      case "call":
        return this.call(run, n.fn, n.args, t);
    }
  }

  operator(op: string, x: Scalar, y: Scalar): Scalar {
    if (typeof x !== "number" || typeof y !== "number") return (x === y) === (op === "=");
    if (op === "+") return finite(x + y);
    if (op === "-") return finite(x - y);
    if (op === "*") return finite(x * y);
    if (op === "/") return divide(x, y);
    if (op === "^") return power(x, y);
    return compare(op, x, y);
  }

  call(run: Run, fn: string, args: Node[], t: number | null): Scalar {
    const num = (k: number) => this.walk(run, args[k]!, t) as number;
    const lists = () => args.flatMap((a) => this.every(run, a, t));
    if (fn === "if") return this.walk(run, this.walk(run, args[0]!, t) ? args[1]! : args[2]!, t);
    if (fn === "and") return args.map((a) => this.walk(run, a, t)).every(Boolean);
    if (fn === "or") return args.map((a) => this.walk(run, a, t)).some(Boolean);
    if (fn === "not") return !this.walk(run, args[0]!, t);
    if (fn === "prev") return t === 1 ? num(1) : this.read(run, (args[0] as { v: string }).v, (t ?? 2) - 1);
    if (FLEXIBLE.has(fn)) {
      const got = args.length === 1 ? lists() : args.map((_, k) => num(k));
      if (fn === "min") return Math.min(...got);
      if (fn === "max") return Math.max(...got);
      const total = got.reduce((a, b) => a + b, 0);
      return finite(fn === "sum" ? total : total / got.length);
    }
    if (fn === "at" || fn === "first" || fn === "last") {
      const at = fn === "at" ? wholeNumber(num(1), "the period") : fn === "first" ? 1 : this.periods;
      if (at < 1 || at > this.periods) throw stop(`there is no period ${at}`);
      return this.walk(run, args[0]!, at);
    }
    if (fn === "irr") {
      const flows = lists();
      run.steps += 100 * flows.length;
      return finite(irr(flows));
    }
    if (fn === "xirr") {
      const flows = this.every(run, args[0]!, t);
      run.steps += 100 * flows.length;
      return finite(xirr(flows, this.every(run, args[1]!, t)));
    }
    if (fn === "npv") {
      const rate = num(0);
      if (rate <= -1) throw stop("the rate must be above -100%");
      let total = 0;
      let factor = 1;
      for (const v of args.slice(1).flatMap((a) => this.every(run, a, t))) {
        factor *= 1 + rate;
        if (factor === 0) {
          if (v !== 0) throw stop("the result is too large");
          continue;
        }
        if (!Number.isFinite(factor)) continue;
        total = finite(total + v / factor);
      }
      return finite(total);
    }
    if (fn === "lookup") return this.lookup((args[0] as { v: string }).v, this.walk(run, args[1]!, t));
    return SIMPLE[fn]!(...args.map((_, k) => num(k)));
  }

  lookup(table: string, key: Scalar): number {
    const { keys, values } = this.tables[table]!;
    if (typeof key === "string") {
      const at = keys.indexOf(key);
      if (at < 0) throw stop("the table has no row for this choice");
      return values[at]!;
    }
    let found: number | undefined;
    keys.forEach((k, i) => {
      if ((k as number) <= (key as number) || sameNumber(k as number, key as number)) found = values[i];
    });
    if (found === undefined) throw stop("the value is below the first row of the table");
    return found;
  }

  result(out: ScenarioOutput, run: Run): Result {
    const v = run.values[out.name] as Value;
    const about = { name: out.name, label: out.label };
    if (v instanceof Failure) {
      const reason = !v.at || v.at === out.name ? v.reason : `${this.label(v.at)}: ${v.reason}`;
      return { ...about, value: null, text: formatValue(null, out.format), tone: "", reason };
    }
    return { ...about, value: v, text: formatValue(v, out.format, out.unit, out.decimals), tone: toneOf(out, v), reason: "" };
  }

  results(run: Run): Result[] {
    return this.doc.outputs.map((o) => this.result(o, run));
  }

  /** The formulas that change when `inputs` change and that `output` needs: all that a table or chart has to redo. */
  between(inputs: string[], outputs: string[]): Set<string> {
    const needed = new Set<string>();
    const todo = [...outputs];
    while (todo.length) {
      const n = todo.pop()!;
      if (needed.has(n) || !this.trees[n]) continue;
      needed.add(n);
      todo.push(...reads(this.trees[n]!, new Set()));
    }
    const moved = new Set(inputs);
    for (const group of this.order)
      if (group.some((n) => [...reads(this.trees[n]!, new Set())].some((r) => moved.has(r)))) group.forEach((n) => moved.add(n));
    return new Set([...needed].filter((n) => moved.has(n)));
  }

  grid(run: Run): Value[][] {
    const s = this.doc.sensitivity;
    if (!s) return [];
    const only = this.between([s.rows.input, s.columns.input], [s.output]);
    return s.rows.values.map((r) =>
      s.columns.values.map((c) => this.run({ [s.rows.input]: r, [s.columns.input]: c }, run, only).values[s.output] as Value),
    );
  }

  /** The outputs as one input moves through its range. */
  sweep(run: Run, input: string, outputs: string[], points = 25): { at: number; values: (number | null)[] }[] {
    const i = this.inputs[input]!;
    const only = this.between([input], outputs);
    const [low, high] = [Number(i.min), Number(i.max)];
    return Array.from({ length: points }, (_, k) => {
      const at = Number((low + ((high - low) * k) / (points - 1)).toPrecision(12));
      const values = this.run({ [input]: at }, run, only).values;
      return { at, values: outputs.map((o) => (typeof values[o] === "number" ? (values[o] as number) : null)) };
    });
  }
}

function compare(op: string, x: number, y: number): boolean {
  const same = sameNumber(x, y);
  if (op === "=") return same;
  if (op === "!=") return !same;
  if (op === "<") return x < y && !same;
  if (op === "<=") return x < y || same;
  if (op === ">") return x > y && !same;
  return x > y || same;
}

// ------------------------------------------------------------------------------------------- writing values

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const CANT = "Can't be calculated";

/** Decimals needed to write `x` out, up to six. */
export function placesOf(x: number): number {
  const text = Number(x.toExponential(9)).toFixed(10).replace(/0+$/, "");
  return Math.min(6, text.split(".")[1]?.length ?? 0);
}

const CURRENCY_UNIT = /^([A-Z]{0,3}[$€£¥₹])\s*(.*)$/;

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

// 1234.5, 1,234.5, 1 234.5 and 12,34,567. A comma anywhere else could mean a decimal point, so it isn't guessed at.
const PLAIN_NUMBER = /^(\d+|\d{1,3}(,\d{3})+|\d{1,3}(\s\d{3})+|\d{1,2}(,\d{2})*,\d{3})?(\.\d*)?$/;
const SUFFIX_FOR: Partial<Record<InputType, string>> = { percent: "%", bps: "bps", multiple: "x" };

/** The number someone typed, in the input's own unit, or what is wrong with it. */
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
  if (!bracketed && sign === 1) minus(); // $-5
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

/** What someone typed or picked for an input, checked. Gives the value, or the reason it can't be used. */
export function readValue(i: ScenarioInput, raw: string | boolean): { value: number | string | boolean } | { problem: string } {
  if (typeof raw === "boolean") return { value: raw };
  const text = raw.trim();
  if (i.type === "choice") return i.options?.includes(text) ? { value: text } : { problem: "Pick one of the choices." };
  let value: number | string;
  if (i.type === "date") {
    const day = dayNumber(text);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(day) || isoDay(day) !== text) return { problem: "Enter a date." };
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
    return { problem: from && to ? `Enter a value from ${from} to ${to}.` : from ? `The lowest is ${from}.` : `The highest is ${to}.` };
  }
  return { value };
}

/** The nearest value a slider can stop at: whole steps from its lowest value. */
export function snap(i: ScenarioInput, v: number): number {
  const low = Number(i.min);
  const high = Number(i.max);
  const step = i.step ?? (high - low) / 200;
  return Number(Math.min(high, Math.max(low, low + Math.round((v - low) / step) * step)).toPrecision(12));
}
