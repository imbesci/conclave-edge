import { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatDateTime } from "@/lib/monitors/monitor-words";
import { type MonitorHistorySeries } from "@/lib/monitors/monitor-types";

const CURRENCY_SYM: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", JPY: "¥" };

function formatTick(v: number, kind: string | null, currency: string | null): string {
  if (!Number.isFinite(v)) return "";
  if (kind === "percent") return `${Number(v.toFixed(2))}%`;
  if (kind === "multiple") return `${Number(v.toFixed(2))}x`;
  if (kind === "amount" || (kind === "number" && Math.abs(v) >= 1_000_000)) {
    const sign = v < 0 ? "-" : "";
    const abs = Math.abs(v);
    const sym = currency ? (CURRENCY_SYM[currency] ?? `${currency} `) : "";
    if (abs >= 1e12) return `${sign}${sym}${(abs / 1e12).toFixed(1)}tn`;
    if (abs >= 1e9) return `${sign}${sym}${(abs / 1e9).toFixed(1)}bn`;
    if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(1)}m`;
    if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(0)}k`;
    return `${sign}${sym}${abs}`;
  }
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

function shortDate(iso: string): string {
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = bare ? new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3])) : new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function niceBounds(min: number, max: number): [number, number] {
  const rawSpan = max - min;
  const span = rawSpan > 0 ? rawSpan : Math.max(Math.abs(min) * 0.25, 1);
  const rawStep = span / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const lo = Math.floor((min - step * 0.35) / step) * step;
  const hi = Math.ceil((max + step * 0.35) / step) * step;
  return [Number(lo.toPrecision(10)), Number(hi.toPrecision(10))];
}

type MonitorTrendProps = {
  series: MonitorHistorySeries;
  currency: string | null;
  kind: string | null;
  isRating: boolean;
  chartData: { idx: number; label: string; value: number; shown: string; at: string; asOf: string | null }[];
  ratingLabelByValue: Map<number, string>;
  yDomain: [number, number];
};

function MonitorTrend({
  series,
  currency,
  kind,
  isRating,
  chartData,
  ratingLabelByValue,
  yDomain,
}: MonitorTrendProps) {
  return (
    <div className="mt-3 pt-2.5 border-t border-[var(--line)] min-w-0" data-testid="monitor-trend-chart">
      <div style={{ width: "100%", height: 175 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 2 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: "var(--muted-text)" }}
              tickLine={false}
              axisLine={{ stroke: "var(--line)" }}
              minTickGap={22}
            />
            <YAxis
              domain={yDomain}
              tick={{ fontSize: 11, fill: "var(--muted-text)" }}
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(v) =>
                isRating ? (ratingLabelByValue.get(Number(v)) ?? "") : formatTick(Number(v), kind, currency)
              }
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "var(--card)",
                border: "1px solid var(--line-strong)",
                borderRadius: "8px",
                fontSize: "12px",
                color: "var(--text)",
                boxShadow: "var(--shadow-float)",
              }}
              labelFormatter={(_label, payload) => {
                const row = payload?.[0]?.payload;
                if (!row) return "";
                return row.asOf
                  ? `As of ${row.asOf} (checked ${formatDateTime(row.at)})`
                  : `Checked ${formatDateTime(row.at)}`;
              }}
              formatter={(_val, _name, item) => [item?.payload?.shown ?? "", "Value"]}
            />
            {series.limits.map((lim, idx) => {
              const lastVal = chartData[chartData.length - 1]?.value;
              const placeBelow = lastVal !== undefined && lastVal > lim.value;
              return (
                <ReferenceLine
                  key={`${lim.type}-${lim.shown}-${idx}`}
                  y={lim.value}
                  stroke="var(--destructive)"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Limit ${lim.shown}`,
                    position: placeBelow ? "insideBottomLeft" : "insideTopLeft",
                    fill: "var(--alert-ink)",
                    fontSize: 11,
                  }}
                />
              );
            })}
            <Line
              type="monotone"
              dataKey="value"
              stroke="var(--brand-accent)"
              strokeWidth={2}
              dot={{ r: 3.5, fill: "var(--brand-accent)", strokeWidth: 0 }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function MonitorChart({
  series,
  currency,
}: {
  series: MonitorHistorySeries;
  currency: string | null;
}) {
  const numericPoints = useMemo(
    () =>
      series.points.filter(
        (p) => p.value !== null && Number.isFinite(p.value) && p.kind !== "date" && p.kind !== "text",
      ),
    [series.points],
  );

  const kind =
    numericPoints[numericPoints.length - 1]?.kind ?? series.points[series.points.length - 1]?.kind ?? null;
  const isRating = kind === "rating";

  const chartData = useMemo(
    () =>
      numericPoints.map((p, idx) => ({
        idx,
        label: p.as_of ? shortDate(p.as_of) : shortDate(p.at),
        value: p.value as number,
        shown: p.shown,
        at: p.at,
        asOf: p.as_of,
      })),
    [numericPoints],
  );

  const ratingLabelByValue = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of numericPoints) {
      if (p.value !== null) map.set(p.value, p.shown);
    }
    for (const l of series.limits) {
      map.set(l.value, l.shown);
    }
    return map;
  }, [numericPoints, series.limits]);

  const yDomain = useMemo<[number, number]>(() => {
    const vals = [...chartData.map((d) => d.value), ...series.limits.map((l) => l.value)];
    if (vals.length === 0) return [0, 1];
    return niceBounds(Math.min(...vals), Math.max(...vals));
  }, [chartData, series.limits]);

  if (numericPoints.length === 0) {
    if (series.points.length === 0) return null;
    return (
      <div className="mt-3 pt-2.5 border-t border-[var(--line)] min-w-0">
        <div className="lbl mb-1.5">Reading history</div>
        <ul className="list-none p-0 m-0 flex flex-col gap-[5px] text-[12.5px]">
          {series.points
            .slice(-8)
            .reverse()
            .map((p, i) => (
              <li
                key={`${p.at}-${i}`}
                className="flex justify-between gap-2.5 px-2 py-1 rounded-md bg-[var(--surface-subtle)]"
              >
                <strong>{p.shown}</strong>
                <span className="lbl">{p.as_of ? `As of ${p.as_of}` : formatDateTime(p.at)}</span>
              </li>
            ))}
        </ul>
      </div>
    );
  }

  return (
    <MonitorTrend
      series={series}
      currency={currency}
      kind={kind}
      isRating={isRating}
      chartData={chartData}
      ratingLabelByValue={ratingLabelByValue}
      yDomain={yDomain}
    />
  );
}
