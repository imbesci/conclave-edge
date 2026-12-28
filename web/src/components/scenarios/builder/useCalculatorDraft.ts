import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  addInput, addStep, addTable, adoptYesNo, followingNames, itemAt, nameFromLabel, placeIssues, renameItem, starterDocument, toSlug,
  type Draft, type ItemKind, type ItemRef,
} from "./model";

export type BuilderSource = { calcId?: string; scenarioId?: string; fromCalcId?: string };
/** Where a save goes: a new personal calculator, the next version of one, a copy of a shared one, or a room's model. */
export type BuilderMode = "new" | "personal" | "copy" | "room";
export type Details = { slug: string; category: string; tags: string; whenToUse: string; agentDiscoverable: boolean };

/** The draft, with the names that are still made from their labels. A name someone typed, or a saved one, is left alone. */
type Work = Draft & { following: ReadonlySet<string> };
type Loaded = Draft & { details: Details; calc: LibraryCalculatorDetail | null; roomVersion: number | null };

const NO_DETAILS: Details = { slug: "", category: "Custom", tags: "", whenToUse: "", agentDiscoverable: false };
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
    return { doc: calc.document, tests: calc.test_cases || [], details: detailsOf(calc, calc.scope === "personal"), calc, roomVersion: null };
  }
  if (scenarioId) {
    const room = await scenariosApi.get(scenarioId);
    return { doc: room.document, tests: [], details: { ...NO_DETAILS, slug: toSlug(room.document.title) }, calc: null, roomVersion: room.version };
  }
  if (fromCalcId) {
    const from = await calculatorLibraryApi.get(fromCalcId);
    const doc = { ...from.document, title: `${from.document.title} (Custom)` };
    return { doc, tests: from.test_cases || [], details: { ...detailsOf(from, false), slug: toSlug(doc.title) }, calc: null, roomVersion: null };
  }
  const doc = starterDocument();
  return { doc, tests: [], details: { ...NO_DETAILS, slug: toSlug(doc.title) }, calc: null, roomVersion: null };
}

/** Everything the builder's screens share: the calculator being edited, what the server says about it, and saving. */
export function useCalculatorDraft(source: BuilderSource, navigate: (route: AppRoute, replace?: boolean) => void) {
  const { calcId, scenarioId, fromCalcId } = source;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState("");
  const [work, setWork] = useState<Work>(() => ({ doc: starterDocument(), tests: [], following: new Set() }));
  const [details, setDetails] = useState<Details>(NO_DETAILS);
  const [calc, setCalc] = useState<LibraryCalculatorDetail | null>(null);
  const [roomVersion, setRoomVersion] = useState<number | null>(null);
  const [savedSig, setSavedSig] = useState("");
  const [validation, setValidation] = useState<CalculatorValidateResult | null>(null);
  const [lastValid, setLastValid] = useState<CalculatorValidateResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [tryValues, setTryValues] = useState<Values>({});
  const loadedCalc = useRef("");
  // Counts what has been opened here, so a save that answers late can tell the reader has gone to something else.
  const opened = useRef(0);
  const savesRunning = useRef(new Map<string, Promise<unknown>>());
  const slugTouched = useRef(false);
  const validateSeq = useRef(0);
  const dirty = useRef(false);

  const mode: BuilderMode = scenarioId ? "room" : calc?.scope === "personal" ? "personal" : calc ? "copy" : "new";
  const { doc, tests } = work;
  const isDirty = Boolean(savedSig) && signature(work, details) !== savedSig;
  dirty.current = isDirty && !saving;

  /** Take a loaded or just-saved calculator as the one on screen. `fresh` is one nobody has stored yet. */
  const adopt = useCallback((next: Loaded, fresh: boolean) => {
    setWork({ doc: next.doc, tests: next.tests, following: fresh ? followingNames(next.doc) : new Set() });
    loadedCalc.current = next.calc?.calc_id ?? "";
    setDetails(next.details);
    setCalc(next.calc);
    setRoomVersion(next.roomVersion);
    setSavedSig(signature(next, next.details));
    // The short name follows the title until it is typed, or until the calculator is stored under it.
    slugTouched.current = next.calc?.scope === "personal";
  }, []);

  useEffect(() => {
    if (calcId && loadedCalc.current === calcId) return; // just saved here: what is on screen is what was stored
    let alive = true;
    loadedCalc.current = "";
    opened.current += 1;
    setSaving(false); // a save still running is for the calculator that was on screen before
    setSavedSig("");
    setLoading(true);
    setFailed("");
    setValidation(null);
    setLastValid(null);
    setTryValues({});
    // Coming back to a calculator while it is being saved shows what that save stores, not what came before it.
    const saveEnds = (calcId && savesRunning.current.get(calcId)) || Promise.resolve();
    saveEnds
      .catch(() => undefined)
      .then(() => load({ calcId, scenarioId, fromCalcId }))
      .then((next) => alive && adopt(next, !calcId && !scenarioId && !fromCalcId))
      .catch((err) => alive && setFailed((err as Error).message || "Could not load the calculator."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [calcId, scenarioId, fromCalcId, adopt]);

  useEffect(() => () => { opened.current += 1; }, []);

  useEffect(() => registerUnsavedSource(() => (dirty.current ? "This calculator has changes that are not saved." : null)), []);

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
    // A value being tried is dropped when its input goes, or becomes another kind of thing.
    setTryValues((prev) =>
      Object.fromEntries(
        doc.inputs
          .filter((i) => i.name in prev && !i.per_period && typeof prev[i.name] === typeof i.default)
          .filter((i) => i.type !== "choice" || i.options?.includes(String(prev[i.name])))
          .map((i) => [i.name, prev[i.name]!]),
      ),
    );
  }, [doc.inputs]);

  // Values come from the last version the server accepted, so they stay on screen while a formula is half typed.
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

  /** What an input or step currently comes to, written out. */
  const valueOf = useCallback(
    (name: string): string | undefined => {
      const input = doc.inputs.find((i) => i.name === name);
      if (input) return formatInput(input, tryValues[name] ?? input.default);
      const step = engine?.formulas[name];
      const value = run?.values[name];
      if (!step || value === undefined) return undefined;
      const write = (v: Value | null) => formatValue(v, step.format, step.unit, step.decimals);
      if (!Array.isArray(value)) return write(value);
      return value.length > 1 ? `${write(value[0]!)} … ${write(value[value.length - 1]!)}` : write(value[0] ?? null);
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

  const issues = useMemo(() => placeIssues(validation?.valid === false ? validation.problems : [], doc), [validation, doc]);
  const notes = useMemo(() => placeIssues(validation?.warnings ?? [], doc), [validation, doc]);
  const reads = useMemo(() => new Map((validation?.working ?? lastValid?.working ?? []).map((w) => [w.name, w.plain])), [validation, lastValid]);

  const perPeriod = useMemo(() => new Set(validation?.per_period ?? lastValid?.per_period ?? []), [validation, lastValid]);

  const change = useCallback((fn: (draft: Draft) => Draft) => setWork((w) => ({ ...w, ...fn(w) })), []);
  const changeDoc = useCallback((fn: (doc: ScenarioDocument) => ScenarioDocument) => setWork((w) => ({ ...w, doc: fn(w.doc) })), []);
  const changeTests = useCallback(
    (fn: (tests: CalculatorTestCase[]) => CalculatorTestCase[]) => setWork((w) => ({ ...w, tests: fn(w.tests) })),
    [],
  );
  /** Swap in a whole document, such as an imported file. Its names are its own, so none follows its label. */
  const replaceDoc = useCallback((next: ScenarioDocument) => setWork((w) => ({ ...w, doc: next, following: new Set() })), []);

  const setTitle = useCallback((title: string) => {
    changeDoc((d) => ({ ...d, title }));
    if (!slugTouched.current) setDetails((d) => ({ ...d, slug: toSlug(title) }));
  }, [changeDoc]);
  const patchDetails = useCallback((patch: Partial<Details>) => {
    if (patch.slug !== undefined) slugTouched.current = true;
    setDetails((d) => ({ ...d, ...patch }));
  }, []);

  /** Add an input, table or step. Its formula name follows its label until someone types a name. */
  const add = (kind: ItemKind): ItemRef => {
    const added = (kind === "input" ? addInput : kind === "table" ? addTable : addStep)(doc);
    const name = itemAt(added.doc, added.ref)!.name;
    setWork((w) => ({ ...w, doc: added.doc, following: new Set([...w.following, name]) }));
    return added.ref;
  };
  /** Once a label is finished, make the formula name from it again, if the name still follows the label. */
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
      return { ...renameItem(w, before, name), following: new Set([...w.following].filter((n) => n !== before)) };
    });
  }, []);

  /**
   * What the server stored becomes what is on screen, unless something was typed while it was saving: then the
   * typing stays, and still counts as unsaved.
   */
  const stored = (saved: LibraryCalculatorDetail) => {
    const sent = work;
    const next = { doc: saved.document, tests: saved.test_cases || [] };
    loadedCalc.current = saved.calc_id;
    slugTouched.current = true;
    setCalc(saved);
    setDetails(detailsOf(saved, true));
    setSavedSig(signature(next, detailsOf(saved, true)));
    setWork((w) => (w.doc === sent.doc && w.tests === sent.tests ? { ...next, following: new Set() } : { ...w, following: new Set() }));
  };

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
        tags: details.tags.split(",").map((t) => t.trim()).filter(Boolean),
        agent_discoverable: details.agentDiscoverable,
      };
      if (mode === "personal" && calc) {
        const running = calculatorLibraryApi.saveVersion(calc.calc_id, {
          ...shared, slug: details.slug.trim() || calc.slug, change_note: note.trim() || "Updated model",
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
        change_note: note.trim() || (mode === "copy" && calc ? `Copied from ${calc.slug}` : "Initial version"),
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

  return {
    loading, failed, saving, mode, calc, isDirty, doc, tests, details,
    validation, validating, issues, notes, reads, perPeriod, engine, results, valueOf, failureOf,
    tryValues, setTryValues,
    change, changeDoc, changeTests, replaceDoc, setTitle, patchDetails, add, settleName, rename,
    savePersonal, saveRoom, refreshCalc,
  };
}

export type CalculatorDraft = ReturnType<typeof useCalculatorDraft>;
