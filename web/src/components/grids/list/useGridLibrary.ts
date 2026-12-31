import { gridsApi } from "@/lib/grids/grids-api";
import { type GridSummary, type QuestionSet } from "@/lib/grids/grid-types";
import { type Dispatch, type SetStateAction, useState, useCallback, useEffect } from "react";

export function useGridLibrary(
  setGrids: Dispatch<SetStateAction<GridSummary[]>>,
  setSets: Dispatch<SetStateAction<QuestionSet[]>>,
) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [gList, sList] = await Promise.all([gridsApi.listGrids(), gridsApi.listQuestionSets()]);
      setGrids(gList);
      setSets(sList);
    } catch (err) {
      setError((err as Error).message || "Could not load data rooms.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadAll();
  }, [loadAll]);
  return { loading, error, loadAll };
}
