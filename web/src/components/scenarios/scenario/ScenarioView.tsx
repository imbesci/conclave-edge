import { AlertTriangle, BookmarkPlus, Loader2, Save } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";

import { useFeature } from "@/lib/account/feature-flags";
import type { FeatureViewProps } from "@/lib/account/features";
import { type Values } from "@/lib/calculators/engine/engine-types";
import { scenariosApi } from "@/lib/calculators/scenarios-api";
import { type ScenarioDetail, type ScenarioSummary } from "@/lib/calculators/scenario-types";
import { Button } from "@/components/ui/Button";
import { TemplatePickerModal } from "../library/TemplatePickerModal";
import { ScBanner } from "../shared/ScBanner";
import { SC_INNER, SC_PAGE } from "../shared/scenario-styles";
import type { AppRoute } from "@/lib/navigation/route-types";
import { useScenarioLoader } from "./hooks/useScenarioLoader";
import { useScenarioInputs } from "./hooks/useScenarioInputs";
import { useScenarioSaving } from "./hooks/useScenarioSaving";
import { ScenarioProblem } from "./ScenarioProblem";
import { ScenarioHeader } from "./ScenarioHeader";
import { ScenarioIntro } from "./ScenarioIntro";
import { ScenarioPanels } from "./ScenarioPanels";
import { SaveCaseDialog } from "./SaveCaseDialog";
import { VersionConflictDialog } from "./VersionConflictDialog";

type OldVersionBannerProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: ScenarioDetail;
};

function OldVersionBanner({ navigate, detail }: OldVersionBannerProps) {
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

function VersionConflictBanner({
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

export function ScenarioView({ scenarioId, spaces, navigate }: FeatureViewProps & { scenarioId: string }) {
  const canUserAuthor = useFeature("calculators");
  const [roomScenarios, setRoomScenarios] = useState<ScenarioSummary[]>([]);
  const roomListSeq = useRef(0);
  const refreshRoomList = useCallback((spaceId: string) => {
    const seq = ++roomListSeq.current;
    void scenariosApi
      .listForSpace(spaceId)
      .then((list) => roomListSeq.current === seq && setRoomScenarios(list))
      .catch(() => roomListSeq.current === seq && setRoomScenarios([]));
  }, []);
  const [saveModalMode, setSaveModalMode] = useState<"closed" | "case" | "base">("closed");
  const [detail, setDetail] = useState<ScenarioDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorKind, setErrorKind] = useState<"none" | "access" | "error">("none");
  const [errorMsg, setErrorMsg] = useState("");
  const [values, setValues] = useState<Values>({});
  const [activeCaseName, setActiveCaseName] = useState("Base case");
  const [detailTab, setDetailTab] = useState<"working" | "sources" | "periods">("working");
  const scenarioLoader = useScenarioLoader({
    scenarioId,
    refreshRoomList,
    detail,
    setDetail,
    setLoading,
    setErrorKind,
    setErrorMsg,
    setValues,
    setActiveCaseName,
    setDetailTab,
    saveModalMode,
    setSaveModalMode,
  });
  const {
    versionConflict,
    setVersionConflict,
    copiedLink,
    templateModalOpen,
    setTemplateModalOpen,
    loadScenario,
    engine,
  } = scenarioLoader;
  const liveRun = useMemo(() => (engine ? engine.run(values) : null), [engine, values]);
  const liveResults = useMemo(() => (engine && liveRun ? engine.results(liveRun) : []), [engine, liveRun]);
  const liveGrid = useMemo(
    () => (engine && liveRun && detail?.document.sensitivity ? engine.grid(liveRun) : null),
    [engine, liveRun, detail],
  );
  const scenarioInputs = useScenarioInputs(detail, values, setValues, setActiveCaseName);
  const { changedInputs, hasChanges, applyCase } = scenarioInputs;
  const resetToBase = () => applyCase("Base case", {});
  const [postToRoom, setPostToRoom] = useState(false);
  const [caseName, setCaseName] = useState("");
  const [saveNote, setSaveNote] = useState("");
  const scenarioSaving = useScenarioSaving({
    navigate,
    refreshRoomList,
    saveModalMode,
    setSaveModalMode,
    detail,
    setDetail,
    setErrorKind,
    setErrorMsg,
    values,
    activeCaseName,
    setActiveCaseName,
    scenarioLoader,
    liveRun,
    liveResults,
    hasChanges,
    resetToBase,
    postToRoom,
    setPostToRoom,
    caseName,
    setCaseName,
    saveNote,
    setSaveNote,
  });
  const { openSaveModal, scenarioSave, saving, executeSave, handleSaveVersion, caseActions } = scenarioSaving;

  const [compareOpen, setCompareOpen] = useState(true);
  if (loading) {
    return (
      <div className={SC_PAGE}>
        <div className={SC_INNER}>
          <div className="lbl flex items-center gap-2 pt-6">
            <Loader2 size={15} className="animate-spin" /> Loading calculator…
          </div>
        </div>
      </div>
    );
  }
  if (errorKind !== "none" || !detail || !engine || !liveRun) {
    return (
      <ScenarioProblem
        scenarioId={scenarioId}
        navigate={navigate}
        errorKind={errorKind}
        errorMsg={errorMsg}
        loadScenario={loadScenario}
      />
    );
  }
  const doc = detail.document;
  const isOlderVersion = Boolean(
    detail.latest_scenario_id && detail.latest_scenario_id !== detail.scenario_id,
  );
  const canEdit = detail.can_edit !== false && !detail.archived;
  const canRemove = detail.can_remove === true && !detail.archived;
  const exportSaveReason = detail.export_save_reason || "";
  const canSaveExport = detail.can_save_export !== false && !exportSaveReason;
  const sens = doc.sensitivity;
  const sensRowInput = sens ? doc.inputs.find((i) => i.name === sens.rows.input) : undefined;
  const sensColInput = sens ? doc.inputs.find((i) => i.name === sens.columns.input) : undefined;
  const sensOutput = sens ? doc.outputs.find((o) => o.name === sens.output) : undefined;
  const periodLabels = doc.periods?.labels ?? [];
  const perPeriodFormulas = doc.formulas.filter((f) => f.per_period);
  const toneCellCls = (tone: string | null | undefined) =>
    tone === "good"
      ? "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
      : tone === "bad"
        ? "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold"
        : "";
  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground"
      data-testid="scenario-view"
    >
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
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className={SC_INNER}>
          <ScenarioIntro navigate={navigate} roomScenarios={roomScenarios} detail={detail} />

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
        </div>
      </div>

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
    </div>
  );
}
