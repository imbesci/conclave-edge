import { CheckCircle2, FlaskConical, Plus, Trash2, XCircle } from "lucide-react";

import type { Values } from "@/lib/calculators/engine/engine-types";
import type {
  CalculatorTestCase,
  CalculatorTestCheckResult,
  CalculatorTestExpect,
} from "@/lib/calculators/library-types";
import type { ScenarioInputDoc, ScenarioOutputDoc } from "@/lib/calculators/scenario-types";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

import { CommitBox, NumberBox, Section, Select, Switch } from "./controls";
import { type Builder, useBuilder } from "./context";

const SHOWN: Record<string, number> = { percent: 100, bps: 10_000 };

function ValueBox({
  input,
  value,
  onChange,
}: {
  input: ScenarioInputDoc;
  value: Values[string];
  onChange: (v: Values[string]) => void;
}) {
  if (Array.isArray(value)) {
    return (
      <CommitBox
        value={value.join(", ")}
        aria-label={`${input.label}, a value for each period`}
        onCommit={(text) => {
          const typed = text
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((s) => (input.type === "date" ? s : Number(s)));
          if (typed.length && typed.every((v) => typeof v === "string" || Number.isFinite(v)))
            onChange(value.map((_, k) => typed[Math.min(k, typed.length - 1)]!) as Values[string]);
        }}
      />
    );
  }
  if (input.type === "switch")
    return <Switch checked={Boolean(value)} label={value ? "On" : "Off"} onChange={onChange} />;
  if (input.type === "choice")
    return (
      <Select
        value={String(value)}
        options={(input.options ?? []).map((o) => ({ value: o, label: o }))}
        onChange={onChange}
      />
    );
  if (input.type === "date")
    return (
      <Input type="date" value={String(value)} onChange={(e) => e.target.value && onChange(e.target.value)} />
    );
  return (
    <NumberBox
      value={Number(value)}
      aria-label={input.label}
      onChange={(v) => v !== undefined && onChange(v)}
    />
  );
}

type ExpectedResultsProps = {
  test: CalculatorTestCase;
  b: Builder;
  outcome: { name: string; passed: boolean; checks: CalculatorTestCheckResult[] } | undefined;
  setExpect: (name: string, spec: CalculatorTestExpect | undefined, was?: string) => void;
  freeResults: ScenarioOutputDoc[];
};

function ExpectedResults({ test, b, outcome, setExpect, freeResults }: ExpectedResultsProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[minmax(0,1fr)_120px_120px_32px] gap-2 text-[11.5px] font-medium text-[var(--muted-text)] max-sm:hidden">
        <span>Expect</span>
        <span>to be</span>
        <span>give or take</span>
      </div>
      {Object.entries(test.expect).map(([name, spec]) => {
        const result = b.doc.outputs.find((o) => o.name === name);
        const check = outcome?.checks.find((c) => c.output === name);
        const yesNo = result?.format === "yes_no";
        return (
          <div key={name} className="flex flex-col gap-1">
            <div className="grid grid-cols-[minmax(0,1fr)_120px_120px_32px] items-center gap-2 max-sm:grid-cols-[minmax(0,1fr)_32px]">
              <Select
                value={name}
                ariaLabel="Result"
                options={[
                  ...(result ? [] : [{ value: name, label: `${name} (no longer a result)` }]),
                  ...b.doc.outputs
                    .filter((o) => o.name === name || !(o.name in test.expect))
                    .map((o) => ({ value: o.name, label: o.label })),
                ]}
                onChange={(next) => setExpect(next, spec, name)}
              />
              {yesNo ? (
                <Select
                  value={spec.value ? "yes" : "no"}
                  ariaLabel="Expected"
                  options={[
                    { value: "yes", label: "Yes" },
                    { value: "no", label: "No" },
                  ]}
                  onChange={(v) => setExpect(name, { value: v === "yes" })}
                />
              ) : (
                <NumberBox
                  value={Number(spec.value)}
                  aria-label="Expected value"
                  onChange={(v) => v !== undefined && setExpect(name, { ...spec, value: v })}
                />
              )}
              {yesNo ? (
                <span />
              ) : (
                <NumberBox
                  optional
                  placeholder="Exactly"
                  aria-label="Allowed difference"
                  value={spec.tolerance}
                  onChange={(tolerance) =>
                    setExpect(name, tolerance === undefined ? { value: spec.value } : { ...spec, tolerance })
                  }
                />
              )}
              <Button
                size="icon"
                variant="ghost"
                aria-label="Remove this check"
                disabled={Object.keys(test.expect).length <= 1}
                onClick={() => setExpect(name, undefined)}
              >
                <Trash2 size={13} />
              </Button>
            </div>
            {check && !check.passed && (
              <span className="text-[12.5px] text-[var(--alert-ink)]">
                Got {check.actual_text}
                {check.detail ? `. ${check.detail}` : ""}
              </span>
            )}
          </div>
        );
      })}
      {freeResults.length > 0 && (
        <button
          type="button"
          className="cb-link self-start"
          onClick={() => setExpect(freeResults[0]!.name, expected(b.results, freeResults[0]!))}
        >
          <Plus size={12} className="inline -mt-px" /> Check another result
        </button>
      )}
    </div>
  );
}

function TestCard({ test, index }: { test: CalculatorTestCase; index: number }) {
  const b = useBuilder();
  const outcome = b.validation?.test_results?.cases?.[index];
  const inputs = b.doc.inputs;
  const set = (patch: Partial<CalculatorTestCase>) =>
    b.changeTests((all) => all.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  const setInput = (name: string, value: Values[string] | undefined, was = name) => {
    const next = Object.fromEntries(Object.entries(test.inputs).filter(([k]) => k !== was));
    set({ inputs: value === undefined ? next : { ...next, [name]: value } });
  };
  const setExpect = (name: string, spec: CalculatorTestExpect | undefined, was = name) => {
    const next = Object.fromEntries(Object.entries(test.expect).filter(([k]) => k !== was));
    set({ expect: spec === undefined ? next : { ...next, [name]: spec } });
  };
  const freeInputs = inputs.filter((i) => !(i.name in test.inputs));
  const freeResults = b.doc.outputs.filter((o) => !(o.name in test.expect));
  const startOf = (i: ScenarioInputDoc) => b.tryValues[i.name] ?? i.default;

  return (
    <div className="cb-card flex flex-col gap-3.5" data-testid="builder-test">
      <div className="flex items-center gap-2">
        {outcome &&
          (outcome.passed ? (
            <CheckCircle2 size={16} className="flex-none text-[var(--ok)]" />
          ) : (
            <XCircle size={16} className="flex-none text-[var(--alert-ink)]" />
          ))}
        <Input
          value={test.name}
          maxLength={80}
          aria-label="Test name"
          className="font-medium"
          onChange={(e) => set({ name: e.target.value })}
        />
        <Button
          size="icon"
          variant="ghost"
          aria-label="Remove test"
          onClick={() => b.changeTests((all) => all.filter((_, i) => i !== index))}
        >
          <Trash2 size={14} />
        </Button>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11.5px] font-medium text-[var(--muted-text)]">With these inputs</span>
        {Object.keys(test.inputs).length === 0 && (
          <span className="text-[13px] text-[var(--muted-text)]">Every input at its starting value.</span>
        )}
        {Object.entries(test.inputs).map(([name, value]) => {
          const input = inputs.find((i) => i.name === name);
          return (
            <div
              key={name}
              className="grid grid-cols-[minmax(0,1fr)_minmax(150px,1fr)_32px] items-center gap-2"
            >
              <Select
                value={name}
                ariaLabel="Input"
                options={[
                  ...(input ? [] : [{ value: name, label: `${name} (no longer an input)` }]),
                  ...inputs
                    .filter((i) => i.name === name || !(i.name in test.inputs))
                    .map((i) => ({ value: i.name, label: i.label })),
                ]}
                onChange={(next) => setInput(next, startOf(inputs.find((i) => i.name === next)!), name)}
              />
              {input ? (
                <ValueBox input={input} value={value} onChange={(v) => setInput(name, v)} />
              ) : (
                <span />
              )}
              <Button
                size="icon"
                variant="ghost"
                aria-label="Use the starting value"
                onClick={() => setInput(name, undefined)}
              >
                <Trash2 size={13} />
              </Button>
            </div>
          );
        })}
        {freeInputs.length > 0 && (
          <button
            type="button"
            className="cb-link self-start"
            onClick={() => setInput(freeInputs[0]!.name, startOf(freeInputs[0]!))}
          >
            <Plus size={12} className="inline -mt-px" /> Set an input
          </button>
        )}
      </div>

      <ExpectedResults test={test} b={b} outcome={outcome} setExpect={setExpect} freeResults={freeResults} />
    </div>
  );
}

type Shown = { name: string; value: number | string | boolean | null };

function expected(results: Shown[], out: ScenarioOutputDoc): CalculatorTestExpect {
  const now = results.find((r) => r.name === out.name)?.value;
  if (out.format === "yes_no") return { value: now === true };
  const shown = typeof now === "number" ? Number((now * (SHOWN[out.format] ?? 1)).toFixed(4)) : 0;
  return { value: shown, tolerance: 0.01 };
}

export function TestsTab() {
  const b = useBuilder();
  const add = () => {
    const expect = Object.fromEntries(b.doc.outputs.map((o) => [o.name, expected(b.results, o)]));
    b.changeTests((all) => [
      ...all,
      { name: all.length ? `Case ${all.length + 1}` : "Base case", inputs: { ...b.tryValues }, expect },
    ]);
  };
  return (
    <Section
      title="Tests"
      hint="Known inputs with the answers you expect"
      action={
        <Button size="sm" disabled={b.doc.outputs.length === 0} data-testid="builder-add-test" onClick={add}>
          <FlaskConical size={12} /> Add test from current values
        </Button>
      }
    >
      {b.tests.length === 0 && (
        <div className="page-empty !py-12">
          <FlaskConical size={22} />
          <h2>No tests yet</h2>
          <p>
            Set the sliders to a case you know the answer to, then add a test. It is checked on every change
            and shown to whoever approves the calculator.
          </p>
        </div>
      )}
      {b.tests.map((test, index) => (
        <TestCard key={index} test={test} index={index} />
      ))}
    </Section>
  );
}
