import { MapPin, MessageSquarePlus } from "lucide-react";
import { type Dispatch, type SetStateAction, useMemo, useState } from "react";

import type { ArtifactComment, ChartSpec } from "@/lib/api";
import { parseChartSpec } from "@/lib/files/chart-spec";
import type { ChartAnchor } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { useChartData } from "./useChartData";
import { useChartBody } from "./useChartBody";
import { ChartHead } from "./ChartHead";
import { ChartDataTable } from "./ChartDataTable";

export { parseChartSpec };

type InlineChartProps = {
  spec: ChartSpec | string | null | undefined;
  compact?: boolean;
  showExpand?: boolean;
  onExpand?: () => void;
  comments?: ArtifactComment[];
  activeCommentId?: string | null;
  onRequestComment?: (anchor: ChartAnchor) => void;
  onClickCommentMark?: (commentId: string) => void;
  bare?: number;
};

type ChartSelectBarProps = {
  onRequestComment: (anchor: ChartAnchor) => void;
  pickedAnchor: ChartAnchor;
  setPickedAnchor: Dispatch<SetStateAction<ChartAnchor | null>>;
};

function ChartSelectBar({ onRequestComment, pickedAnchor, setPickedAnchor }: ChartSelectBarProps) {
  return (
    <div
      className="review-select-bar"
      style={{ borderRadius: 8, marginTop: 6, border: "1px solid var(--line)" }}
    >
      <span className="review-anchor-pill">
        <MapPin size={11} />
        {pickedAnchor.quote || pickedAnchor.series || String(pickedAnchor.point ?? "")}
      </span>
      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          className="btn primary small"
          onClick={() => {
            onRequestComment(pickedAnchor);
            setPickedAnchor(null);
          }}
        >
          <MessageSquarePlus size={12} />
          Comment
        </button>
        <button type="button" className="btn small" onClick={() => setPickedAnchor(null)}>
          Clear
        </button>
      </div>
    </div>
  );
}

function useChartActions(
  chart: ChartSpec,
  setHiddenKeys: Dispatch<SetStateAction<Set<string>>>,
  seriesWithColors: { color: string; key: string; label: string }[],
  xKey: string,
) {
  const toggleSeries = (key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (seriesWithColors.length - next.size > 1) next.add(key);
      return next;
    });
  };

  const exportCsv = () => {
    const cols = [xKey, ...chart.series.map((s) => s.key)];
    const esc = (v: unknown) => {
      if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
      let s = String(v ?? "");
      const isPlainNegative = /^-\d+(?:\.\d+)?$/.test(s);
      if (!isPlainNegative && (/^[=+\-@]/.test(s.trimStart()) || /^[\t\r\n]/.test(s))) {
        s = `'${s}`;
      }
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [cols.map(esc).join(","), ...chart.data.map((r) => cols.map((k) => esc(r[k])).join(","))];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(chart.title || "chart").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return { toggleSeries, exportCsv };
}

type ChartLegendProps = {
  hiddenKeys: Set<string>;
  seriesWithColors: { color: string; key: string; label: string }[];
  toggleSeries: (key: string) => void;
};

function ChartLegend({ hiddenKeys, seriesWithColors, toggleSeries }: ChartLegendProps) {
  return (
    <div className="chart-legend" role="group" aria-label="Chart series">
      {seriesWithColors.map((s) => (
        <button
          key={s.key}
          className={cn("chart-legend-btn", hiddenKeys.has(s.key) && "hidden-series")}
          type="button"
          onClick={() => toggleSeries(s.key)}
        >
          <span className="chart-swatch" style={{ background: s.color }} />
          <span>{s.label}</span>
        </button>
      ))}
    </div>
  );
}

type ChartCommentListProps = {
  activeCommentId: string | null | undefined;
  onClickCommentMark: (commentId: string) => void;
  openChartComments: ArtifactComment[];
};

function ChartCommentList({ activeCommentId, onClickCommentMark, openChartComments }: ChartCommentListProps) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
      {openChartComments.map((c) => (
        <button
          key={c.comment_id}
          type="button"
          className="review-anchor-pill is-clickable"
          style={
            activeCommentId === c.comment_id
              ? {
                  borderColor: "var(--brand-accent)",
                  background: "var(--accent-bg)",
                  color: "var(--brand-accent)",
                }
              : undefined
          }
          title={`${c.author_name || c.author}: ${c.body}`}
          onClick={() => onClickCommentMark(c.comment_id)}
        >
          <MapPin size={10} />
          {[c.anchor.series, c.anchor.point].filter((v) => v !== undefined && v !== "").join(", ") || "Chart"}
        </button>
      ))}
    </div>
  );
}

export function InlineChart({
  spec,
  compact = false,
  showExpand = false,
  onExpand,
  comments,
  activeCommentId,
  onRequestComment,
  onClickCommentMark,
  bare,
}: InlineChartProps) {
  const chart = useMemo(() => parseChartSpec(spec), [spec]);
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set());
  const [pickedAnchor, setPickedAnchor] = useState<ChartAnchor | null>(null);
  const chartData = useChartData({ comments, onRequestComment, chart, hiddenKeys, setPickedAnchor });
  const { containerRef, openChartComments, seriesWithColors, xKey } = chartData;

  if (!chart) return null;

  const prefix = chart.valuePrefix ?? "";
  const suffix = chart.valueSuffix ?? "";
  const height = bare ?? (compact ? 235 : 310);

  const { toggleSeries, exportCsv } = useChartActions(chart, setHiddenKeys, seriesWithColors, xKey);

  const { downloadSvg, renderChartBody } = useChartBody({
    compact,
    onRequestComment,
    bare,
    chart,
    chartData,
    prefix,
    suffix,
    height,
  });

  if (bare) return <div style={{ width: "100%", height }}>{renderChartBody()}</div>;

  return (
    <div className={cn("chart-card", compact && "compact")} data-testid="conclave-chart" ref={containerRef}>
      <ChartHead
        showExpand={showExpand}
        onExpand={onExpand}
        chart={chart}
        viewMode={viewMode}
        setViewMode={setViewMode}
        exportCsv={exportCsv}
        downloadSvg={downloadSvg}
      />

      {chart.type !== "waterfall" && chart.type !== "donut" && seriesWithColors.length > 1 && (
        <ChartLegend
          hiddenKeys={hiddenKeys}
          seriesWithColors={seriesWithColors}
          toggleSeries={toggleSeries}
        />
      )}

      {onRequestComment && pickedAnchor && (
        <ChartSelectBar
          onRequestComment={onRequestComment}
          pickedAnchor={pickedAnchor}
          setPickedAnchor={setPickedAnchor}
        />
      )}

      {openChartComments.length > 0 && onClickCommentMark && (
        <ChartCommentList
          activeCommentId={activeCommentId}
          onClickCommentMark={onClickCommentMark}
          openChartComments={openChartComments}
        />
      )}

      {viewMode === "table" ? (
        <ChartDataTable
          onRequestComment={onRequestComment}
          chart={chart}
          chartData={chartData}
          prefix={prefix}
          suffix={suffix}
        />
      ) : (
        <div style={{ width: "100%", height, marginTop: 4 }}>{renderChartBody()}</div>
      )}
    </div>
  );
}
