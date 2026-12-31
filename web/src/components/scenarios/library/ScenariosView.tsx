import { ExternalLink, Plus } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";

import { defaultSpaceId as pickDefaultSpace } from "@/lib/rooms/default-space";
import { useFeature } from "@/lib/account/feature-flags";
import type { FeatureViewProps } from "@/lib/account/features";
import { type LibraryCalculatorSummary } from "@/lib/calculators/library-types";
import { Page } from "../../ui/Page";
import { Button } from "@/components/ui/Button";
import { CalculatorPromotionReviewModal } from "../promotion/CalculatorPromotionReviewModal";
import { PromoteCalculatorModal } from "../promotion/PromoteCalculatorModal";
import { TemplatePickerModal } from "./TemplatePickerModal";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { DirTab } from "./scenarios-types";
import { useCalculatorLibrary } from "./useCalculatorLibrary";
import { useCalculatorSharing } from "./useCalculatorSharing";
import { useCalculatorActions } from "./useCalculatorActions";
import { LibraryFilters } from "./LibraryFilters";
import { PersonalCalculatorsSection } from "./PersonalCalculatorsSection";
import { SharedCalculatorsSection } from "./SharedCalculatorsSection";
import { RoomCalculatorsSection } from "./RoomCalculatorsSection";
import { PromotionsSection } from "./PromotionsSection";
import { Banner } from "@/components/ui/Banner";
import { Tabs } from "@/components/ui/Page";

type LibraryActionsProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  canUserAuthor: boolean;
  setPickerOpen: Dispatch<SetStateAction<boolean>>;
};

function LibraryActions({ navigate, canUserAuthor, setPickerOpen }: LibraryActionsProps) {
  return (
    <div className="flex gap-2 flex-wrap">
      <Button variant="outline" onClick={() => setPickerOpen(true)}>
        <ExternalLink size={13} /> Open template in space
      </Button>
      {canUserAuthor && (
        <Button
          variant="accent"
          data-testid="new-custom-calculator-btn"
          onClick={() => navigate({ view: "calculator-builder" })}
        >
          <Plus size={14} /> New calculator
        </Button>
      )}
    </div>
  );
}

export function ScenariosView({
  me,
  spaces,
  navigate,
  onApprovalsChanged,
}: FeatureViewProps & { onApprovalsChanged?: () => void }) {
  const canAgentUse = useFeature("calculators");
  const canUserAuthor = useFeature("calculators");
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [defaultSpaceId, setDefaultSpaceId] = useState(() => pickDefaultSpace(memberSpaces));
  useEffect(() => {
    if (!defaultSpaceId && memberSpaces[0]) setDefaultSpaceId(pickDefaultSpace(memberSpaces));
  }, [defaultSpaceId, memberSpaces]);
  const calculatorLibrary = useCalculatorLibrary();
  const { library, items, promotions, loadingLib, loadingItems, error, loadAll, personalCalcs, sharedCalcs } =
    calculatorLibrary;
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
  const { filteredRooms, pendingPromotionsCount, setTogglingId, promoteTarget, setPromoteTarget } =
    calculatorSharing;
  const {
    stopRequiring,
    forkToPersonal,
    archivePersonal,
    removingId,
    removeRoomScenario,
    withdrawPromotion,
  } = useCalculatorActions(navigate, onApprovalsChanged, loadAll, setTogglingId);
  const effectiveAgentsOn = canAgentUse && (library?.agents_enabled ?? true);
  const tabs: { id: DirTab; label: string; count: number; show: boolean }[] = [
    {
      id: "personal",
      label: "My calculators",
      count: personalCalcs.length,
      show: canUserAuthor || personalCalcs.length > 0,
    },
    { id: "shared", label: "Shared & official", count: sharedCalcs.length, show: true },
    { id: "rooms", label: "Space calculators", count: items.length, show: true },
    { id: "promotions", label: "Approvals", count: pendingPromotionsCount, show: true },
  ];
  const [reviewPromoId, setReviewPromoId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <Page
      title="Calculators"
      testId="scenarios-directory"
      busy={loadingLib || loadingItems}
      actions={
        <LibraryActions navigate={navigate} canUserAuthor={canUserAuthor} setPickerOpen={setPickerOpen} />
      }
      tabs={
        <Tabs
          label="Calculator library sections"
          value={tab}
          onChange={setTab}
          items={tabs.filter((t) => t.show)}
        />
      }
    >
      {!effectiveAgentsOn && (
        <Banner tone="info">
          <span>
            <strong>Calculators are disabled by platform policy.</strong> Once an admin enables{" "}
            <code>calculators</code>, calculators will be available here and to agents.
          </span>
        </Banner>
      )}

      <LibraryFilters
        memberSpaces={memberSpaces}
        defaultSpaceId={defaultSpaceId}
        setDefaultSpaceId={setDefaultSpaceId}
        tab={tab}
        setTab={setTab}
        query={query}
        setQuery={setQuery}
        spaceFilter={spaceFilter}
        setSpaceFilter={setSpaceFilter}
        tabs={tabs}
      />

      {error && (
        <Banner tone="danger" role="alert">
          {error}
        </Banner>
      )}

      {tab === "personal" && (
        <PersonalCalculatorsSection
          navigate={navigate}
          canUserAuthor={canUserAuthor}
          memberSpaces={memberSpaces}
          loadingLib={loadingLib}
          personalCalcs={personalCalcs}
          filteredPersonal={filteredPersonal}
          calculatorSharing={calculatorSharing}
          archivePersonal={archivePersonal}
          effectiveAgentsOn={effectiveAgentsOn}
        />
      )}

      {tab === "shared" && (
        <SharedCalculatorsSection
          canUserAuthor={canUserAuthor}
          memberSpaces={memberSpaces}
          loadingLib={loadingLib}
          filteredShared={filteredShared}
          calculatorSharing={calculatorSharing}
          stopRequiring={stopRequiring}
          forkToPersonal={forkToPersonal}
        />
      )}

      {tab === "rooms" && (
        <RoomCalculatorsSection
          navigate={navigate}
          items={items}
          loadingItems={loadingItems}
          filteredRooms={filteredRooms}
          removingId={removingId}
          removeRoomScenario={removeRoomScenario}
        />
      )}

      {tab === "promotions" && (
        <PromotionsSection
          me={me}
          promotions={promotions}
          withdrawPromotion={withdrawPromotion}
          setReviewPromoId={setReviewPromoId}
        />
      )}

      {pickerOpen && (
        <TemplatePickerModal
          spaces={spaces}
          onClose={() => setPickerOpen(false)}
          onCreated={(id) => navigate({ view: "scenario", scenarioId: id })}
        />
      )}

      {promoteTarget && (
        <PromoteCalculatorModal
          calculator={promoteTarget.calc}
          requestKind={promoteTarget.kind}
          spaces={spaces}
          divisions={library?.divisions ?? []}
          groups={library?.groups ?? []}
          agentsEnabled={effectiveAgentsOn}
          onClose={() => setPromoteTarget(null)}
          onSubmitted={loadAll}
        />
      )}

      {reviewPromoId && (
        <CalculatorPromotionReviewModal
          requestId={reviewPromoId}
          onClose={() => setReviewPromoId(null)}
          onDecided={() => {
            loadAll();
            onApprovalsChanged?.();
          }}
        />
      )}
    </Page>
  );
}
