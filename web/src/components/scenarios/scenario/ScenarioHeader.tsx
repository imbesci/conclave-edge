import { Button } from "@/components/ui/Button";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { ScenarioDetail } from "@/lib/calculators/scenario-types";
import { plainAuthor } from "@/lib/format/preview";
import { dateTime } from "@/lib/format/times";
import { BookmarkPlus, Check, Copy, RotateCcw, Download, FileSpreadsheet, Loader2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ScenarioOptionsMenu } from "./ScenarioOptionsMenu";
import { useScenarioSaving } from "./hooks/useScenarioSaving";

type ScenarioTitleProps = { navigate: (route: AppRoute, replace?: boolean) => void; detail: ScenarioDetail };
export function ScenarioTitle({ navigate, detail }: ScenarioTitleProps) {
  return (
    <div className="min-w-0 flex-[1_1_240px] max-w-full">
      <div className="flex items-center gap-2 flex-wrap">
        <h1 className="m-0 text-[22px] max-sm:text-[19px] font-[650] tracking-[-0.02em] leading-[1.25] [overflow-wrap:anywhere]">
          {detail.title}
        </h1>
        {detail.versions.length > 1 && (
          <select
            aria-label="Select calculator version"
            className="sc-select !w-auto !max-w-full !h-[26px] !text-xs"
            value={detail.scenario_id}
            onChange={(e) => navigate({ view: "scenario", scenarioId: e.target.value })}
          >
            {detail.versions.map((v) => (
              <option key={v.scenario_id} value={v.scenario_id}>
                v{v.version}
                {v.saved_by_name ? ` · ${plainAuthor(v.saved_by_name)}` : ""}
                {v.save_note ? ` — ${v.save_note.slice(0, 36)}` : ""}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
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
      {exporting ? "Building Excel…" : canSaveExport ? "Save to Excel" : "Download Excel"}
    </Button>
  );
}
type ScenarioDescriptionProps = { detail: ScenarioDetail };
export function ScenarioDescription({ detail }: ScenarioDescriptionProps) {
  return (
    <div className="flex-[1_1_100%] min-w-0 -mt-2">
      {detail.description && (
        <p className="mt-1.5 mb-0 text-[13.5px] text-[var(--muted-text)] leading-normal max-w-[78ch]">
          {detail.description}
        </p>
      )}
      <div className="flex items-center flex-wrap gap-x-4 gap-y-0.5 mt-2 text-xs text-[var(--muted-text)] [overflow-wrap:anywhere]">
        <span>
          Version {detail.version}
          {detail.saved_by_name && `, saved by ${plainAuthor(detail.saved_by_name)}`}
        </span>
        <span>{dateTime(detail.created_at)}</span>
        {detail.save_note && <span>{detail.save_note}</span>}
      </div>
    </div>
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
    <header className="flex items-start justify-between gap-4 flex-wrap pb-3.5 border-b border-[var(--line)]">
      <ScenarioTitle navigate={navigate} detail={detail} />

      <div className="flex items-center gap-2 flex-wrap max-sm:w-full max-sm:flex-nowrap">
        <Button
          size="sm"
          variant="outline"
          className="max-sm:hidden"
          disabled={!hasChanges}
          onClick={resetToBase}
          title="Restore all inputs to starting values"
        >
          <RotateCcw size={13} /> Reset
        </Button>
        {canEdit && (
          <Button size="sm" variant="outline" onClick={() => openSaveModal("case")}>
            <BookmarkPlus size={13} /> Save case
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="max-sm:hidden"
          onClick={() => void handleCopyLink()}
          title="Copy link to share within this room"
        >
          {copiedLink ? <Check size={13} /> : <Copy size={13} />} {copiedLink ? "Copied" : "Share link"}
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
          saving={saving}
          caseActions={caseActions}
          canEdit={canEdit}
          canRemove={canRemove}
        />
      </div>

      <ScenarioDescription detail={detail} />
    </header>
  );
}
