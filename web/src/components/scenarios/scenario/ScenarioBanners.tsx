import { Button } from "@/components/ui/Button";
import type { ScenarioDetail } from "@/lib/calculators/scenario-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { BookmarkPlus, Save } from "lucide-react";
import { ScBanner } from "../shared/ScBanner";

type OldVersionBannerProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: ScenarioDetail;
};
export function OldVersionBanner({ navigate, detail }: OldVersionBannerProps) {
  return (
    <ScBanner
      tone="warn"
      action={
        <Button
          size="sm"
          variant="outline"
          onClick={() => navigate({ view: "scenario", scenarioId: detail.latest_scenario_id })}
        >
          Open latest version
        </Button>
      }
    >
      <span>You are viewing an earlier version (v{detail.version}) of this calculator.</span>
    </ScBanner>
  );
}
type VersionConflictBannerProps = {
  changedInputs: Set<string>;
  resetToBase: () => void;
  openSaveModal: (mode: "case" | "base") => void;
  canEdit: boolean;
};
export function VersionConflictBanner({
  changedInputs,
  resetToBase,
  openSaveModal,
  canEdit,
}: VersionConflictBannerProps) {
  return (
    <ScBanner
      action={
        <div className="flex gap-1.5 flex-wrap">
          {canEdit && (
            <>
              <Button size="sm" variant="accent" onClick={() => openSaveModal("case")}>
                <BookmarkPlus size={12} /> Save as named case
              </Button>
              <Button size="sm" variant="outline" onClick={() => openSaveModal("base")}>
                <Save size={12} /> Save as new base
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={resetToBase}>
            Reset
          </Button>
        </div>
      }
    >
      <span>
        Your adjustments ({changedInputs.size} {changedInputs.size === 1 ? "input" : "inputs"} changed) are
        private to your screen{canEdit ? " until you save" : ""}.
      </span>
    </ScBanner>
  );
}
