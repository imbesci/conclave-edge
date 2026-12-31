import { formatInput, formatValue } from "@/lib/calculators/engine/format-values";
import { Failure } from "@/lib/calculators/engine/failure";
import { Engine } from "@/lib/calculators/engine/engine";
import type { Value, Values } from "@/lib/calculators/engine/engine-types";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type CalculatorTestCase, type CalculatorValidateResult } from "@/lib/calculators/library-types";
import { type ScenarioDocument } from "@/lib/calculators/scenario-types";
import { registerUnsavedSource } from "@/lib/interface/unsaved-guard";
import {
  type Dispatch,
  type SetStateAction,
  type RefObject,
  useEffect,
  useState,
  useRef,
  useMemo,
  useCallback,
} from "react";
import { placeIssues } from "../model/place-issues";
import { adoptYesNo } from "../model/adopt-yes-no";
import type { Work } from "./calculator-draft-types";

type UseCalculatorResultsOptions = {
  setWork: Dispatch<SetStateAction<Work>>;
  doc: ScenarioDocument;
  tests: CalculatorTestCase[];
  dirty: RefObject<boolean>;
  loading: boolean;
  failed: string;
  validation: CalculatorValidateResult | null;
  setValidation: Dispatch<SetStateAction<CalculatorValidateResult | null>>;
  lastValid: CalculatorValidateResult | null;
  setLastValid: Dispatch<SetStateAction<CalculatorValidateResult | null>>;
  tryValues: Values;
  setTryValues: Dispatch<SetStateAction<Values>>;
  opened: RefObject<number>;
};
type UseServerValidationOptions = {
  setWork: Dispatch<SetStateAction<Work>>;
  doc: ScenarioDocument;
  tests: CalculatorTestCase[];
  loading: boolean;
  failed: string;
  setValidation: Dispatch<SetStateAction<CalculatorValidateResult | null>>;
  lastValid: CalculatorValidateResult | null;
  setLastValid: Dispatch<SetStateAction<CalculatorValidateResult | null>>;
  tryValues: Values;
  setTryValues: Dispatch<SetStateAction<Values>>;
};

function useServerValidation({
  setWork,
  doc,
  tests,
  loading,
  failed,
  setValidation,
  lastValid,
  setLastValid,
  tryValues,
  setTryValues,
}: UseServerValidationOptions) {
  const [validating, setValidating] = useState(false);
  const validateSeq = useRef(0);
  useEffect(() => {
    if (loading || failed) return;
    const seq = ++validateSeq.current;
    setValidating(true);
    const timer = window.setTimeout(() => {
      calculatorLibraryApi
        .validate(doc, tests)
        .then((res) => {
          if (validateSeq.current !== seq) return;
          setValidation(res);
          if (!res.valid) return;
          setLastValid(res);
          const checked = res.document;
          if (checked) setWork((w) => (w.doc === doc ? { ...w, ...adoptYesNo(w, checked) } : w));
        })
        .catch(() => undefined)
        .finally(() => validateSeq.current === seq && setValidating(false));
    }, 320);
    return () => window.clearTimeout(timer);
  }, [doc, tests, loading, failed]);
  useEffect(() => {
    setTryValues((prev) =>
      Object.fromEntries(
        doc.inputs
          .filter((i) => i.name in prev && !i.per_period && typeof prev[i.name] === typeof i.default)
          .filter((i) => i.type !== "choice" || i.options?.includes(String(prev[i.name])))
          .map((i) => [i.name, prev[i.name]!]),
      ),
    );
  }, [doc.inputs]);
  const engine = useMemo(() => {
    if (!lastValid?.document || !lastValid.order) return null;
    try {
      return new Engine(lastValid.document, lastValid.order);
    } catch {
      return null;
    }
  }, [lastValid]);
  const run = useMemo(() => {
    if (!engine) return null;
    const known = Object.fromEntries(Object.entries(tryValues).filter(([name]) => name in engine.inputs));
    try {
      return engine.run(known);
    } catch {
      return null;
    }
  }, [engine, tryValues]);
  const results = useMemo(() => (engine && run ? engine.results(run) : []), [engine, run]);
  const valueOf = useCallback(
    (name: string): string | undefined => {
      const input = doc.inputs.find((i) => i.name === name);
      if (input) return formatInput(input, tryValues[name] ?? input.default);
      const step = engine?.formulas[name];
      const value = run?.values[name];
      if (!step || value === undefined) return undefined;
      const write = (v: Value | null) => formatValue(v, step.format, step.unit, step.decimals);
      if (!Array.isArray(value)) return write(value);
      return value.length > 1
        ? `${write(value[0]!)} … ${write(value[value.length - 1]!)}`
        : write(value[0] ?? null);
    },
    [doc.inputs, engine, run, tryValues],
  );
  const failureOf = useCallback(
    (name: string): string | undefined => {
      const value = run?.values[name];
      const first = Array.isArray(value) ? value.find((v) => v instanceof Failure) : value;
      return first instanceof Failure ? first.reason : undefined;
    },
    [run],
  );
  return { validating, engine, results, valueOf, failureOf };
}

export function useCalculatorResults({
  setWork,
  doc,
  tests,
  dirty,
  loading,
  failed,
  validation,
  setValidation,
  lastValid,
  setLastValid,
  tryValues,
  setTryValues,
  opened,
}: UseCalculatorResultsOptions) {
  useEffect(
    () => () => {
      opened.current += 1;
    },
    [],
  );
  useEffect(
    () =>
      registerUnsavedSource(() => (dirty.current ? "This calculator has changes that are not saved." : null)),
    [],
  );
  const { validating, engine, results, valueOf, failureOf } = useServerValidation({
    setWork,
    doc,
    tests,
    loading,
    failed,
    setValidation,
    lastValid,
    setLastValid,
    tryValues,
    setTryValues,
  });
  const issues = useMemo(
    () => placeIssues(validation?.valid === false ? validation.problems : [], doc),
    [validation, doc],
  );
  return { validating, engine, results, valueOf, failureOf, issues };
}
