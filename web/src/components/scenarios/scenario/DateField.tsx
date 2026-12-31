import { readValue } from "@/lib/calculators/engine/read-values";
import type { ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import { useRef, useState, useCallback, useEffect, useMemo, type RefObject } from "react";

type DateInputProps = {
  id: string;
  input: ScenarioInputDoc;
  value: string;
  ariaLabel: string | undefined;
  className: string | undefined;
  problem: string | null;
  report: (next: string | null) => void;
  lastOwnRef: RefObject<string>;
  commit: (next: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  editingRef: RefObject<boolean>;
  scalarSpec: ScenarioInputDoc;
  beforeRef: RefObject<string>;
  cancelledRef: RefObject<boolean>;
};

function DateInput({
  id,
  input,
  value,
  ariaLabel,
  className,
  problem,
  report,
  lastOwnRef,
  commit,
  inputRef,
  editingRef,
  scalarSpec,
  beforeRef,
  cancelledRef,
}: DateInputProps) {
  return (
    <input
      ref={inputRef}
      id={id}
      type="date"
      className={cn(className, problem && "!border-[var(--destructive)]")}
      aria-label={ariaLabel}
      aria-invalid={Boolean(problem)}
      min={typeof input.min === "string" ? input.min : undefined}
      max={typeof input.max === "string" ? input.max : undefined}
      defaultValue={value}
      onFocus={() => {
        cancelledRef.current = false;
        editingRef.current = true;
        beforeRef.current = value;
        lastOwnRef.current = value;
        report(null);
      }}
      onChange={(e) => {
        const parsed = readValue(scalarSpec, e.target.value);
        if ("problem" in parsed) {
          report(parsed.problem);
          commit(beforeRef.current);
          return;
        }
        report(null);
        commit(String(parsed.value));
      }}
      onBlur={(e) => {
        editingRef.current = false;
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        const parsed = readValue(scalarSpec, e.currentTarget.value);
        if ("problem" in parsed) {
          report(parsed.problem);
          e.currentTarget.value = beforeRef.current;
          commit(beforeRef.current);
          return;
        }
        report(null);
        commit(String(parsed.value));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") {
          e.preventDefault();
          cancelledRef.current = true;
          editingRef.current = false;
          e.currentTarget.value = beforeRef.current;
          report(null);
          commit(beforeRef.current);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function DateField({
  id,
  input,
  value,
  ariaLabel,
  className,
  onChange,
  onProblemChange,
}: {
  id: string;
  input: ScenarioInputDoc;
  value: string;
  ariaLabel?: string;
  className?: string;
  onChange: (next: string) => void;
  onProblemChange?: (problem: string | null) => void;
}) {
  const onProbRef = useRef(onProblemChange);
  onProbRef.current = onProblemChange;
  const [problem, setProblem] = useState<string | null>(null);
  const report = useCallback((next: string | null) => {
    setProblem(next);
    onProbRef.current?.(next);
  }, []);
  const lastOwnRef = useRef(value);
  const commit = useCallback(
    (next: string) => {
      if (lastOwnRef.current === next && value === next) return;
      lastOwnRef.current = next;
      onChange(next);
    },
    [onChange, value],
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const editingRef = useRef(false);
  useEffect(() => {
    if (value !== lastOwnRef.current) {
      lastOwnRef.current = value;
      if (!editingRef.current && inputRef.current && inputRef.current.value !== value)
        inputRef.current.value = value;
      report(null);
    }
  }, [value, report]);
  const scalarSpec = useMemo(() => ({ ...input, per_period: false }), [input]);
  const beforeRef = useRef(value);
  const cancelledRef = useRef(false);
  return (
    <DateInput
      id={id}
      input={input}
      value={value}
      ariaLabel={ariaLabel}
      className={className}
      problem={problem}
      report={report}
      lastOwnRef={lastOwnRef}
      commit={commit}
      inputRef={inputRef}
      editingRef={editingRef}
      scalarSpec={scalarSpec}
      beforeRef={beforeRef}
      cancelledRef={cancelledRef}
    />
  );
}
