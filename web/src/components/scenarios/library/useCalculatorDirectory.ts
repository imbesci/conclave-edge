import { useFeature } from "@/lib/account/feature-flags";
import type { Space } from "@/lib/api";
import type { LibraryCalculatorSummary } from "@/lib/calculators/library-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/rooms/default-space";
import { useMemo, useState, useEffect, useCallback } from "react";
import type { DirTab } from "./scenarios-types";
import { useCalculatorActions } from "./useCalculatorActions";
import { useCalculatorLibrary } from "./useCalculatorLibrary";
import { useCalculatorSharing } from "./useCalculatorSharing";

export function useCalculatorDirectory(
  spaces: Space[],
  navigate: (route: AppRoute, replace?: boolean) => void,
  onApprovalsChanged: (() => void) | undefined,
) {
  const canAgentUse = useFeature("calculators");
  const canUserAuthor = useFeature("calculators");
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [defaultSpaceId, setDefaultSpaceId] = useState(() => pickDefaultSpace(memberSpaces));
  useEffect(() => {
    if (!defaultSpaceId && memberSpaces[0]) setDefaultSpaceId(pickDefaultSpace(memberSpaces));
  }, [defaultSpaceId, memberSpaces]);
  const calculatorLibrary = useCalculatorLibrary();
  const { library, items, loadingLib, loadAll, personalCalcs, sharedCalcs } = calculatorLibrary;
  const [tab, setTab] = useState<DirTab>("personal");
  useEffect(() => {
    if (!canUserAuthor && tab === "personal" && !loadingLib && personalCalcs.length === 0) setTab("shared");
  }, [canUserAuthor, tab, loadingLib, personalCalcs.length]);
  const [query, setQuery] = useState("");
  const matchesQuery = useCallback(
    (c: LibraryCalculatorSummary) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return [c.title, c.slug, c.description, c.when_to_use, c.category].some((s) =>
        s.toLowerCase().includes(q),
      );
    },
    [query],
  );
  const filteredPersonal = useMemo(() => personalCalcs.filter(matchesQuery), [personalCalcs, matchesQuery]);
  const filteredShared = useMemo(() => sharedCalcs.filter(matchesQuery), [sharedCalcs, matchesQuery]);
  const [spaceFilter, setSpaceFilter] = useState("all");
  const calculatorSharing = useCalculatorSharing({
    navigate,
    memberSpaces,
    defaultSpaceId,
    calculatorLibrary,
    query,
    spaceFilter,
  });
  const { pendingPromotionsCount, setTogglingId } = calculatorSharing;
  const calculatorActions = useCalculatorActions(navigate, onApprovalsChanged, loadAll, setTogglingId);
  const effectiveAgentsOn = canAgentUse && (library?.agents_enabled ?? true);
  const tabs: { id: DirTab; label: string; count: number; show: boolean }[] = [
    {
      id: "personal",
      label: "My calculators",
      count: personalCalcs.length,
      show: canUserAuthor || personalCalcs.length > 0,
    },
    { id: "shared", label: "Shared & official", count: sharedCalcs.length, show: true },
    { id: "rooms", label: "Room calculators", count: items.length, show: true },
    { id: "promotions", label: "Approvals", count: pendingPromotionsCount, show: true },
  ];
  const [reviewPromoId, setReviewPromoId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  return {
    canUserAuthor,
    memberSpaces,
    defaultSpaceId,
    setDefaultSpaceId,
    calculatorLibrary,
    tab,
    setTab,
    query,
    setQuery,
    filteredPersonal,
    filteredShared,
    spaceFilter,
    setSpaceFilter,
    calculatorSharing,
    calculatorActions,
    effectiveAgentsOn,
    tabs,
    reviewPromoId,
    setReviewPromoId,
    pickerOpen,
    setPickerOpen,
  };
}
