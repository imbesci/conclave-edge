import type { Artifact, ChartSpec } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { DataPointsTable } from "./DataPointsTable";
import { useEditorSave } from "./useEditorSave";
import { DEFAULT_COLORS, INPUT_CLS } from "./direct-editor-constants";
import { Button } from "@/components/ui/Button";
import { InlineChart } from "@/components/viewers/chart/InlineChart";
import { Plus, Trash2 } from "lucide-react";

export const CHART_TYPES: { id: ChartSpec["type"]; label: string }[] = [
  { id: "bar", label: "Bar" },
  { id: "grouped_bar", label: "Grouped bar" },
  { id: "stacked_bar", label: "Stacked bar" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "waterfall", label: "Waterfall" },
  { id: "scatter", label: "Scatter" },
  { id: "donut", label: "Donut" },
];
export type ChartDataEditorProps = {
  artifact: Artifact;
  chart: ChartSpec;
  setChart: Dispatch<SetStateAction<ChartSpec>>;
  setTitle: Dispatch<SetStateAction<string>>;
  editorSave: ReturnType<typeof useEditorSave>;
  removeRow: (rowIdx: number) => void;
};
type ChartSeriesTableProps = {
  chart: ChartSpec;
  setChart: Dispatch<SetStateAction<ChartSpec>>;
  addSeries: () => void;
  removeSeries: (key: string) => void;
};

function ChartSeriesTable({ chart, setChart, addSeries, removeSeries }: ChartSeriesTableProps) {
  return (
    <div className="flex flex-col gap-2 border-b border-[var(--line)] p-3">
      <div className="flex items-center justify-between">
        <strong className="text-[12.5px]">Series</strong>
        <Button size="sm" variant="outline" onClick={addSeries}>
          <Plus size={12} />
          Add series
        </Button>
      </div>
      <div className="flex flex-col gap-1.5">
        {chart.series.map((s, i) => (
          <div key={s.key} className="flex items-center gap-2">
            <input
              type="color"
              aria-label={`Color for ${s.label}`}
              value={s.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length]}
              onChange={(e) => {
                const color = e.target.value;
                setChart((prev) => ({
                  ...prev,
                  series: prev.series.map((x) => (x.key === s.key ? { ...x, color } : x)),
                }));
              }}
              className="size-7 cursor-pointer border-0 bg-transparent"
            />
            <input
              className={`${INPUT_CLS} flex-1`}
              value={s.label}
              aria-label={`Name for series ${i + 1}`}
              onChange={(e) => {
                const label = e.target.value;
                setChart((prev) => ({
                  ...prev,
                  series: prev.series.map((x) => (x.key === s.key ? { ...x, label } : x)),
                }));
              }}
            />
            {chart.series.length > 1 && (
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove ${s.label}`}
                onClick={() => removeSeries(s.key)}
              >
                <Trash2 size={13} />
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChartDataEditor({
  artifact,
  chart,
  setChart,
  setTitle,
  editorSave,
  removeRow,
}: ChartDataEditorProps) {
  const { xKey, addSeries, removeSeries, addRow } = editorSave;

  return (
    <div className="flex flex-1 flex-col overflow-auto">
      <div className="border-b border-[var(--line)] p-3">
        <InlineChart spec={chart} />
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2 border-b border-[var(--line)] p-3">
        {(
          [
            ["Chart title", "title"],
            ["Subtitle", "subtitle"],
            ["Y-axis label", "yLabel"],
            ["Value prefix (e.g. $)", "valuePrefix"],
            ["Value suffix (e.g. x, %)", "valueSuffix"],
          ] as const
        ).map(([lbl, key]) => (
          <label key={key} className="flex flex-col gap-1 text-[12px]">
            <span className="lbl">{lbl}</span>
            <input
              className={INPUT_CLS}
              value={chart[key] ?? ""}
              onChange={(e) => {
                const val = e.target.value;
                setChart((prev) => ({ ...prev, [key]: val }));
                if (key === "title") setTitle(val || artifact.name);
              }}
            />
          </label>
        ))}
        <label className="flex flex-col gap-1 text-[12px]">
          <span className="lbl">Chart type</span>
          <select
            className={INPUT_CLS}
            value={chart.type}
            onChange={(e) => setChart((prev) => ({ ...prev, type: e.target.value as ChartSpec["type"] }))}
          >
            {CHART_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ChartSeriesTable chart={chart} setChart={setChart} addSeries={addSeries} removeSeries={removeSeries} />

      <DataPointsTable chart={chart} setChart={setChart} xKey={xKey} addRow={addRow} removeRow={removeRow} />
    </div>
  );
}
