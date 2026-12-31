import { useMemo } from "react";

import type { ChartSpec } from "@/lib/api";
import { cn } from "@/lib/utils";
import { exactNumber } from "@/lib/format/figures";
import { pivot } from "@/lib/widgets/pivot";
import { formatAmount, formatBig, periodLabel } from "@/lib/widgets/amounts";
import { columnsOf, type Column } from "@/lib/widgets/columns";
import { type Row, type WidgetSpec } from "@/lib/widgets/widget-types";
import { InlineChart } from "../../viewers/chart/InlineChart";
import { PALETTE } from "../../viewers/chart/inline-chart-constants";

const CHART_HEIGHT = 210;

export function WidgetBlock({ spec, rows }: { spec: WidgetSpec; rows: Row[] }) {
  const columns = useMemo(() => columnsOf(spec), [spec]);
  const main = columns.find((c) => c.key === spec.value) ?? columns.find((c) => c.kind !== "text");
  const has = main && rows.some((r) => typeof r[main.key] === "number");
  if (!main || !has)
    return <p className="widget-note">Nothing to show. None of the records you can see match.</p>;
  if (spec.block === "number") return <NumberBlock spec={spec} row={rows[0]!} main={main} />;
  if (spec.block === "table") return <TableBlock spec={spec} rows={rows} columns={columns} />;
  return <ChartBlock spec={spec} rows={rows} main={main} />;
}

function NumberBlock({ spec, row, main }: { spec: WidgetSpec; row: Row; main: Column }) {
  const value = row[main.key];
  const days = spec.query?.compare_days;
  const change = days ? row[`${main.key}_change`] : undefined;
  const share = main.kind === "percent" ? undefined : row[`${main.key}_pct_change`];
  let since = "";
  if (days) {
    const when = days === 1 ? "since yesterday" : `in ${days} days`;
    if (typeof change !== "number") since = "Nothing earlier to compare with";
    else if (change === 0) since = `No change ${when}`;
    else {
      const sign = change > 0 ? "+" : "";
      const points =
        main.kind === "percent"
          ? `${sign}${formatAmount(change * 100)} points`
          : `${sign}${formatAmount(change)}`;
      since = `${points}${typeof share === "number" ? ` (${sign}${formatAmount(share, "percent")})` : ""} ${when}`;
    }
  }
  return (
    <div className="widget-number">
      <strong title={typeof value === "number" && main.kind !== "percent" ? exactNumber(value) : undefined}>
        {formatBig(value, main.kind)}
      </strong>
      {since && <span>{since}</span>}
    </div>
  );
}

function TableBlock({ spec, rows, columns }: { spec: WidgetSpec; rows: Row[]; columns: Column[] }) {
  return (
    <div className="widget-table">
      <table className="md-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={cn(c.kind !== "text" && "num")}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((c) => (
                <td key={c.key} className={cn(c.kind !== "text" && "num")}>
                  {c.key === "period"
                    ? periodLabel(row.period, spec.query?.series_by)
                    : c.kind === "text"
                      ? String(row[c.key] ?? "—")
                      : formatAmount(row[c.key], c.kind)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChartBlock({ spec, rows, main }: { spec: WidgetSpec; rows: Row[]; main: Column }) {
  const group = spec.query?.group_by?.[0];
  const by = spec.query?.series_by;
  const { chart, legend } = useMemo(() => {
    const scale = main.kind === "percent" ? 100 : 1;
    const amount = (v: unknown) => (typeof v === "number" ? v * scale : null);
    const valueSuffix = main.kind === "percent" ? "%" : "";
    let made: ChartSpec;
    let names: string[] = [];
    if (spec.block === "line" && group) {
      const split = pivot(rows, group, main.key);
      names = split.names;
      made = {
        type: "line",
        xKey: "period",
        valueSuffix,
        series: names.map((label, i) => ({ key: `g${i}`, label })),
        data: split.data.map((r) => ({
          period: periodLabel(r.period, by),
          ...Object.fromEntries(names.map((_n, i) => [`g${i}`, amount(r[`g${i}`])])),
        })),
      } as ChartSpec;
    } else {
      const xKey = spec.block === "line" ? "period" : group!;
      const label = (r: Row) => (xKey === "period" ? periodLabel(r.period, by) : String(r[xKey] ?? "None"));
      const ordered =
        spec.block === "line"
          ? [...rows].sort((a, b) => String(a.period).localeCompare(String(b.period)))
          : rows;
      if (spec.block === "donut") names = rows.map(label);
      made = {
        type: spec.block,
        xKey: "name",
        valueSuffix,
        series: [{ key: "value", label: main.label }],
        data: ordered.map((r) => ({ name: label(r), value: amount(r[main.key]) })),
      } as ChartSpec;
    }
    return { chart: made, legend: names };
  }, [spec, rows, main, group, by]);
  const picture = <InlineChart spec={chart} bare={CHART_HEIGHT} />;
  if (!legend.length) return picture;
  return (
    <div className={cn("widget-chart", spec.block === "donut" && "is-donut")}>
      {picture}
      <ul className="widget-legend">
        {legend.map((name, i) => (
          <li key={name}>
            <i style={{ background: PALETTE[i % PALETTE.length] }} />
            <span>{name}</span>
            {spec.block === "donut" && <b>{formatAmount(rows[i]?.[main.key], main.kind)}</b>}
          </li>
        ))}
      </ul>
    </div>
  );
}
