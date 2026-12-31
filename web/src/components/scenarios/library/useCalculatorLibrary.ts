import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type LibraryListResponse, type CalculatorPromotion } from "@/lib/calculators/library-types";
import { scenariosApi } from "@/lib/calculators/scenarios-api";
import { type ScenarioSummary } from "@/lib/calculators/scenario-types";
import { useState, useCallback, useEffect, useMemo } from "react";

export function useCalculatorLibrary() {
  const [library, setLibrary] = useState<LibraryListResponse | null>(null);
  const [items, setItems] = useState<ScenarioSummary[]>([]);
  const [promotions, setPromotions] = useState<CalculatorPromotion[]>([]);
  const [loadingLib, setLoadingLib] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadAll = useCallback(() => {
    setLoadingLib(true);
    setLoadingItems(true);
    setError(null);
    void calculatorLibraryApi
      .list()
      .then(setLibrary)
      .catch((err) => setError((err as Error).message || "Could not load calculator library."))
      .finally(() => setLoadingLib(false));
    void scenariosApi
      .listAll()
      .then(setItems)
      .catch((err) => setError((err as Error).message || "Could not load room calculators."))
      .finally(() => setLoadingItems(false));
    void calculatorLibraryApi
      .listPromotions()
      .then(setPromotions)
      .catch(() => setPromotions([]));
  }, []);
  useEffect(() => {
    loadAll();
  }, [loadAll]);
  const personalCalcs = useMemo(
    () => (library?.calculators ?? []).filter((c) => c.scope === "personal"),
    [library],
  );
  const sharedCalcs = useMemo(
    () => (library?.calculators ?? []).filter((c) => c.scope !== "personal"),
    [library],
  );
  return { library, items, promotions, loadingLib, loadingItems, error, loadAll, personalCalcs, sharedCalcs };
}
