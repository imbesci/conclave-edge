import { Button } from "@/components/ui/Button";
import type { DiagramVersionConflict } from "@/lib/diagrams/diagram-types";
import { AlertTriangle, ExternalLink } from "lucide-react";

export const DG_BANNER_CLS =
  "flex flex-wrap items-center justify-between gap-2.5 border-b border-amber-600/35 bg-amber-600/12 px-3.5 py-[9px] text-[12.5px]";
export function DiagramConflictBanner({
  conflict,
  saving,
  onOpenVersion,
  onSaveOverwrite,
}: {
  conflict: DiagramVersionConflict;
  saving: boolean;
  onOpenVersion: (diagramId: string) => void;
  onSaveOverwrite: () => void;
}) {
  return (
    <div className={DG_BANNER_CLS} role="alert">
      <div className="flex items-center gap-2">
        <AlertTriangle size={15} />
        <span>{conflict.message}</span>
      </div>
      <div className="flex items-center gap-2">
        {conflict.diagram_id && conflict.version && (
          <Button size="sm" variant="outline" onClick={() => onOpenVersion(conflict.diagram_id!)}>
            <ExternalLink size={12} />
            Open v{conflict.version}
          </Button>
        )}
        {!conflict.opaque && conflict.version && (
          <Button size="sm" variant="accent" onClick={onSaveOverwrite} disabled={saving}>
            Save mine as v{conflict.version + 1}
          </Button>
        )}
      </div>
    </div>
  );
}
