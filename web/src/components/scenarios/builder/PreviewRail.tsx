import { CheckCircle2, XCircle } from "lucide-react";

import { NumberTicker } from "@/components/affectui/number-ticker";
import { ShimmerText } from "@/components/affectui/thinking-state/ShimmerText";
import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";
import { snap } from "@/lib/calculators/engine/read-values";
import { formatInput, formatValue } from "@/lib/calculators/engine/format-values";
import type { CalculatorTestResults } from "@/lib/calculators/library-types";
import type { ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";

import { Select, Switch } from "./controls";
import { type Builder, useBuilder } from "./context";
import { isNumeric } from "./model/item-types";
import { itemAt } from "./model/item-lookup";
import { type ItemRef } from "./model/model-types";

const RANGE = "w-full h-5 accent-[var(--brand-accent)] cursor-pointer";

function TryInput({ input }: { input: ScenarioInputDoc }) {
  const b = useBuilder();
  const value = b.tryValues[input.name] ?? input.default;
  const set = (v: number | string | boolean) => b.setTryValues((prev) => ({ ...prev, [input.name]: v }));
  if (input.type === "switch") return <Switch checked={Boolean(value)} label={input.label} onChange={set} />;
  const head = (
    <span className="flex justify-between gap-2 text-[12.5px]">
      <span className="min-w-0 truncate">{input.label}</span>
      {isNumeric(input.type) && <strong className="tabular-nums">{formatInput(input, value)}</strong>}
    </span>
  );
  if (input.type === "choice") {
    return (
      <label className="flex flex-col gap-1">
        {head}
        <Select
          value={String(value)}
          options={(input.options ?? []).map((o) => ({ value: o, label: o }))}
          onChange={set}
        />
      </label>
    );
  }
  if (input.type === "date") {
    return (
      <label className="flex flex-col gap-1">
        {head}
        <Input type="date" value={String(value)} onChange={(e) => e.target.value && set(e.target.value)} />
      </label>
    );
  }
  const n = Number(value);
  const low = Number(input.min ?? Math.min(0, n));
  const high = Number(input.max ?? Math.max(100, n * 2));
  const bounded = { ...input, min: low, max: high };
  return (
    <label className="flex flex-col gap-0.5">
      {head}
      <input
        type="range"
        className={RANGE}
        min={low}
        max={high}
        step={input.step ?? "any"}
        value={n}
        onChange={(e) => set(snap(bounded, Number(e.target.value)))}
      />
    </label>
  );
}

type PreviewResultsCardProps = {
  onOpenTests: () => void;
  b: Builder;
  invalid: boolean;
  tests: CalculatorTestResults | undefined;
  placed: { ref: ItemRef; label: string; text: string }[];
  warnings: string[];
};

function PreviewResultsCard({ onOpenTests, b, invalid, tests, placed, warnings }: PreviewResultsCardProps) {
  const { validation, issues } = b;

  return (
    <div
      className="cb-card flex flex-col gap-2 text-[13px]"
      data-testid="builder-checks"
      data-valid={validation ? String(validation.valid) : "pending"}
    >
      {b.validating || !validation ? (
        <span className="inline-flex items-center gap-2 text-[var(--muted-text)]">
          <MatrixLoader size={11} active />
          <ShimmerText active>Checking…</ShimmerText>
        </span>
      ) : invalid ? (
        <>
          <strong className="inline-flex items-center gap-1.5 text-[var(--alert-ink)]">
            <XCircle size={14} /> {validation.problems.length}{" "}
            {validation.problems.length === 1 ? "problem" : "problems"} to fix before saving
          </strong>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px] leading-snug">
            {placed.map((p, i) => (
              <li key={i}>
                <button type="button" className="cb-link" onClick={() => b.reveal(p.ref)}>
                  {p.label}
                </button>
                : {p.text}
              </li>
            ))}
            {issues.general.map((text, i) => (
              <li key={`g${i}`}>{text}</li>
            ))}
          </ul>
        </>
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <CheckCircle2 size={14} className="text-[var(--ok)]" /> No problems
        </span>
      )}
      {!b.inRoom && tests && tests.total > 0 && (
        <button
          type="button"
          className="inline-flex items-center gap-1.5 border-0 bg-transparent p-0 text-left text-[13px] text-[var(--text)] cursor-pointer hover:underline"
          onClick={onOpenTests}
        >
          {tests.all_passed ? (
            <CheckCircle2 size={14} className="text-[var(--ok)]" />
          ) : (
            <XCircle size={14} className="text-[var(--alert-ink)]" />
          )}
          {tests.passed} of {tests.total} tests pass
        </button>
      )}
      {warnings.map((w, i) => (
        <span key={i} className="text-[12.5px] leading-snug text-[var(--muted-text)]">
          {w}
        </span>
      ))}
    </div>
  );
}

export function PreviewRail({ onOpenTests }: { onOpenTests: () => void }) {
  const b = useBuilder();
  const { validation, issues, notes } = b;
  const invalid = validation?.valid === false;
  const tests = validation?.test_results;
  const tryable = b.doc.inputs.filter((i) => !i.per_period);
  const placed = [...issues.byItem.entries()].flatMap(([key, said]) => {
    const [kind, index] = key.split(":");
    const ref = { kind, index: Number(index) } as ItemRef;
    return said.map((text) => ({ ref, label: itemAt(b.doc, ref)?.label ?? "", text }));
  });
  const warnings = [
    ...notes.general,
    ...[...notes.byItem.entries()].flatMap(([key, said]) => {
      const [kind, index] = key.split(":");
      const label = itemAt(b.doc, { kind, index: Number(index) } as ItemRef)?.label ?? "";
      return said.map((text) => `${label}: ${text}`);
    }),
  ];

  return (
    <aside className="flex min-w-0 flex-col gap-3" data-testid="builder-rail">
      <div className={cn("grid grid-cols-1 gap-2.5 max-[920px]:grid-cols-2", invalid && "opacity-60")}>
        {b.results.map((r) => {
          const out = b.engine?.doc.outputs.find((o) => o.name === r.name);
          const glides = out && typeof r.value === "number" && out.format !== "date";
          return (
            <div key={r.name} className="cb-kpi">
              <span className="text-[12.5px] text-[var(--muted-text)] [overflow-wrap:anywhere]">
                {r.label}
              </span>
              <span className={cn("cb-kpi-value", r.tone === "bad" && "text-[var(--alert-ink)]")}>
                {glides ? (
                  <NumberTicker
                    className="font-sans"
                    duration={220}
                    value={r.value as number}
                    write={(v) => formatValue(v, out.format, out.unit, out.decimals)}
                  />
                ) : (
                  r.text
                )}
              </span>
              {r.tone && (
                <Badge className="self-start" variant={r.tone === "good" ? "success" : "destructive"}>
                  {r.tone === "good" ? "Good" : "Needs attention"}
                </Badge>
              )}
              {r.reason && (
                <span className="text-[12px] leading-snug text-[var(--alert-ink)]">{r.reason}</span>
              )}
            </div>
          );
        })}
      </div>
      {invalid && b.results.length > 0 && (
        <p className="m-0 -mt-1 text-[12px] text-[var(--muted-text)]">
          Showing the last version that worked.
        </p>
      )}

      {tryable.length > 0 && (
        <div className="cb-card flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <strong className="text-[13.5px]">Try it</strong>
            {Object.keys(b.tryValues).length > 0 && (
              <button type="button" className="cb-link" onClick={() => b.setTryValues({})}>
                Reset
              </button>
            )}
          </div>
          {tryable.map((input) => (
            <TryInput key={input.name} input={input} />
          ))}
        </div>
      )}

      <PreviewResultsCard
        onOpenTests={onOpenTests}
        b={b}
        invalid={invalid}
        tests={tests}
        placed={placed}
        warnings={warnings}
      />
    </aside>
  );
}
