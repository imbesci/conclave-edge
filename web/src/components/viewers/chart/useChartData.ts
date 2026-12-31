import type { ArtifactComment, ChartSpec } from "@/lib/api";
import { waterfallTotals } from "@/lib/files/chart-spec";
import type { ChartAnchor } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, useRef, useMemo } from "react";
import { PALETTE } from "./inline-chart-constants";

type UseChartDataOptions = {
  comments: ArtifactComment[] | undefined;
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  chart: ChartSpec | null;
  hiddenKeys: Set<string>;
  setPickedAnchor: Dispatch<SetStateAction<ChartAnchor | null>>;
};
export function useChartData({
  comments,
  onRequestComment,
  chart,
  hiddenKeys,
  setPickedAnchor,
}: UseChartDataOptions) {
  const containerRef = useRef<HTMLDivElement>(null);

  const openChartComments = useMemo(
    () => (comments ?? []).filter((c) => c.status === "open" && !c.deleted_at && c.anchor?.kind === "chart"),
    [comments],
  );

  const pickPoint = (seriesLabel?: string, pointLabel?: string | number) => {
    if (!onRequestComment) return;
    if (!seriesLabel && (pointLabel === undefined || pointLabel === "")) return;
    const quote = [seriesLabel, pointLabel].filter((v) => v !== undefined && v !== "").join(", ");
    setPickedAnchor({
      kind: "chart",
      ...(seriesLabel ? { series: seriesLabel } : {}),
      ...(pointLabel !== undefined && pointLabel !== "" ? { point: pointLabel } : {}),
      ...(quote ? { quote } : {}),
    });
  };

  const seriesWithColors = useMemo(
    () =>
      (chart?.series ?? []).map((s, i) => ({
        ...s,
        color: s.color ?? PALETTE[i % PALETTE.length]!,
      })),
    [chart],
  );

  const visibleSeries = useMemo(
    () => seriesWithColors.filter((s) => !hiddenKeys.has(s.key)),
    [seriesWithColors, hiddenKeys],
  );

  const xKey = useMemo(() => {
    if (!chart) return "label";
    if (chart.xKey) return chart.xKey;
    const first = chart.data[0] ?? {};
    const seriesKeys = new Set(chart.series.map((s) => s.key));
    return Object.keys(first).find((k) => !seriesKeys.has(k)) ?? Object.keys(first)[0] ?? "label";
  }, [chart]);

  const waterfallData = useMemo(() => {
    if (!chart || chart.type !== "waterfall") return [];
    const key = seriesWithColors[0]?.key ?? "";
    const labels = chart.data.map((row, idx) => String(row[xKey] ?? `#${idx + 1}`));
    const values = chart.data.map((row) => Number(row[key] ?? 0));
    const marks = chart.data.map((row) => {
      if (key !== "isTotal" && row["isTotal"] !== undefined && row["isTotal"] !== null)
        return Boolean(row["isTotal"]);
      return key !== "total" && row["total"] === true ? true : undefined;
    });
    const totals = waterfallTotals(labels, values, marks);
    let running = 0;
    return values.map((val, idx) => {
      const isTotal = totals[idx]!;
      const base = isTotal ? 0 : val >= 0 ? running : running + val;
      running = isTotal ? val : running + val;
      return {
        label: labels[idx]!,
        base,
        value: isTotal ? val : Math.abs(val),
        raw: val,
        color: isTotal ? "#2563eb" : val >= 0 ? "#059669" : "#e11d48",
      };
    });
  }, [chart, seriesWithColors, xKey]);
  return { containerRef, openChartComments, pickPoint, seriesWithColors, visibleSeries, xKey, waterfallData };
}
