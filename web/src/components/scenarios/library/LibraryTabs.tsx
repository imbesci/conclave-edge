import type { Person, Space } from "@/lib/api";
import type { LibraryCalculatorSummary } from "@/lib/calculators/library-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { PersonalCalculatorsSection } from "./PersonalCalculatorsSection";
import { SharedCalculatorsSection } from "./SharedCalculatorsSection";
import { useCalculatorDirectory } from "./useCalculatorDirectory";
import type { ScenarioSummary } from "@/lib/calculators/scenario-types";
import { PromotionsSection } from "./PromotionsSection";
import { RoomCalculatorsSection } from "./RoomCalculatorsSection";

type PersonalSectionProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  calculatorDirectory: ReturnType<typeof useCalculatorDirectory>;
  archivePersonal: (calc: LibraryCalculatorSummary) => Promise<void>;
};
export function PersonalSection({ navigate, calculatorDirectory, archivePersonal }: PersonalSectionProps) {
  const {
    canUserAuthor,
    memberSpaces,
    filteredPersonal,
    calculatorSharing,
    effectiveAgentsOn,
    calculatorLibrary,
  } = calculatorDirectory;
  const { loadingLib, personalCalcs } = calculatorLibrary;
  return (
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
  );
}
type SharedSectionProps = {
  canUserAuthor: boolean;
  memberSpaces: Space[];
  filteredShared: LibraryCalculatorSummary[];
  calculatorSharing: ReturnType<typeof useCalculatorDirectory>["calculatorSharing"];
  loadingLib: boolean;
  stopRequiring: (calc: LibraryCalculatorSummary) => Promise<void>;
  forkToPersonal: (calc: LibraryCalculatorSummary) => Promise<void>;
};
export function SharedSection({
  canUserAuthor,
  memberSpaces,
  filteredShared,
  calculatorSharing,
  loadingLib,
  stopRequiring,
  forkToPersonal,
}: SharedSectionProps) {
  return (
    <SharedCalculatorsSection
      canUserAuthor={canUserAuthor}
      memberSpaces={memberSpaces}
      loadingLib={loadingLib}
      filteredShared={filteredShared}
      calculatorSharing={calculatorSharing}
      stopRequiring={stopRequiring}
      forkToPersonal={forkToPersonal}
    />
  );
}
type LibraryTabsProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  calculatorDirectory: ReturnType<typeof useCalculatorDirectory>;
  filteredRooms: ScenarioSummary[];
};
export function LibraryTabs({ me, navigate, calculatorDirectory, filteredRooms }: LibraryTabsProps) {
  const {
    canUserAuthor,
    memberSpaces,
    tab,
    filteredShared,
    calculatorSharing,
    setReviewPromoId,
    calculatorLibrary,
    calculatorActions,
  } = calculatorDirectory;
  const { items, promotions, loadingLib, loadingItems } = calculatorLibrary;
  const {
    stopRequiring,
    forkToPersonal,
    archivePersonal,
    removingId,
    removeRoomScenario,
    withdrawPromotion,
  } = calculatorActions;
  return (
    <>
      {tab === "personal" && (
        <PersonalSection
          navigate={navigate}
          calculatorDirectory={calculatorDirectory}
          archivePersonal={archivePersonal}
        />
      )}

      {tab === "shared" && (
        <SharedSection
          canUserAuthor={canUserAuthor}
          memberSpaces={memberSpaces}
          filteredShared={filteredShared}
          calculatorSharing={calculatorSharing}
          loadingLib={loadingLib}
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
    </>
  );
}
