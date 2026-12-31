import type { ChartSpec } from "@/lib/api";
import { BarChart3, Maximize2, Table2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type ChartHeadProps = {
  showExpand: boolean;
  onExpand: (() => void) | undefined;
  chart: ChartSpec;
  viewMode: "table" | "chart";
  setViewMode: Dispatch<SetStateAction<"table" | "chart">>;
  exportCsv: () => void;
  downloadSvg: () => void;
};
export function ChartHead({
  showExpand,
  onExpand,
  chart,
  viewMode,
  setViewMode,
  exportCsv,
  downloadSvg,
}: ChartHeadProps) {
  return (
    <div className="chart-head">
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
          <BarChart3 size={15} color="var(--brand-accent)" />
          <b className="chart-title">{chart.title || "Interactive Chart"}</b>
          <span className="chart-kind">{chart.type.replace("_", " ")}</span>
        </div>
        {chart.subtitle && (
          <div className="lbl" style={{ marginTop: 2 }}>
            {chart.subtitle}
          </div>
        )}
      </div>
      <div className="chart-actions">
        <button
          className="btn small"
          type="button"
          title={viewMode === "chart" ? "Show data table" : "Show chart"}
          onClick={() => setViewMode((m) => (m === "chart" ? "table" : "chart"))}
        >
          {viewMode === "chart" ? <Table2 size={13} /> : <BarChart3 size={13} />}
          {viewMode === "chart" ? "Data" : "Chart"}
        </button>
        <button className="btn small" type="button" title="Export CSV" onClick={exportCsv}>
          CSV
        </button>
        {viewMode === "chart" && (
          <button className="btn small" type="button" title="Download SVG" onClick={downloadSvg}>
            SVG
          </button>
        )}
        {showExpand && onExpand && (
          <button className="btn small" type="button" title="Open in Artifact Drawer" onClick={onExpand}>
            <Maximize2 size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
