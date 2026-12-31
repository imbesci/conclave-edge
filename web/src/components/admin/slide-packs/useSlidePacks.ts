import type { Space } from "@/lib/api";
import {
  type SlidePacksListResponse,
  type SlidePackScope,
  type SlidePack,
  slidePacksApi,
} from "@/lib/files/slide-packs";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useState, useMemo } from "react";

type UseSlidePacksOptions = {
  spaces: Space[];
  res: SlidePacksListResponse | null;
  setRes: Dispatch<SetStateAction<SlidePacksListResponse | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setScope: Dispatch<SetStateAction<SlidePackScope>>;
  setDivisionId: Dispatch<SetStateAction<string>>;
  setGroupId: Dispatch<SetStateAction<string>>;
};
export function useSlidePacks({
  spaces,
  res,
  setRes,
  setLoading,
  setError,
  setScope,
  setDivisionId,
  setGroupId,
}: UseSlidePacksOptions): {
  load: () => Promise<void>;
  packs: SlidePack[];
  scopeFilter: "all" | SlidePackScope;
  setScopeFilter: Dispatch<SetStateAction<"all" | SlidePackScope>>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  filtered: SlidePack[];
  counts: { all: number; global: number; division: number; group: number; space: number };
  canCreate: boolean;
} {
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await slidePacksApi.list();
      setRes(data);
      if (!data.can_manage_global) {
        if (data.manageable_divisions.length) {
          setScope("division");
          setDivisionId((cur) => cur || data.manageable_divisions[0]!.division_id);
        } else if (data.manageable_groups.length) {
          setScope("group");
          setGroupId((cur) => cur || data.manageable_groups[0]!.group_id);
        } else {
          setScope("space");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load corporate slide packs.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);
  const packs = res?.slide_packs ?? [];
  const [scopeFilter, setScopeFilter] = useState<"all" | SlidePackScope>("all");
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return packs.filter((p) => {
      if (scopeFilter !== "all" && p.scope !== scopeFilter) return false;
      if (!q) return true;
      const hay =
        `${p.name} ${p.slug} ${p.scope_label} ${p.when_to_use} ${p.description} ${p.icon_categories.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [packs, scopeFilter, query]);
  const counts = useMemo(
    () => ({
      all: packs.length,
      global: packs.filter((p) => p.scope === "global").length,
      division: packs.filter((p) => p.scope === "division").length,
      group: packs.filter((p) => p.scope === "group").length,
      space: packs.filter((p) => p.scope === "space").length,
    }),
    [packs],
  );
  const canCreate = Boolean(
    res?.can_manage_global ||
    (res?.manageable_divisions.length ?? 0) > 0 ||
    (res?.manageable_groups.length ?? 0) > 0 ||
    spaces.length > 0,
  );
  return { load, packs, scopeFilter, setScopeFilter, query, setQuery, filtered, counts, canCreate };
}
