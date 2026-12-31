import { Loader2 } from "lucide-react";

import type { FeatureViewProps } from "@/lib/account/features";
import { SC_INNER, SC_PAGE } from "../shared/scenario-styles";
import { ScenarioProblem } from "./ScenarioProblem";
import { useScenarioState } from "./hooks/useScenarioState";
import { useScenarioEditing } from "./hooks/useScenarioEditing";
import { ScenarioPage } from "./ScenarioPage";

export function ScenarioView(props: FeatureViewProps & { scenarioId: string }) {
  const { scenarioId, navigate } = props;
  const scenarioState = useScenarioState(scenarioId);
  const { detail, loading, errorKind, errorMsg, scenarioLoader } = scenarioState;
  const { loadScenario, engine } = scenarioLoader;
  const scenarioEditing = useScenarioEditing(navigate, scenarioState);
  const { liveRun } = scenarioEditing;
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
    <ScenarioPage
      props={props}
      scenarioState={scenarioState}
      detail={detail}
      engine={engine}
      liveRun={liveRun}
      scenarioEditing={scenarioEditing}
      doc={doc}
      isOlderVersion={isOlderVersion}
      canEdit={canEdit}
      canRemove={canRemove}
      exportSaveReason={exportSaveReason}
      canSaveExport={canSaveExport}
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
