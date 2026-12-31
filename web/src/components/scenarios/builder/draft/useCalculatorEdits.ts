import type { LibraryCalculatorDetail, CalculatorTestCase } from "@/lib/calculators/library-types";
import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import { type Dispatch, type SetStateAction, type RefObject, useCallback } from "react";
import { addInput, addTable, addStep } from "../model/add-item";
import { nameFromLabel } from "../model/rename-from-label";
import { toSlug } from "../model/item-names";
import { itemAt } from "../model/item-lookup";
import type { ItemKind, ItemRef } from "../model/model-types";
import { renameItem } from "../model/rename-item";
import { detailsOf, signature } from "./calculator-draft-helpers";
import type { Work, Details } from "./calculator-draft-types";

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
export function useCalculatorEdits({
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
