import type { ChartSpec } from "@/lib/api";
import type { ChartAnchor } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { fmtExact } from "./inline-chart-helpers";
import { useChartData } from "./useChartData";

type ChartDataTableProps = {
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  chart: ChartSpec;
  chartData: ReturnType<typeof useChartData>;
  prefix: string;
  suffix: string;
};
export function ChartDataTable({ onRequestComment, chart, chartData, prefix, suffix }: ChartDataTableProps) {
  const { openChartComments, pickPoint, xKey } = chartData;

  return (
    <div className="md-table-wrap" style={{ margin: "6px 0 0", maxHeight: 280, overflow: "auto" }}>
      <table className="md-table">
        <thead>
          <tr>
            <th>{xKey}</th>
            {chart.series.map((s) => (
              <th key={s.key} className="num">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {chart.data.map((row, idx) => {
            const ptLabel = String(row[xKey] ?? "");
            const rowHasComment = openChartComments.some((c) => String(c.anchor?.point ?? "") === ptLabel);
            return (
              <tr key={idx} className={cn(rowHasComment && "review-commented-row")}>
                <td>{ptLabel}</td>
                {chart.series.map((s) => (
                  <td
                    key={s.key}
                    className="num"
                    style={onRequestComment ? { cursor: "pointer" } : undefined}
                    title={onRequestComment ? `Click to comment on ${s.label}, ${ptLabel}` : undefined}
                    onClick={() => pickPoint(s.label, ptLabel)}
                  >
                    {row[s.key] !== undefined && row[s.key] !== null && String(row[s.key]).trim() !== ""
                      ? fmtExact(Number(row[s.key]), prefix, suffix)
                      : "—"}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
