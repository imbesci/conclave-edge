import { ExternalLink, Plus } from "lucide-react";
import { type Dispatch, type SetStateAction } from "react";

import type { FeatureViewProps } from "@/lib/account/features";
import { Page } from "../../ui/Page";
import { Button } from "@/components/ui/Button";
import { ScBanner } from "../shared/ScBanner";
import type { AppRoute } from "@/lib/navigation/route-types";
import { LibraryFilters } from "./LibraryFilters";
import { useCalculatorDirectory } from "./useCalculatorDirectory";
import { LibraryTabs } from "./LibraryTabs";
import { LibraryDialogs } from "./LibraryDialogs";

type LibraryActionsProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  canUserAuthor: boolean;
  setPickerOpen: Dispatch<SetStateAction<boolean>>;
};

function LibraryActions({ navigate, canUserAuthor, setPickerOpen }: LibraryActionsProps) {
  return (
    <div className="flex gap-2 flex-wrap">
      <Button variant="outline" onClick={() => setPickerOpen(true)}>
        <ExternalLink size={13} /> Open template in room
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

type LibraryFilterBarProps = { calculatorDirectory: ReturnType<typeof useCalculatorDirectory> };

function LibraryFilterBar({ calculatorDirectory }: LibraryFilterBarProps) {
  const {
    memberSpaces,
    defaultSpaceId,
    setDefaultSpaceId,
    tab,
    setTab,
    query,
    setQuery,
    spaceFilter,
    setSpaceFilter,
    tabs,
  } = calculatorDirectory;
  return (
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
  );
}

export function ScenariosView({
  me,
  spaces,
  navigate,
  onApprovalsChanged,
}: FeatureViewProps & { onApprovalsChanged?: () => void }) {
  const calculatorDirectory = useCalculatorDirectory(spaces, navigate, onApprovalsChanged);
  const { canUserAuthor, calculatorLibrary, calculatorSharing, effectiveAgentsOn, setPickerOpen } =
    calculatorDirectory;
  const { loadingLib, loadingItems, error } = calculatorLibrary;
  const { filteredRooms } = calculatorSharing;
  return (
    <Page
      title="Calculators"
      testId="scenarios-directory"
      busy={loadingLib || loadingItems}
      actions={
        <LibraryActions navigate={navigate} canUserAuthor={canUserAuthor} setPickerOpen={setPickerOpen} />
      }
    >
      {!effectiveAgentsOn && (
        <ScBanner className="mb-3.5">
          <span>
            <strong>Calculators are disabled by platform policy.</strong> Once an admin enables{" "}
            <code>calculators</code>, calculators will be available here and to agents.
          </span>
        </ScBanner>
      )}

      <LibraryFilterBar calculatorDirectory={calculatorDirectory} />

      {error && (
        <div className="alert-box mb-3.5" role="alert">
          {error}
        </div>
      )}

      <LibraryTabs
        me={me}
        navigate={navigate}
        calculatorDirectory={calculatorDirectory}
        filteredRooms={filteredRooms}
      />

      <LibraryDialogs
        spaces={spaces}
        navigate={navigate}
        onApprovalsChanged={onApprovalsChanged}
        calculatorDirectory={calculatorDirectory}
      />
    </Page>
  );
}
