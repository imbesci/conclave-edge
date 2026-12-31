import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { AppRoute } from "@/lib/navigation/route-types";
import { type Values } from "@/lib/calculators/engine/engine-types";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type CalculatorValidateResult, type LibraryCalculatorDetail } from "@/lib/calculators/library-types";
import { scenariosApi } from "@/lib/calculators/scenarios-api";

import { starterDocument } from "../model/starter-document";
import { followingNames } from "../model/named-items";
import { placeIssues } from "../model/place-issues";
import { toSlug } from "../model/item-names";
import { type Draft } from "../model/model-types";
import type { Details, Work, BuilderMode } from "./calculator-draft-types";
import { detailsOf, signature } from "./calculator-draft-helpers";
import { useCalculatorResults } from "./useCalculatorResults";
import { useCalculatorEdits } from "./useCalculatorEdits";
import { useCalculatorSaves } from "./useCalculatorSaves";

export type BuilderSource = { calcId?: string; scenarioId?: string; fromCalcId?: string };
type Loaded = Draft & { details: Details; calc: LibraryCalculatorDetail | null; roomVersion: number | null };

const NO_DETAILS: Details = {
  slug: "",
  category: "Custom",
  tags: "",
  whenToUse: "",
  agentDiscoverable: false,
};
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

function useDraftDocument(source: BuilderSource) {
  const { scenarioId } = source;
  const [calc, setCalc] = useState<LibraryCalculatorDetail | null>(null);
  const mode: BuilderMode = scenarioId
    ? "room"
    : calc?.scope === "personal"
      ? "personal"
      : calc
        ? "copy"
        : "new";
  const [work, setWork] = useState<Work>(() => ({ doc: starterDocument(), tests: [], following: new Set() }));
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
  return {
    calc,
    setCalc,
    mode,
    work,
    setWork,
    setSavedSig,
    details,
    setDetails,
    isDirty,
    dirty,
    saving,
    setSaving,
    slugTouched,
    roomVersion,
    loadedCalc,
    adopt,
    savesRunning,
    loading,
    setLoading,
    failed,
    setFailed,
    validation,
    setValidation,
    lastValid,
    setLastValid,
    tryValues,
    setTryValues,
    opened,
  };
}

function useDraftLoading(source: BuilderSource) {
  const draftDocument = useDraftDocument(source);
  const {
    work,
    setWork,
    setSavedSig,
    dirty,
    setSaving,
    loadedCalc,
    adopt,
    savesRunning,
    loading,
    setLoading,
    failed,
    setFailed,
    validation,
    setValidation,
    lastValid,
    setLastValid,
    tryValues,
    setTryValues,
    opened,
  } = draftDocument;
  const { calcId, scenarioId, fromCalcId } = source;
  const { doc, tests } = work;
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
  const calculatorResults = useCalculatorResults({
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
  return { draftDocument, scenarioId, calculatorResults, notes, reads, perPeriod };
}

export function useCalculatorDraft(
  source: BuilderSource,
  navigate: (route: AppRoute, replace?: boolean) => void,
) {
  const { draftDocument, scenarioId, calculatorResults, notes, reads, perPeriod } = useDraftLoading(source);
  const {
    calc,
    setCalc,
    mode,
    work,
    setWork,
    setSavedSig,
    details,
    setDetails,
    isDirty,
    dirty,
    saving,
    setSaving,
    slugTouched,
    roomVersion,
    loadedCalc,
    savesRunning,
    loading,
    failed,
    validation,
    tryValues,
    setTryValues,
    opened,
  } = draftDocument;
  const { doc, tests } = work;
  const { validating, engine, results, valueOf, failureOf, issues } = calculatorResults;
  const change = useCallback((fn: (draft: Draft) => Draft) => setWork((w) => ({ ...w, ...fn(w) })), []);
  const { changeDoc, changeTests, replaceDoc, setTitle, patchDetails, add, settleName, rename, stored } =
    useCalculatorEdits({
      setCalc,
      work,
      setWork,
      doc,
      setDetails,
      setSavedSig,
      loadedCalc,
      slugTouched,
    });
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
