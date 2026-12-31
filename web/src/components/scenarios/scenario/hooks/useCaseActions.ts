import { invalidateSpaceCache } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { ApiError } from "@/lib/http/request";
import type { AppRoute } from "@/lib/navigation/route-types";
import { Engine } from "@/lib/calculators/engine/engine";
import type { Run, Result, Values } from "@/lib/calculators/engine/engine-types";
import { scenariosApi } from "@/lib/calculators/scenarios-api";
import { type ScenarioDetail } from "@/lib/calculators/scenario-types";
import { plainAuthor } from "@/lib/format/preview";
import { type Dispatch, type SetStateAction, useState, useMemo } from "react";
import { toast } from "sonner";
import { valuesEqual } from "../scenario-helpers";
import type { PendingSave } from "../scenario-types";

type UseCaseActionsOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  values: Values;
  activeCaseName: string;
  setCopiedLink: Dispatch<SetStateAction<boolean>>;
  engine: Engine | null;
  liveRun: Run | null;
  liveResults: Result[];
  hasChanges: boolean;
  saving: boolean;
  executeSave: (pending: PendingSave, overwriteNewer?: boolean) => Promise<void>;
};

type UseCaseCommandsOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  values: Values;
  activeCaseName: string;
  setCopiedLink: Dispatch<SetStateAction<boolean>>;
  hasChanges: boolean;
  saving: boolean;
  executeSave: (pending: PendingSave, overwriteNewer?: boolean) => Promise<void>;
};

type UseCaseRemovalOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  values: Values;
  activeCaseName: string;
  setCopiedLink: Dispatch<SetStateAction<boolean>>;
  hasChanges: boolean;
  saving: boolean;
};

function useCaseRemoval({
  navigate,
  detail,
  setDetail,
  values,
  activeCaseName,
  setCopiedLink,
  hasChanges,
  saving,
}: UseCaseRemovalOptions) {
  const [removing, setRemoving] = useState(false);
  const handleRemoveFromRoom = async () => {
    if (!detail || saving || removing) return;
    const ok = await confirmDialog({
      title: `Remove “${detail.title}” from ${detail.space_name}?`,
      body: "It will be removed from this room and agents here will no longer be able to use this room copy. Library calculators and exported Excel files are not removed.",
      confirm: "Remove",
      danger: true,
    });
    if (!ok) return;
    setRemoving(true);
    try {
      await scenariosApi.remove(detail.scenario_id);
      invalidateSpaceCache(detail.space_id);
      toast.success(`Removed “${detail.title}” from ${detail.space_name}`);
      navigate({ view: "space", spaceId: detail.space_id }, true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        invalidateSpaceCache(detail.space_id);
        toast.success(`Removed “${detail.title}” from ${detail.space_name}`);
        navigate({ view: "space", spaceId: detail.space_id }, true);
        return;
      }
      toast.error((err as Error).message || "Could not remove calculator.");
    } finally {
      setRemoving(false);
    }
  };
  const handleCopyLink = async () => {
    if (!detail) return;
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/scenarios/${encodeURIComponent(detail.scenario_id)}`,
      );
      setCopiedLink(true);
      toast.success(`Link copied — teammates in ${detail.space_name} can open it`);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      toast.error("Could not copy link.");
    }
  };
  const [exporting, setExporting] = useState(false);
  const handleExportExcel = async () => {
    if (!detail || exporting) return;
    setExporting(true);
    try {
      const res = await scenariosApi.exportExcel(detail.scenario_id, {
        values,
        note: activeCaseName !== "Base case" ? activeCaseName : hasChanges ? "Custom adjustments" : "",
        post_message: true,
      });
      if (res.saved) {
        toast.success(`Downloaded ${res.filename} and saved a copy in ${detail.space_name}`);
      } else {
        toast.success(
          res.saveReason ? `Downloaded ${res.filename}. ${res.saveReason}` : `Downloaded ${res.filename}`,
        );
        if (res.saveReason)
          setDetail((prev) =>
            prev ? { ...prev, can_save_export: false, export_save_reason: res.saveReason } : prev,
          );
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not export to Excel.");
    } finally {
      setExporting(false);
    }
  };
  return { removing, handleRemoveFromRoom, handleCopyLink, exporting, handleExportExcel };
}

function useCaseCommands({
  navigate,
  detail,
  setDetail,
  values,
  activeCaseName,
  setCopiedLink,
  hasChanges,
  saving,
  executeSave,
}: UseCaseCommandsOptions) {
  const handleDeleteCase = async (nameToDelete: string) => {
    if (!detail || saving) return;
    if (
      !(await confirmDialog({
        title: `Remove saved case “${nameToDelete}”?`,
        body: "This creates a new version of the calculator.",
        confirm: "Remove",
        danger: true,
      }))
    )
      return;
    const remaining = (detail.document.cases ?? []).filter(
      (c) => c.name.toLowerCase() !== nameToDelete.toLowerCase(),
    );
    await executeSave({
      scenarioId: detail.scenario_id,
      kind: "delete_case",
      caseName: nameToDelete,
      payload: { cases: remaining, note: `Removed case "${nameToDelete}"`, base_version: detail.version },
    });
  };
  const { removing, handleRemoveFromRoom, handleCopyLink, exporting, handleExportExcel } = useCaseRemoval({
    navigate,
    detail,
    setDetail,
    values,
    activeCaseName,
    setCopiedLink,
    hasChanges,
    saving,
  });

  return { handleDeleteCase, removing, handleRemoveFromRoom, handleCopyLink, exporting, handleExportExcel };
}

export function useCaseActions({
  navigate,
  detail,
  setDetail,
  values,
  activeCaseName,
  setCopiedLink,
  engine,
  liveRun,
  liveResults,
  hasChanges,
  saving,
  executeSave,
}: UseCaseActionsOptions) {
  const { handleDeleteCase, removing, handleRemoveFromRoom, handleCopyLink, exporting, handleExportExcel } =
    useCaseCommands({
      navigate,
      detail,
      setDetail,
      values,
      activeCaseName,
      setCopiedLink,
      hasChanges,
      saving,
      executeSave,
    });
  const comparisonColumns = useMemo(() => {
    if (!detail || !engine) return [];
    const baseValues: Values = Object.fromEntries(
      detail.document.inputs.map((inp) => [inp.name, inp.default]),
    );
    const cols: {
      key: string;
      label: string;
      sub?: string;
      values: Values;
      results: ReturnType<Engine["results"]>;
    }[] = [
      {
        key: "__base__",
        label: "Base case",
        values: baseValues,
        results: engine.results(engine.run(baseValues)),
      },
      ...(detail.document.cases ?? []).map((c) => {
        const merged = { ...baseValues, ...c.values };
        return {
          key: c.name,
          label: c.name,
          sub: c.by?.name ? `Saved by ${plainAuthor(c.by.name)}` : c.note,
          values: merged,
          results: engine.results(engine.run(merged)),
        };
      }),
    ];
    const matchesSaved = cols.some((col) =>
      detail.document.inputs.every((inp) => valuesEqual(col.values[inp.name], values[inp.name])),
    );
    if (!matchesSaved && liveRun)
      cols.push({ key: "__current__", label: "Your sliders", sub: "Unsaved", values, results: liveResults });
    return cols;
  }, [detail, engine, values, liveRun, liveResults]);
  const variedComparisonInputs = useMemo(
    () =>
      !detail || comparisonColumns.length <= 1
        ? []
        : detail.document.inputs.filter((inp) =>
            comparisonColumns.some((col) => !valuesEqual(col.values[inp.name], inp.default)),
          ),
    [detail, comparisonColumns],
  );
  return {
    handleDeleteCase,
    removing,
    handleRemoveFromRoom,
    handleCopyLink,
    exporting,
    handleExportExcel,
    comparisonColumns,
    variedComparisonInputs,
  };
}
