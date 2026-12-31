import { readValue } from "@/lib/calculators/engine/read-values";
import type { ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import {
  useRef,
  useState,
  useCallback,
  useEffect,
  useMemo,
  type RefObject,
  type Dispatch,
  type SetStateAction,
} from "react";
import { SC_NUM_INPUT } from "../shared/scenario-styles";

type NumberInputProps = {
  id: string;
  value: number;
  ariaLabel: string | undefined;
  className: string | undefined;
  problem: string | null;
  report: (next: string | null) => void;
  lastOwnRef: RefObject<number>;
  commit: (next: number) => void;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  editing: boolean;
  setEditing: Dispatch<SetStateAction<boolean>>;
  scalarSpec: ScenarioInputDoc;
  beforeRef: RefObject<number>;
  cancelledRef: RefObject<boolean>;
};

function NumberInput({
  id,
  value,
  ariaLabel,
  className,
  problem,
  report,
  lastOwnRef,
  commit,
  draft,
  setDraft,
  editing,
  setEditing,
  scalarSpec,
  beforeRef,
  cancelledRef,
}: NumberInputProps) {
  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      className={cn(SC_NUM_INPUT, problem && "!border-[var(--destructive)]", className)}
      aria-label={ariaLabel}
      aria-invalid={Boolean(problem)}
      value={editing ? draft : String(value)}
      onFocus={() => {
        cancelledRef.current = false;
        beforeRef.current = value;
        lastOwnRef.current = value;
        setEditing(true);
        setDraft(String(value));
        report(null);
      }}
      onChange={(e) => {
        const txt = e.target.value;
        setDraft(txt);
        const parsed = readValue(scalarSpec, txt);
        if ("problem" in parsed) {
          report(parsed.problem);
          commit(beforeRef.current);
          return;
        }
        report(null);
        commit(parsed.value as number);
      }}
      onBlur={() => {
        setEditing(false);
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        const parsed = readValue(scalarSpec, draft);
        if ("problem" in parsed) {
          report(parsed.problem);
          setDraft(String(beforeRef.current));
          commit(beforeRef.current);
          return;
        }
        report(null);
        const committed = parsed.value as number;
        setDraft(String(committed));
        commit(committed);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") {
          e.preventDefault();
          cancelledRef.current = true;
          setEditing(false);
          setDraft(String(beforeRef.current));
          report(null);
          commit(beforeRef.current);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function NumberField({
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
  value: number;
  ariaLabel?: string;
  className?: string;
  onChange: (next: number) => void;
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
    (next: number) => {
      if (lastOwnRef.current === next && value === next) return;
      lastOwnRef.current = next;
      onChange(next);
    },
    [onChange, value],
  );
  const [draft, setDraft] = useState(() => String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (value !== lastOwnRef.current) {
      lastOwnRef.current = value;
      if (!editing) setDraft(String(value));
      report(null);
    }
  }, [value, editing, report]);
  const scalarSpec = useMemo(() => ({ ...input, per_period: false }), [input]);
  const beforeRef = useRef(value);
  const cancelledRef = useRef(false);
  return (
    <NumberInput
      id={id}
      value={value}
      ariaLabel={ariaLabel}
      className={className}
      problem={problem}
      report={report}
      lastOwnRef={lastOwnRef}
      commit={commit}
      draft={draft}
      setDraft={setDraft}
      editing={editing}
      setEditing={setEditing}
      scalarSpec={scalarSpec}
      beforeRef={beforeRef}
      cancelledRef={cancelledRef}
    />
  );
}
