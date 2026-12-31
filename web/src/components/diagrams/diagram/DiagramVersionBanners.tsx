import { Button } from "@/components/ui/Button";
import type { DiagramDetail, DiagramVersionItem } from "@/lib/diagrams/diagram-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { AlertTriangle, ExternalLink, History, RotateCcw } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { DG_BANNER_CLS } from "../card/DiagramConflictBanner";

type OldVersionBannerProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: DiagramDetail;
  saving: boolean;
  handleRestoreVersion: () => Promise<void>;
  latestVersionObj: DiagramVersionItem;
};
export function OldVersionBanner({
  navigate,
  detail,
  saving,
  handleRestoreVersion,
  latestVersionObj,
}: OldVersionBannerProps) {
  return (
    <div className={DG_BANNER_CLS} role="status">
      <div className="flex items-center gap-2">
        <History size={15} />
        <span>
          Viewing historical snapshot <strong>v{detail.version}</strong> (read-only). Live edits happen on the
          latest version{latestVersionObj ? ` (v${latestVersionObj.version})` : ""}.
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => navigate({ view: "diagram", diagramId: detail.latest_diagram_id })}
        >
          <ExternalLink size={12} />
          Open latest{latestVersionObj ? ` (v${latestVersionObj.version})` : ""}
        </Button>
        {detail.can_edit && (
          <Button size="sm" variant="accent" onClick={() => void handleRestoreVersion()} disabled={saving}>
            <RotateCcw size={12} />
            Restore v{detail.version}
          </Button>
        )}
      </div>
    </div>
  );
}
type NewerVersionBannerProps = {
  detail: DiagramDetail;
  loadDiagram: (id: string) => Promise<void>;
  setReconnectKey: Dispatch<SetStateAction<number>>;
};
export function NewerVersionBanner({ detail, loadDiagram, setReconnectKey }: NewerVersionBannerProps) {
  return (
    <div className={DG_BANNER_CLS} role="status">
      <div className="flex items-center gap-2">
        <AlertTriangle size={15} />
        <span>
          This diagram was updated and live editing on this view is paused. Refresh to view available
          versions.
        </span>
      </div>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setReconnectKey((k) => k + 1);
          void loadDiagram(detail.diagram_id);
        }}
      >
        Refresh
      </Button>
    </div>
  );
}
