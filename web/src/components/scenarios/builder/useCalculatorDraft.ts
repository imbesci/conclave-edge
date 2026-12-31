import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import type { AppRoute } from "@/lib/router";
import { Engine, Failure, formatInput, formatValue, type Value, type Values } from "@/lib/scenario-engine";
import {
  calculatorLibraryApi,
  scenariosApi,
  type CalculatorTestCase,
  type CalculatorValidateResult,
  type LibraryCalculatorDetail,
  type ScenarioDocument,
} from "@/lib/scenarios";
import { registerUnsavedSource } from "@/lib/unsaved-guard";

import {
  addInput,
  addStep,
  addTable,
  adoptYesNo,
  followingNames,
  itemAt,
  nameFromLabel,
  placeIssues,
  renameItem,
  starterDocument,
  toSlug,
  type Draft,
  type ItemKind,
  type ItemRef,
} from "./model";

export type BuilderSource = { calcId?: string; scenarioId?: string; fromCalcId?: string };
export type BuilderMode = "new" | "personal" | "copy" | "room";
export type Details = {
  slug: string;
  category: string;
  tags: string;
  whenToUse: string;
  agentDiscoverable: boolean;
};

type Work = Draft & { following: ReadonlySet<string> };
type Loaded = Draft & { details: Details; calc: LibraryCalculatorDetail | null; roomVersion: number | null };

const NO_DETAILS: Details = {
  slug: "",
  category: "Custom",
  tags: "",
  whenToUse: "",
  agentDiscoverable: false,
};
const signature = (draft: Draft, details: Details) => JSON.stringify([draft.doc, draft.tests, details]);
const detailsOf = (calc: LibraryCalculatorDetail, own: boolean): Details => ({
  slug: own ? calc.slug : toSlug(`${calc.title} custom`),
  category: calc.category || "Custom",
  tags: (calc.tags || []).join(", "),
  whenToUse: calc.when_to_use || "",
  agentDiscoverable: own ? calc.agent_discoverable : false,
});

async function load({ calcId, scenarioId, fromCalcId }: BuilderSource): Promise<Loaded> {
  if (calcId) {
    const calc = await calculatorLibraryApi.get(calcId);
    return {
      doc: calc.document,
      tests: calc.test_cases || [],
      details: detailsOf(calc, calc.scope === "personal"),
      calc,
      roomVersion: null,
    };
  }
  if (scenarioId) {
    const room = await scenariosApi.get(scenarioId);
    return {
      doc: room.document,
      tests: [],
      details: { ...NO_DETAILS, slug: toSlug(room.document.title) },
      calc: null,
      roomVersion: room.version,
    };
  }
  if (fromCalcId) {
    const from = await calculatorLibraryApi.get(fromCalcId);
    const doc = { ...from.document, title: `${from.document.title} (Custom)` };
    return {
      doc,
      tests: from.test_cases || [],
      details: { ...detailsOf(from, false), slug: toSlug(doc.title) },
      calc: null,
      roomVersion: null,
    };
  }
  const doc = starterDocument();
  return {
    doc,
    tests: [],
    details: { ...NO_DETAILS, slug: toSlug(doc.title) },
    calc: null,
    roomVersion: null,
  };
}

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

function useCalculatorResults({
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
  const issues = useMemo(
    () => placeIssues(validation?.valid === false ? validation.problems : [], doc),
    [validation, doc],
  );
  return { validating, engine, results, valueOf, failureOf, issues };
}

type UseCalculatorEditsOptions = {
  setCalc: Dispatch<SetStateAction<LibraryCalculatorDetail | null>>;
  work: Work;
  setWork: Dispatch<SetStateAction<Work>>;
  doc: ScenarioDocument;
  setDetails: Dispatch<SetStateAction<Details>>;
  setSavedSig: Dispatch<SetStateAction<string>>;
  loadedCalc: RefObject<string>;
  slugTouched: RefObject<boolean>;
};

function useCalculatorEdits({
  setCalc,
  work,
  setWork,
  doc,
  setDetails,
  setSavedSig,
  loadedCalc,
  slugTouched,
}: UseCalculatorEditsOptions) {
  const changeDoc = useCallback(
    (fn: (doc: ScenarioDocument) => ScenarioDocument) => setWork((w) => ({ ...w, doc: fn(w.doc) })),
    [],
  );
  const changeTests = useCallback(
    (fn: (tests: CalculatorTestCase[]) => CalculatorTestCase[]) =>
      setWork((w) => ({ ...w, tests: fn(w.tests) })),
    [],
  );
  const replaceDoc = useCallback(
    (next: ScenarioDocument) => setWork((w) => ({ ...w, doc: next, following: new Set() })),
    [],
  );
  const setTitle = useCallback(
    (title: string) => {
      changeDoc((d) => ({ ...d, title }));
      if (!slugTouched.current) setDetails((d) => ({ ...d, slug: toSlug(title) }));
    },
    [changeDoc],
  );
  const patchDetails = useCallback((patch: Partial<Details>) => {
    if (patch.slug !== undefined) slugTouched.current = true;
    setDetails((d) => ({ ...d, ...patch }));
  }, []);
  const add = (kind: ItemKind): ItemRef => {
    const added = (kind === "input" ? addInput : kind === "table" ? addTable : addStep)(doc);
    const name = itemAt(added.doc, added.ref)!.name;
    setWork((w) => ({ ...w, doc: added.doc, following: new Set([...w.following, name]) }));
    return added.ref;
  };
  const settleName = useCallback((ref: ItemRef) => {
    setWork((w) => {
      const before = itemAt(w.doc, ref)?.name ?? "";
      if (!w.following.has(before)) return w;
      const next = nameFromLabel(w, ref);
      const after = itemAt(next.doc, ref)?.name ?? "";
      if (after === before) return w;
      return { ...next, following: new Set([...w.following].map((n) => (n === before ? after : n))) };
    });
  }, []);
  const rename = useCallback((ref: ItemRef, name: string) => {
    setWork((w) => {
      const before = itemAt(w.doc, ref)?.name ?? "";
      return {
        ...renameItem(w, before, name),
        following: new Set([...w.following].filter((n) => n !== before)),
      };
    });
  }, []);
  const stored = (saved: LibraryCalculatorDetail) => {
    const sent = work;
    const next = { doc: saved.document, tests: saved.test_cases || [] };
    loadedCalc.current = saved.calc_id;
    slugTouched.current = true;
    setCalc(saved);
    setDetails(detailsOf(saved, true));
    setSavedSig(signature(next, detailsOf(saved, true)));
    setWork((w) =>
      w.doc === sent.doc && w.tests === sent.tests
        ? { ...next, following: new Set() }
        : { ...w, following: new Set() },
    );
  };
  return { changeDoc, changeTests, replaceDoc, setTitle, patchDetails, add, settleName, rename, stored };
}

type UseSavePersonalOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  calc: LibraryCalculatorDetail | null;
  mode: BuilderMode;
  doc: ScenarioDocument;
  tests: CalculatorTestCase[];
  details: Details;
  saving: boolean;
  setSaving: Dispatch<SetStateAction<boolean>>;
  dirty: RefObject<boolean>;
  opened: RefObject<number>;
  savesRunning: RefObject<Map<string, Promise<unknown>>>;
  stored: (saved: LibraryCalculatorDetail) => void;
};

function useSavePersonal({
  navigate,
  calc,
  mode,
  doc,
  tests,
  details,
  saving,
  setSaving,
  dirty,
  opened,
  savesRunning,
  stored,
}: UseSavePersonalOptions) {
  const savePersonal = async (note: string) => {
    if (saving) return;
    const here = opened.current;
    setSaving(true);
    try {
      const shared = {
        document: doc,
        test_cases: tests,
        when_to_use: details.whenToUse.trim(),
        category: details.category.trim() || "Custom",
        tags: details.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        agent_discoverable: details.agentDiscoverable,
      };
      if (mode === "personal" && calc) {
        const running = calculatorLibraryApi.saveVersion(calc.calc_id, {
          ...shared,
          slug: details.slug.trim() || calc.slug,
          change_note: note.trim() || "Updated model",
        });
        savesRunning.current.set(calc.calc_id, running);
        const saved = await running.finally(() => {
          if (savesRunning.current.get(calc.calc_id) === running) savesRunning.current.delete(calc.calc_id);
        });
        if (opened.current === here) stored(saved);
        toast.success(`Saved “${saved.title}” as version ${saved.active_version}`);
        return;
      }
      const created = await calculatorLibraryApi.create({
        ...shared,
        slug: details.slug.trim() || toSlug(doc.title),
        title: doc.title,
        description: doc.description || "",
        change_note:
          note.trim() || (mode === "copy" && calc ? `Copied from ${calc.slug}` : "Initial version"),
      });
      toast.success(`Saved “${created.title}” to your calculators`);
      if (opened.current !== here) return;
      stored(created);
      dirty.current = false;
      navigate({ view: "calculator-builder", calcId: created.calc_id }, true);
    } catch (err) {
      toast.error((err as Error).message || "Could not save the calculator.");
    } finally {
      if (opened.current === here) setSaving(false);
    }
  };
  return savePersonal;
}

type UseCalculatorSavesOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  scenarioId: string | undefined;
  calc: LibraryCalculatorDetail | null;
  setCalc: Dispatch<SetStateAction<LibraryCalculatorDetail | null>>;
  mode: BuilderMode;
  work: Work;
  doc: ScenarioDocument;
  tests: CalculatorTestCase[];
  setSavedSig: Dispatch<SetStateAction<string>>;
  details: Details;
  dirty: RefObject<boolean>;
  saving: boolean;
  setSaving: Dispatch<SetStateAction<boolean>>;
  roomVersion: number | null;
  savesRunning: RefObject<Map<string, Promise<unknown>>>;
  opened: RefObject<number>;
  stored: (saved: LibraryCalculatorDetail) => void;
};

function useCalculatorSaves({
  navigate,
  scenarioId,
  calc,
  setCalc,
  mode,
  work,
  doc,
  tests,
  setSavedSig,
  details,
  dirty,
  saving,
  setSaving,
  roomVersion,
  savesRunning,
  opened,
  stored,
}: UseCalculatorSavesOptions) {
  const savePersonal = useSavePersonal({
    navigate,
    calc,
    mode,
    doc,
    tests,
    details,
    saving,
    setSaving,
    dirty,
    opened,
    savesRunning,
    stored,
  });
  const saveRoom = async (note: string) => {
    if (!scenarioId || saving) return;
    const here = opened.current;
    setSaving(true);
    try {
      const saved = await scenariosApi.saveVersion(scenarioId, {
        document: doc,
        note: note.trim() || "Updated calculator model",
        ...(roomVersion ? { base_version: roomVersion } : {}),
      });
      toast.success(`Saved version ${saved.version} to the room`);
      if (opened.current !== here) return;
      dirty.current = false;
      setSavedSig(signature(work, details));
      navigate({ view: "scenario", scenarioId: saved.scenario_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not save this version.");
    } finally {
      if (opened.current === here) setSaving(false);
    }
  };
  const refreshCalc = useCallback(() => {
    if (!calc) return;
    void calculatorLibraryApi
      .get(calc.calc_id)
      .then((fresh) => setCalc((shown) => (shown?.calc_id === fresh.calc_id ? fresh : shown)))
      .catch(() => undefined);
  }, [calc]);
  return { savePersonal, saveRoom, refreshCalc };
}

export function useCalculatorDraft(
  source: BuilderSource,
  navigate: (route: AppRoute, replace?: boolean) => void,
) {
  const { calcId, scenarioId, fromCalcId } = source;
  const [calc, setCalc] = useState<LibraryCalculatorDetail | null>(null);
  const mode: BuilderMode = scenarioId
    ? "room"
    : calc?.scope === "personal"
      ? "personal"
      : calc
        ? "copy"
        : "new";
  const [work, setWork] = useState<Work>(() => ({ doc: starterDocument(), tests: [], following: new Set() }));
  const { doc, tests } = work;
  const [savedSig, setSavedSig] = useState("");
  const [details, setDetails] = useState<Details>(NO_DETAILS);
  const isDirty = Boolean(savedSig) && signature(work, details) !== savedSig;
  const dirty = useRef(false);
  const [saving, setSaving] = useState(false);
  dirty.current = isDirty && !saving;
  const slugTouched = useRef(false);
  const [roomVersion, setRoomVersion] = useState<number | null>(null);
  const loadedCalc = useRef("");
  const adopt = useCallback((next: Loaded, fresh: boolean) => {
    setWork({ doc: next.doc, tests: next.tests, following: fresh ? followingNames(next.doc) : new Set() });
    loadedCalc.current = next.calc?.calc_id ?? "";
    setDetails(next.details);
    setCalc(next.calc);
    setRoomVersion(next.roomVersion);
    setSavedSig(signature(next, next.details));
    slugTouched.current = next.calc?.scope === "personal";
  }, []);
  const savesRunning = useRef(new Map<string, Promise<unknown>>());
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState("");
  const [validation, setValidation] = useState<CalculatorValidateResult | null>(null);
  const [lastValid, setLastValid] = useState<CalculatorValidateResult | null>(null);
  const [tryValues, setTryValues] = useState<Values>({});
  const opened = useRef(0);
  useEffect(() => {
    if (calcId && loadedCalc.current === calcId) return;
    let alive = true;
    loadedCalc.current = "";
    opened.current += 1;
    setSaving(false);
    setSavedSig("");
    setLoading(true);
    setFailed("");
    setValidation(null);
    setLastValid(null);
    setTryValues({});
    const saveEnds = (calcId && savesRunning.current.get(calcId)) || Promise.resolve();
    saveEnds
      .catch(() => undefined)
      .then(() => load({ calcId, scenarioId, fromCalcId }))
      .then((next) => alive && adopt(next, !calcId && !scenarioId && !fromCalcId))
      .catch((err) => alive && setFailed((err as Error).message || "Could not load the calculator."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [calcId, scenarioId, fromCalcId, adopt]);
  const { validating, engine, results, valueOf, failureOf, issues } = useCalculatorResults({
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
  });
  const notes = useMemo(() => placeIssues(validation?.warnings ?? [], doc), [validation, doc]);
  const reads = useMemo(
    () => new Map((validation?.working ?? lastValid?.working ?? []).map((w) => [w.name, w.plain])),
    [validation, lastValid],
  );
  const perPeriod = useMemo(
    () => new Set(validation?.per_period ?? lastValid?.per_period ?? []),
    [validation, lastValid],
  );
  const change = useCallback((fn: (draft: Draft) => Draft) => setWork((w) => ({ ...w, ...fn(w) })), []);
  const { changeDoc, changeTests, replaceDoc, setTitle, patchDetails, add, settleName, rename, stored } =
    useCalculatorEdits({ setCalc, work, setWork, doc, setDetails, setSavedSig, loadedCalc, slugTouched });
  const { savePersonal, saveRoom, refreshCalc } = useCalculatorSaves({
    navigate,
    scenarioId,
    calc,
    setCalc,
    mode,
    work,
    doc,
    tests,
    setSavedSig,
    details,
    dirty,
    saving,
    setSaving,
    roomVersion,
    savesRunning,
    opened,
    stored,
  });
  return {
    loading,
    failed,
    saving,
    mode,
    calc,
    isDirty,
    doc,
    tests,
    details,
    validation,
    validating,
    issues,
    notes,
    reads,
    perPeriod,
    engine,
    results,
    valueOf,
    failureOf,
    tryValues,
    setTryValues,
    change,
    changeDoc,
    changeTests,
    replaceDoc,
    setTitle,
    patchDetails,
    add,
    settleName,
    rename,
    savePersonal,
    saveRoom,
    refreshCalc,
  };
}

export type CalculatorDraft = ReturnType<typeof useCalculatorDraft>;
