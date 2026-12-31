import { Button } from "@/components/ui/Button";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { ScenarioDetail } from "@/lib/calculators/scenario-types";
import { plainAuthor } from "@/lib/format/preview";
import {
  BookmarkPlus,
  Check,
  Copy,
  RotateCcw,
  Download,
  FileSpreadsheet,
  Loader2,
  ArrowLeft,
} from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ScenarioOptionsMenu } from "./ScenarioOptionsMenu";
import { useScenarioSaving } from "./hooks/useScenarioSaving";
import { Badge } from "@/components/ui/Badge";
import { WorkspaceHeader } from "@/components/ui/WorkspaceHeader";

type ExportExcelButtonProps = {
  exporting: boolean;
  handleExportExcel: () => Promise<void>;
  exportSaveReason: string;
  canSaveExport: boolean;
};
export function ExportExcelButton({
  exporting,
  handleExportExcel,
  exportSaveReason,
  canSaveExport,
}: ExportExcelButtonProps) {
  return (
    <Button
      size="sm"
      variant="accent"
      disabled={exporting}
      title={exportSaveReason || "Export calculator to Excel with live formulas"}
      data-testid="scenario-export-excel"
      onClick={() => void handleExportExcel()}
    >
      {exporting ? (
        <Loader2 size={13} className="animate-spin" />
      ) : canSaveExport ? (
        <FileSpreadsheet size={13} />
      ) : (
        <Download size={13} />
      )}
      <span className="max-[480px]:hidden">
        {exporting ? "Building Excel…" : canSaveExport ? "Save to Excel" : "Download Excel"}
      </span>
      <span className="hidden max-[480px]:inline">{exporting ? "Saving…" : "Excel"}</span>
    </Button>
  );
}
type ScenarioHeaderProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  canUserAuthor: boolean;
  detail: ScenarioDetail;
  copiedLink: boolean;
  setTemplateModalOpen: Dispatch<SetStateAction<boolean>>;
  hasChanges: boolean;
  resetToBase: () => void;
  scenarioSaving: ReturnType<typeof useScenarioSaving>;
  canEdit: boolean;
  canRemove: boolean;
  exportSaveReason: string;
  canSaveExport: boolean;
};
export function ScenarioHeader({
  navigate,
  canUserAuthor,
  detail,
  copiedLink,
  setTemplateModalOpen,
  hasChanges,
  resetToBase,
  scenarioSaving,
  canEdit,
  canRemove,
  exportSaveReason,
  canSaveExport,
}: ScenarioHeaderProps) {
  const { openSaveModal, saving, caseActions } = scenarioSaving;

  const { handleCopyLink, exporting, handleExportExcel } = caseActions;

  return (
    <WorkspaceHeader
      leading={
        <Button
          size="icon"
          variant="ghost"
          className="hidden shrink-0 max-[740px]:inline-flex"
          title={detail.space_name}
          aria-label={`Back to ${detail.space_name}`}
          onClick={() => navigate({ view: "space", spaceId: detail.space_id })}
        >
          <ArrowLeft size={16} />
        </Button>
      }
      breadcrumbs={[
        { label: "Calculators", onClick: () => navigate({ view: "scenarios" }) },
        {
          label: detail.space_name,
          title: `Open ${detail.space_name}`,
          onClick: () => navigate({ view: "space", spaceId: detail.space_id }),
        },
      ]}
      title={
        <h1
          className="m-0 truncate text-[15px] font-semibold tracking-[-0.015em] text-foreground"
          title={detail.title}
        >
          {detail.title}
        </h1>
      }
      meta={
        detail.versions.length > 1 ? (
          <select
            aria-label="Select calculator version"
            className="version-select !h-7 !max-w-[96px] !text-[12px]"
            value={detail.scenario_id}
            onChange={(e) => navigate({ view: "scenario", scenarioId: e.target.value })}
          >
            {detail.versions.map((v) => (
              <option key={v.scenario_id} value={v.scenario_id}>
                v{v.version}
                {v.saved_by_name ? ` · ${plainAuthor(v.saved_by_name)}` : ""}
                {v.save_note ? ` — ${v.save_note.slice(0, 28)}` : ""}
              </option>
            ))}
          </select>
        ) : (
          <Badge variant="outline">v{detail.version}</Badge>
        )
      }
      actions={
        <>
          <Button
            size="sm"
            variant="outline"
            className="ws-hide-md max-sm:hidden"
            disabled={!hasChanges}
            onClick={resetToBase}
            title="Restore all inputs to starting values"
          >
            <RotateCcw size={13} /> Reset
          </Button>
          {canEdit && (
            <Button
              size="sm"
              variant="outline"
              className="ws-hide-xs max-[480px]:hidden"
              onClick={() => openSaveModal("case")}
            >
              <BookmarkPlus size={13} /> Save case
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            className="ws-hide-md max-[900px]:hidden"
            onClick={() => void handleCopyLink()}
            title="Copy link to share within this space"
          >
            {copiedLink ? <Check size={13} /> : <Copy size={13} />} {copiedLink ? "Copied" : "Share"}
          </Button>
          <ExportExcelButton
            exporting={exporting}
            handleExportExcel={handleExportExcel}
            exportSaveReason={exportSaveReason}
            canSaveExport={canSaveExport}
          />
          <ScenarioOptionsMenu
            navigate={navigate}
            canUserAuthor={canUserAuthor}
            detail={detail}
            copiedLink={copiedLink}
            setTemplateModalOpen={setTemplateModalOpen}
            hasChanges={hasChanges}
            resetToBase={resetToBase}
            openSaveModal={openSaveModal}
            saving={saving}
            caseActions={caseActions}
            canEdit={canEdit}
            canRemove={canRemove}
          />
        </>
      }
    />
  );
}
