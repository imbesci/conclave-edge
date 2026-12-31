import { readFileSync } from "node:fs";
import { Engine } from "../web/src/lib/calculators/engine/engine.ts";
import { Failure } from "../web/src/lib/calculators/engine/failure.ts";
import { formatInput, formatValue } from "../web/src/lib/calculators/engine/format-values.ts";

const plain = (v) => (Array.isArray(v) ? v.map(plain) : v instanceof Failure ? null : v);

const jobs = JSON.parse(readFileSync(0, "utf8"));
const done = jobs.map(({ document, order, runs }) => {
  const engine = new Engine(document, order);
  return runs.map((values) => {
    const run = engine.run(values);
    return {
      values: Object.fromEntries(Object.entries(run.values).map(([n, v]) => [n, plain(v)])),
      results: engine.results(run),
      grid: engine.grid(run).map((row) => row.map(plain)),
      inputs: document.inputs.map((i) => formatInput(i, values[i.name] ?? i.default)),
      texts: document.formulas.map((f) => [run.values[f.name]].flat().map((v) => formatValue(v, f.format, f.unit, f.decimals))),
    };
  });
});
process.stdout.write(JSON.stringify(done));
