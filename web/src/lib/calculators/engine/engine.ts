import type {
  Scalar,
  EngineDoc,
  ScenarioInput,
  ScenarioFormula,
  Run,
  Value,
  ScenarioOutput,
  Result,
  InputType,
  Values,
} from "@/lib/calculators/engine/engine-types";
import { type Node, parse, FLEXIBLE } from "@/lib/calculators/engine/parse";
import { formatValue, toneOf } from "./format-values";
import { SIMPLE } from "./functions";
import { irr, xirr } from "./returns";
import { varies, reads } from "./reads";
import { Stop, Failure, stop } from "./failure";
import { finite, divide, power, wholeNumber, sameNumber, SCALE } from "./numbers";
import { dayNumber } from "./dates";
import { compare } from "@/lib/calculators/engine/compare";

export const MAX_STEPS = 400000;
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
      this.tables[t.name] = {
        label: t.label,
        keys: t.keys,
        values: t.values.map((v) => toInner(t.type, v) as number),
      };
  }

  label(name: string): string {
    return this.inputs[name]?.label ?? this.formulas[name]?.label ?? this.tables[name]?.label ?? name;
  }

  starting(): Values {
    return Object.fromEntries(this.doc.inputs.map((i) => [i.name, i.default]));
  }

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
        for (let t = 1; t <= this.periods; t++)
          for (const n of series) (run.values[n] as Value[]).push(this.workOut(run, n, t));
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
    return {
      ...about,
      value: v,
      text: formatValue(v, out.format, out.unit, out.decimals),
      tone: toneOf(out, v),
      reason: "",
    };
  }

  results(run: Run): Result[] {
    return this.doc.outputs.map((o) => this.result(o, run));
  }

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
      if (group.some((n) => [...reads(this.trees[n]!, new Set())].some((r) => moved.has(r))))
        group.forEach((n) => moved.add(n));
    return new Set([...needed].filter((n) => moved.has(n)));
  }

  grid(run: Run): Value[][] {
    const s = this.doc.sensitivity;
    if (!s) return [];
    const only = this.between([s.rows.input, s.columns.input], [s.output]);
    return s.rows.values.map((r) =>
      s.columns.values.map(
        (c) => this.run({ [s.rows.input]: r, [s.columns.input]: c }, run, only).values[s.output] as Value,
      ),
    );
  }

  sweep(
    run: Run,
    input: string,
    outputs: string[],
    points = 25,
  ): { at: number; values: (number | null)[] }[] {
    const i = this.inputs[input]!;
    const only = this.between([input], outputs);
    const [low, high] = [Number(i.min), Number(i.max)];
    return Array.from({ length: points }, (_, k) => {
      const at = Number((low + ((high - low) * k) / (points - 1)).toPrecision(12));
      const values = this.run({ [input]: at }, run, only).values;
      return {
        at,
        values: outputs.map((o) => (typeof values[o] === "number" ? (values[o] as number) : null)),
      };
    });
  }
}
