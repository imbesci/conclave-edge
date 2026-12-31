import type { AppRoute } from "@/lib/navigation/route-types";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type LibraryCalculatorDetail, type CalculatorTestCase } from "@/lib/calculators/library-types";
import { scenariosApi } from "@/lib/calculators/scenarios-api";
import { type ScenarioDocument } from "@/lib/calculators/scenario-types";
import { type Dispatch, type SetStateAction, type RefObject, useCallback } from "react";
import { toast } from "sonner";
import { toSlug } from "../model/item-names";
import { signature } from "./calculator-draft-helpers";
import type { BuilderMode, Details, Work } from "./calculator-draft-types";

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
export function useCalculatorSaves({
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
