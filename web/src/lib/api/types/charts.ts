export type ChartSeriesSpec = { key: string; label: string; color?: string };

export type ChartSpec = {
  type: "bar" | "grouped_bar" | "stacked_bar" | "line" | "area" | "waterfall" | "scatter" | "donut";
  title?: string;
  subtitle?: string;
  xKey?: string;
  yLabel?: string;
  valuePrefix?: string;
  valueSuffix?: string;
  series: ChartSeriesSpec[];
  data: Record<string, any>[];
};
