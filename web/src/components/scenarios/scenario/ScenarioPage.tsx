import type { FeatureViewProps } from "@/lib/account/features";
import { Engine } from "@/lib/calculators/engine/engine";
import type { Run, InputValue } from "@/lib/calculators/engine/engine-types";
import type {
  ScenarioDetail,
  ScenarioDocument,
  ScenarioInputDoc,
  ScenarioOutputDoc,
  ScenarioFormulaDoc,
  ScenarioVersionConflict,
} from "@/lib/calculators/scenario-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { AlertTriangle } from "lucide-react";
import { TemplatePickerModal } from "../library/TemplatePickerModal";
import { ScBanner } from "../shared/ScBanner";
import { SC_PAGE, SC_INNER } from "../shared/scenario-styles";
import { useScenarioEditing } from "./hooks/useScenarioEditing";
import { useScenarioState } from "./hooks/useScenarioState";
import { SaveCaseDialog } from "./SaveCaseDialog";
import type { PendingSave } from "./scenario-types";
import { OldVersionBanner, VersionConflictBanner } from "./ScenarioBanners";
import { ScenarioBreadcrumb } from "./ScenarioBreadcrumb";
import { ScenarioHeader } from "./ScenarioHeader";
import { ScenarioPanels } from "./ScenarioPanels";
import { VersionConflictDialog } from "./VersionConflictDialog";

type ScenarioPageProps = {
  props: FeatureViewProps & { scenarioId: string };
  scenarioState: ReturnType<typeof useScenarioState>;
  detail: ScenarioDetail;
  engine: Engine;
  liveRun: Run;
  scenarioEditing: ReturnType<typeof useScenarioEditing>;
  doc: ScenarioDocument;
  isOlderVersion: boolean;
  canEdit: boolean;
  canRemove: boolean;
  exportSaveReason: string;
  canSaveExport: boolean;
  sens:
    | {
        output: string;
        rows: { input: string; values: InputValue[] };
        columns: { input: string; values: InputValue[] };
      }
    | undefined;
  sensRowInput: ScenarioInputDoc | undefined;
  sensColInput: ScenarioInputDoc | undefined;
  sensOutput: ScenarioOutputDoc | undefined;
  periodLabels: string[];
  perPeriodFormulas: ScenarioFormulaDoc[];
  toneCellCls: (
    tone: string | null | undefined,
  ) =>
    | ""
    | "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
    | "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold";
};
type ScenarioTopProps = {
  detail: ScenarioDetail;
  scenarioEditing: ScenarioPageProps["scenarioEditing"];
  canEdit: boolean;
  canRemove: boolean;
  exportSaveReason: string;
  canSaveExport: boolean;
  canUserAuthor: boolean;
  scenarioLoader: ScenarioPageProps["scenarioState"]["scenarioLoader"];
  navigate: (route: AppRoute, replace?: boolean) => void;
  hasChanges: boolean;
};
function ScenarioTop({
  detail,
  scenarioEditing,
  canEdit,
  canRemove,
  exportSaveReason,
  canSaveExport,
  canUserAuthor,
  scenarioLoader,
  navigate,
  hasChanges,
}: ScenarioTopProps) {
  const { resetToBase, scenarioSaving } = scenarioEditing;
  const { copiedLink, setTemplateModalOpen } = scenarioLoader;
  return (
    <ScenarioHeader
      navigate={navigate}
      canUserAuthor={canUserAuthor}
      detail={detail}
      copiedLink={copiedLink}
      setTemplateModalOpen={setTemplateModalOpen}
      hasChanges={hasChanges}
      resetToBase={resetToBase}
      scenarioSaving={scenarioSaving}
      canEdit={canEdit}
      canRemove={canRemove}
      exportSaveReason={exportSaveReason}
      canSaveExport={canSaveExport}
    />
  );
}
type ScenarioWorkAreaProps = {
  scenarioState: ScenarioPageProps["scenarioState"];
  detail: ScenarioDetail;
  engine: Engine;
  liveRun: Run;
  scenarioEditing: ScenarioPageProps["scenarioEditing"];
  doc: ScenarioDocument;
  canEdit: boolean;
  sens: ScenarioPageProps["sens"];
  sensRowInput: ScenarioInputDoc | undefined;
  sensColInput: ScenarioInputDoc | undefined;
  sensOutput: ScenarioOutputDoc | undefined;
  periodLabels: string[];
  perPeriodFormulas: ScenarioFormulaDoc[];
  toneCellCls: ScenarioPageProps["toneCellCls"];
};
function ScenarioWorkArea({
  scenarioState,
  detail,
  engine,
  liveRun,
  scenarioEditing,
  doc,
  canEdit,
  sens,
  sensRowInput,
  sensColInput,
  sensOutput,
  periodLabels,
  perPeriodFormulas,
  toneCellCls,
}: ScenarioWorkAreaProps) {
  const { values, setValues, activeCaseName, setActiveCaseName, detailTab, setDetailTab } = scenarioState;
  const { liveResults, liveGrid, scenarioInputs, resetToBase, compareOpen, setCompareOpen, scenarioSaving } =
    scenarioEditing;
  const { openSaveModal, caseActions } = scenarioSaving;
  return (
    <ScenarioPanels
      detail={detail}
      values={values}
      setValues={setValues}
      activeCaseName={activeCaseName}
      setActiveCaseName={setActiveCaseName}
      detailTab={detailTab}
      setDetailTab={setDetailTab}
      engine={engine}
      liveRun={liveRun}
      liveResults={liveResults}
      liveGrid={liveGrid}
      scenarioInputs={scenarioInputs}
      resetToBase={resetToBase}
      openSaveModal={openSaveModal}
      caseActions={caseActions}
      compareOpen={compareOpen}
      setCompareOpen={setCompareOpen}
      doc={doc}
      canEdit={canEdit}
      sens={sens}
      sensRowInput={sensRowInput}
      sensColInput={sensColInput}
      sensOutput={sensOutput}
      periodLabels={periodLabels}
      perPeriodFormulas={perPeriodFormulas}
      toneCellCls={toneCellCls}
    />
  );
}
type SaveCaseProps = {
  scenarioState: ScenarioPageProps["scenarioState"];
  detail: ScenarioDetail;
  scenarioEditing: ScenarioPageProps["scenarioEditing"];
  isOlderVersion: boolean;
  versionConflict: { conflict: ScenarioVersionConflict; pending: PendingSave } | null;
};
function SaveCase({
  scenarioState,
  detail,
  scenarioEditing,
  isOlderVersion,
  versionConflict,
}: SaveCaseProps) {
  const { saveModalMode, setSaveModalMode } = scenarioState;
  const { postToRoom, setPostToRoom, caseName, setCaseName, saveNote, setSaveNote, scenarioSaving } =
    scenarioEditing;
  const { saving, handleSaveVersion } = scenarioSaving;
  return (
    <SaveCaseDialog
      detail={detail}
      saveModalMode={saveModalMode}
      setSaveModalMode={setSaveModalMode}
      versionConflict={versionConflict}
      caseName={caseName}
      setCaseName={setCaseName}
      saveNote={saveNote}
      setSaveNote={setSaveNote}
      postToRoom={postToRoom}
      setPostToRoom={setPostToRoom}
      saving={saving}
      handleSaveVersion={handleSaveVersion}
      isOlderVersion={isOlderVersion}
    />
  );
}
type ScenarioDialogsProps = {
  props: ScenarioPageProps["props"];
  scenarioState: ReturnType<typeof useScenarioState>;
  detail: ScenarioDetail;
  scenarioEditing: ReturnType<typeof useScenarioEditing>;
  isOlderVersion: boolean;
  scenarioLoader: ScenarioPageProps["scenarioState"]["scenarioLoader"];
  scenarioSaving: ScenarioPageProps["scenarioEditing"]["scenarioSaving"];
};
function ScenarioDialogs({
  props,
  scenarioState,
  detail,
  scenarioEditing,
  isOlderVersion,
  scenarioLoader,
  scenarioSaving,
}: ScenarioDialogsProps) {
  const { spaces, navigate } = props;
  const { versionConflict, setVersionConflict, templateModalOpen, setTemplateModalOpen } = scenarioLoader;
  const { scenarioSave, executeSave } = scenarioSaving;
  return (
    <>
      <SaveCase
        scenarioState={scenarioState}
        detail={detail}
        scenarioEditing={scenarioEditing}
        isOlderVersion={isOlderVersion}
        versionConflict={versionConflict}
      />

      <VersionConflictDialog
        versionConflict={versionConflict}
        setVersionConflict={setVersionConflict}
        scenarioSave={scenarioSave}
        executeSave={executeSave}
      />

      {templateModalOpen && (
        <TemplatePickerModal
          spaceId={detail.space_id}
          spaces={spaces}
          onClose={() => setTemplateModalOpen(false)}
          onCreated={(id) => navigate({ view: "scenario", scenarioId: id })}
        />
      )}
    </>
  );
}
export function ScenarioPage({
  props,
  scenarioState,
  detail,
  engine,
  liveRun,
  scenarioEditing,
  doc,
  isOlderVersion,
  canEdit,
  canRemove,
  exportSaveReason,
  canSaveExport,
  sens,
  sensRowInput,
  sensColInput,
  sensOutput,
  periodLabels,
  perPeriodFormulas,
  toneCellCls,
}: ScenarioPageProps) {
  const { canUserAuthor, roomScenarios, scenarioLoader } = scenarioState;
  const { scenarioInputs, resetToBase, scenarioSaving } = scenarioEditing;
  const { navigate } = props;
  const { changedInputs, hasChanges } = scenarioInputs;
  const { openSaveModal } = scenarioSaving;
  return (
    <div className={SC_PAGE} data-testid="scenario-view">
      <div className={SC_INNER}>
        <ScenarioBreadcrumb navigate={navigate} roomScenarios={roomScenarios} detail={detail} />

        <ScenarioTop
          detail={detail}
          scenarioEditing={scenarioEditing}
          canEdit={canEdit}
          canRemove={canRemove}
          exportSaveReason={exportSaveReason}
          canSaveExport={canSaveExport}
          canUserAuthor={canUserAuthor}
          scenarioLoader={scenarioLoader}
          navigate={navigate}
          hasChanges={hasChanges}
        />

        {exportSaveReason && (
          <ScBanner tone="warn" testId="scenario-export-notice">
            <span className="inline-flex items-start gap-2 min-w-0">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>{exportSaveReason}</span>
            </span>
          </ScBanner>
        )}

        {isOlderVersion && <OldVersionBanner navigate={navigate} detail={detail} />}

        {hasChanges && (
          <VersionConflictBanner
            changedInputs={changedInputs}
            resetToBase={resetToBase}
            openSaveModal={openSaveModal}
            canEdit={canEdit}
          />
        )}

        <ScenarioWorkArea
          scenarioState={scenarioState}
          detail={detail}
          engine={engine}
          liveRun={liveRun}
          scenarioEditing={scenarioEditing}
          doc={doc}
          canEdit={canEdit}
          sens={sens}
          sensRowInput={sensRowInput}
          sensColInput={sensColInput}
          sensOutput={sensOutput}
          periodLabels={periodLabels}
          perPeriodFormulas={perPeriodFormulas}
          toneCellCls={toneCellCls}
        />
      </div>

      <ScenarioDialogs
        props={props}
        scenarioState={scenarioState}
        detail={detail}
        scenarioEditing={scenarioEditing}
        isOlderVersion={isOlderVersion}
        scenarioLoader={scenarioLoader}
        scenarioSaving={scenarioSaving}
      />
    </div>
  );
}
