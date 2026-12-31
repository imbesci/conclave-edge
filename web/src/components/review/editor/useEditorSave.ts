import type { Artifact, DiffResult, ChartSpec } from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import { reviewApi } from "@/lib/review/review-api";
import { type Dispatch, type SetStateAction, type RefObject, useState } from "react";
import { toast } from "sonner";
import { DEFAULT_COLORS } from "./direct-editor-constants";

type UseEditorSaveOptions = {
  spaceId: string;
  artifact: Artifact;
  onSaved: (created: Artifact) => void;
  onShowDiff: (diff: DiffResult) => void;
  isChart: boolean;
  content: string;
  chart: ChartSpec;
  setChart: Dispatch<SetStateAction<ChartSpec>>;
  title: string;
  dirtyRef: RefObject<boolean>;
  note: string;
  saving: boolean;
  setSaving: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
};

type UseConflictSavingOptions = {
  spaceId: string;
  artifact: Artifact;
  onSaved: (created: Artifact) => void;
  onShowDiff: (diff: DiffResult) => void;
  isChart: boolean;
  content: string;
  chart: ChartSpec;
  setChart: Dispatch<SetStateAction<ChartSpec>>;
  title: string;
  dirtyRef: RefObject<boolean>;
  note: string;
  saving: boolean;
  setSaving: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
};

function useConflictSaving({
  spaceId,
  artifact,
  onSaved,
  onShowDiff,
  isChart,
  content,
  chart,
  setChart,
  title,
  dirtyRef,
  note,
  saving,
  setSaving,
  setError,
}: UseConflictSavingOptions) {
  const [conflict, setConflict] = useState<{ reason: string; artifactId: string; version: number } | null>(
    null,
  );
  const save = async (overwrite = false) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    if (!overwrite) setConflict(null);
    try {
      const payloadContent = isChart ? JSON.stringify(chart) : content;
      const created = await reviewApi.saveDirectEdit(spaceId, artifact.artifact_id, {
        content: payloadContent,
        title: title.trim() || undefined,
        note: note.trim(),
        overwrite,
      });
      dirtyRef.current = false;
      toast.success(`Saved as v${created.version ?? (artifact.version ?? 1) + 1}`);
      onSaved(created);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.detail?.error === "newer_version") {
        setConflict({
          reason: err.detail.reason || "Someone saved a newer version while you were editing.",
          artifactId: err.detail.artifact_id,
          version: err.detail.version,
        });
      } else {
        const msg = (err as Error).message || "Could not save edits";
        setError(msg);
        toast.error(msg);
      }
    } finally {
      setSaving(false);
    }
  };
  const [comparing, setComparing] = useState(false);
  const compareWithLatest = async () => {
    if (!conflict || comparing) return;
    setComparing(true);
    try {
      const diff = await reviewApi.compareDraft(
        spaceId,
        conflict.artifactId,
        isChart ? JSON.stringify(chart) : content,
      );
      onShowDiff(diff);
    } catch (err) {
      toast.error((err as Error).message || "Could not compare versions");
    } finally {
      setComparing(false);
    }
  };
  const xKey = chart.xKey || "label";
  const addSeries = () => {
    if (chart.series.length >= 8) {
      toast.error("Charts support up to 8 series.");
      return;
    }
    const idx = chart.series.length + 1;
    let key = `series_${idx}`;
    while (chart.series.some((s) => s.key === key) || key === xKey)
      key = `series_${idx}_${chart.series.length}`;
    const color = DEFAULT_COLORS[chart.series.length % DEFAULT_COLORS.length]!;
    setChart((prev) => ({
      ...prev,
      series: [...prev.series, { key, label: `Series ${idx}`, color }],
      data: prev.data.map((row) => ({ ...row, [key]: 0 })),
    }));
  };
  return { conflict, save, comparing, compareWithLatest, xKey, addSeries };
}

export function useEditorSave({
  spaceId,
  artifact,
  onSaved,
  onShowDiff,
  isChart,
  content,
  chart,
  setChart,
  title,
  dirtyRef,
  note,
  saving,
  setSaving,
  setError,
}: UseEditorSaveOptions) {
  const { conflict, save, comparing, compareWithLatest, xKey, addSeries } = useConflictSaving({
    spaceId,
    artifact,
    onSaved,
    onShowDiff,
    isChart,
    content,
    chart,
    setChart,
    title,
    dirtyRef,
    note,
    saving,
    setSaving,
    setError,
  });
  const removeSeries = (key: string) => {
    if (chart.series.length <= 1) return;
    setChart((prev) => ({
      ...prev,
      series: prev.series.filter((s) => s.key !== key),
      data: prev.data.map((row) => {
        const copy = { ...row };
        delete copy[key];
        return copy;
      }),
    }));
  };
  const addRow = () => {
    if (chart.data.length >= 200) {
      toast.error("Charts support up to 200 data points.");
      return;
    }
    const row: Record<string, any> = { [xKey]: `Point ${chart.data.length + 1}` };
    for (const s of chart.series) row[s.key] = 0;
    setChart((prev) => ({ ...prev, data: [...prev.data, row] }));
  };
  return { conflict, save, comparing, compareWithLatest, xKey, addSeries, removeSeries, addRow };
}
