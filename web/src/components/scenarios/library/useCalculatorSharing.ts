import type { Space } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/rooms/default-space";
import type { AppRoute } from "@/lib/navigation/route-types";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type LibraryCalculatorSummary } from "@/lib/calculators/library-types";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useCalculatorLibrary } from "./useCalculatorLibrary";

type UseCalculatorSharingOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  memberSpaces: Space[];
  defaultSpaceId: string;
  calculatorLibrary: ReturnType<typeof useCalculatorLibrary>;
  query: string;
  spaceFilter: string;
};
export function useCalculatorSharing({
  navigate,
  memberSpaces,
  defaultSpaceId,
  calculatorLibrary,
  query,
  spaceFilter,
}: UseCalculatorSharingOptions) {
  const { items, promotions, loadAll } = calculatorLibrary;

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (item) =>
        (spaceFilter === "all" || item.space_id === spaceFilter) &&
        (!q || [item.title, item.description, item.space_name].some((s) => s.toLowerCase().includes(q))),
    );
  }, [items, query, spaceFilter]);
  const pendingPromotionsCount = useMemo(
    () => promotions.filter((p) => p.status === "pending").length,
    [promotions],
  );
  const [openingId, setOpeningId] = useState<string | null>(null);
  const instantiateCalc = async (calc: LibraryCalculatorSummary) => {
    const sid = spaceFilter !== "all" ? spaceFilter : defaultSpaceId || pickDefaultSpace(memberSpaces);
    if (!sid) return void toast.error("Join or create a room first.");
    setOpeningId(calc.calc_id);
    try {
      const created = await calculatorLibraryApi.instantiate(calc.calc_id, {
        space_id: sid,
        post_message: true,
      });
      toast.success(`Opened "${created.title}" in room`);
      navigate({ view: "scenario", scenarioId: created.scenario_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not open calculator.");
    } finally {
      setOpeningId(null);
    }
  };
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [promoteTarget, setPromoteTarget] = useState<{
    calc: LibraryCalculatorSummary;
    kind: "publish" | "update" | "enable_discovery";
  } | null>(null);
  const toggleDiscoverable = async (calc: LibraryCalculatorSummary) => {
    const next = !calc.agent_discoverable;
    if (calc.scope !== "personal" && next) return setPromoteTarget({ calc, kind: "enable_discovery" });
    if (calc.scope !== "personal" && !next) {
      const ok = await confirmDialog({
        title: `Pause agent discovery for "${calc.title}"?`,
        body: "Agents will immediately stop discovering or running this shared calculator. Re-enabling discovery later requires approval.",
        confirm: "Pause discovery",
        danger: true,
      });
      if (!ok) return;
    }
    setTogglingId(calc.calc_id);
    try {
      await calculatorLibraryApi.patch(calc.calc_id, { agent_discoverable: next });
      toast.success(
        next
          ? `"${calc.title}" is now discoverable by agents in your personal chats`
          : `Paused agent discovery for "${calc.title}"`,
      );
      loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not update discoverability.");
    } finally {
      setTogglingId(null);
    }
  };
  return {
    filteredRooms,
    pendingPromotionsCount,
    openingId,
    instantiateCalc,
    togglingId,
    setTogglingId,
    promoteTarget,
    setPromoteTarget,
    toggleDiscoverable,
  };
}
