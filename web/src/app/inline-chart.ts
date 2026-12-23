import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from "@angular/core";

import type { ChartSeriesSpec, ChartSpec } from "./api";
import { IconComponent } from "./ui";

const ALLOWED_TYPES = new Set([
  "bar",
  "grouped_bar",
  "stacked_bar",
  "line",
  "area",
  "waterfall",
  "scatter",
  "donut",
]);

const PALETTE = [
  "#2563eb", // institutional cobalt
  "#059669", // emerald
  "#d97706", // amber
  "#7c3aed", // violet
  "#e11d48", // rose
  "#0891b2", // cyan
  "#4f46e5", // indigo
  "#65a30d", // olive
];

export function parseChartSpec(
  raw: string | ChartSpec | null | undefined,
): ChartSpec | null {
  if (!raw) return null;
  let obj: any = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("{")) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  if (typeof obj.type !== "string" || !ALLOWED_TYPES.has(obj.type)) return null;
  if (!Array.isArray(obj.data) || obj.data.length === 0 || obj.data.length > 500)
    return null;
  if (!Array.isArray(obj.series) || obj.series.length === 0 || obj.series.length > 12)
    return null;
  const series: ChartSeriesSpec[] = [];
  for (const s of obj.series) {
    if (!s || typeof s !== "object" || typeof s.key !== "string" || !s.key.trim())
      return null;
    series.push({
      key: s.key.trim(),
      label: typeof s.label === "string" && s.label.trim() ? s.label.trim() : s.key.trim(),
      color: typeof s.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(s.color.trim())
        ? s.color.trim()
        : undefined,
    });
  }
  // Ensure numeric values are finite (never NaN/Infinity).
  for (const row of obj.data) {
    if (!row || typeof row !== "object") return null;
    for (const s of series) {
      const v = row[s.key];
      if (v !== undefined && v !== null && v !== "") {
        const n = Number(v);
        if (!Number.isFinite(n)) return null;
      }
    }
  }
  return {
    type: obj.type,
    title: typeof obj.title === "string" ? obj.title : undefined,
    subtitle: typeof obj.subtitle === "string" ? obj.subtitle : undefined,
    xKey: typeof obj.xKey === "string" && obj.xKey.trim() ? obj.xKey.trim() : undefined,
    yLabel: typeof obj.yLabel === "string" ? obj.yLabel : undefined,
    valuePrefix: typeof obj.valuePrefix === "string" ? obj.valuePrefix : "",
    valueSuffix: typeof obj.valueSuffix === "string" ? obj.valueSuffix : "",
    series,
    data: obj.data,
  };
}

function niceTicks(minVal: number, maxVal: number, count = 5): { min: number; max: number; ticks: number[] } {
  let lo = Math.min(minVal, 0);
  let hi = Math.max(maxVal, 0);
  if (lo === hi) {
    hi = lo === 0 ? 10 : lo + Math.abs(lo) * 0.25;
  }
  const span = hi - lo;
  const rawStep = span / Math.max(1, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step * 0.001; v += step) {
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toFixed(6)));
  }
  return { min: niceMin, max: niceMax, ticks };
}

function fmtCompact(v: number, prefix = "", suffix = ""): string {
  const abs = Math.abs(v);
  let num: string;
  if (abs >= 1e9) num = `${(v / 1e9).toFixed(2)}B`;
  else if (abs >= 1e6) num = `${(v / 1e6).toFixed(2)}M`;
  else if (abs >= 1e4) num = `${(v / 1e3).toFixed(1)}K`;
  else num = Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, "");
  return `${prefix}${num}${suffix}`;
}

function fmtExact(v: number, prefix = "", suffix = ""): string {
  const sign = v < 0 ? "−" : "";
  const abs = Math.abs(v);
  const formatted = Number.isInteger(abs)
    ? abs.toLocaleString()
    : abs.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return `${sign}${prefix}${formatted}${suffix}`;
}

type TooltipState = {
  x: number;
  y: number;
  heading: string;
  rows: { label: string; value: string; color: string }[];
};

@Component({
  selector: "conclave-chart",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    @if (chart(); as c) {
      <div class="chart-card" [class.compact]="compact()">
        <div class="chart-head">
          <div style="min-width: 0">
            <div style="display: flex; align-items: center; gap: 7px; flex-wrap: wrap">
              <conclave-icon name="chart" color="var(--brand-accent)" [size]="15" />
              <b class="chart-title">{{ c.title || "Interactive Chart" }}</b>
              <span class="chart-kind">{{ c.type.replace("_", " ") }}</span>
            </div>
            @if (c.subtitle) {
              <div class="lbl" style="margin-top: 2px">{{ c.subtitle }}</div>
            }
          </div>
          <div class="chart-actions">
            <button class="btn small" type="button" [title]="viewMode() === 'chart' ? 'Show data table' : 'Show chart'"
              (click)="viewMode.set(viewMode() === 'chart' ? 'table' : 'chart')">
              <conclave-icon [name]="viewMode() === 'chart' ? 'table' : 'chart'" [size]="13" />
              {{ viewMode() === "chart" ? "Data" : "Chart" }}
            </button>
            <button class="btn small" type="button" title="Export CSV" (click)="exportCsv(c)">CSV</button>
            @if (viewMode() === "chart") {
              <button class="btn small" type="button" title="Download SVG" (click)="downloadSvg(c)">SVG</button>
            }
            @if (showExpand()) {
              <button class="btn small" type="button" title="Open in Artifact Drawer" (click)="expand.emit()">
                <conclave-icon name="expand" [size]="13" />
              </button>
            }
          </div>
        </div>

        @if (c.type !== "waterfall" && c.type !== "donut" && c.series.length > 1) {
          <div class="chart-legend" role="group" aria-label="Chart series">
            @for (s of seriesWithColors(); track s.key) {
              <button class="chart-legend-btn" type="button" [class.hidden-series]="hiddenKeys().has(s.key)"
                (click)="toggleSeries(s.key)">
                <span class="chart-swatch" [style.background]="s.color"></span>
                <span>{{ s.label }}</span>
              </button>
            }
          </div>
        }

        @if (viewMode() === "table") {
          <div class="md-table-wrap" style="margin: 8px 0 0; max-height: 320px; overflow: auto">
            <table class="md-table">
              <thead>
                <tr>
                  <th>{{ xKey() }}</th>
                  @for (s of seriesWithColors(); track s.key) {
                    <th class="num">{{ s.label }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of c.data; track $index) {
                  <tr>
                    <td style="font-weight: 500">{{ row[xKey()] ?? ($index + 1) }}</td>
                    @for (s of seriesWithColors(); track s.key) {
                      <td class="num">{{ row[s.key] !== undefined && row[s.key] !== null ? fmtExact(Number(row[s.key]), c.valuePrefix, c.valueSuffix) : "—" }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div class="chart-stage" (mouseleave)="hovered.set(null)">
            @if (c.type === "donut") {
              <div class="chart-donut-wrap">
                <svg #svgEl [attr.viewBox]="'0 0 260 220'" class="chart-svg" style="max-width: 260px" role="img"
                  [attr.aria-label]="c.title || 'Donut chart'">
                  @for (sl of donutSlices(); track sl.idx) {
                    <path [attr.d]="sl.path" [attr.fill]="sl.color"
                      [attr.opacity]="hoverIdx() === null || hoverIdx() === sl.idx ? 1 : 0.45"
                      style="cursor: pointer; transition: opacity 120ms ease"
                      (mouseenter)="onDonutHover(sl, $event)" />
                  }
                  <text x="130" y="106" text-anchor="middle" class="chart-donut-total">
                    {{ fmtCompact(donutTotal(), c.valuePrefix, c.valueSuffix) }}
                  </text>
                  <text x="130" y="124" text-anchor="middle" class="chart-axis-txt">Total</text>
                </svg>
                <div class="chart-donut-legend">
                  @for (sl of donutSlices(); track sl.idx) {
                    <div class="chart-donut-row" [class.active]="hoverIdx() === sl.idx"
                      (mouseenter)="hoverIdx.set(sl.idx)" (mouseleave)="hoverIdx.set(null)">
                      <span class="chart-swatch" [style.background]="sl.color"></span>
                      <span style="flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ sl.label }}</span>
                      <b class="mono" style="font-size: 12px">{{ fmtExact(sl.value, c.valuePrefix, c.valueSuffix) }}</b>
                      <span class="lbl" style="width: 44px; text-align: right">{{ sl.pct.toFixed(1) }}%</span>
                    </div>
                  }
                </div>
              </div>
            } @else if (cartesian(); as g) {
              <svg #svgEl [attr.viewBox]="'0 0 ' + g.w + ' ' + g.h" class="chart-svg" role="img"
                [attr.aria-label]="c.title || 'Chart'">
                <!-- Horizontal grid lines + Y labels -->
                @for (t of g.yTicks; track t.val) {
                  <line [attr.x1]="g.padL" [attr.x2]="g.w - g.padR" [attr.y1]="t.y" [attr.y2]="t.y"
                    [attr.class]="t.val === 0 ? 'chart-zero' : 'chart-grid'" />
                  <text [attr.x]="g.padL - 8" [attr.y]="t.y + 4" text-anchor="end" class="chart-axis-txt">
                    {{ t.label }}
                  </text>
                }

                <!-- X axis labels -->
                @for (xl of g.xLabels; track xl.idx) {
                  <text [attr.x]="xl.x" [attr.y]="g.h - 10" text-anchor="middle" class="chart-axis-txt">
                    {{ xl.text }}
                  </text>
                }

                <!-- Hover guide line -->
                @if (hoverIdx() !== null && g.hoverX[hoverIdx()!] !== undefined) {
                  <line [attr.x1]="g.hoverX[hoverIdx()!]" [attr.x2]="g.hoverX[hoverIdx()!]"
                    [attr.y1]="g.padT" [attr.y2]="g.padT + g.plotH" class="chart-crosshair" />
                }

                <!-- Waterfall bars + connectors -->
                @if (c.type === "waterfall") {
                  @for (bar of g.waterfallBars; track bar.idx) {
                    @if (bar.connectorPath) {
                      <path [attr.d]="bar.connectorPath" class="chart-wf-conn" />
                    }
                    <rect [attr.x]="bar.x" [attr.y]="bar.y" [attr.width]="bar.w" [attr.height]="Math.max(2, bar.h)"
                      rx="3" [attr.fill]="bar.color"
                      [attr.opacity]="hoverIdx() === null || hoverIdx() === bar.idx ? 0.94 : 0.55" />
                    <text [attr.x]="bar.x + bar.w / 2" [attr.y]="bar.labelY" text-anchor="middle" class="chart-val-txt">
                      {{ bar.valLabel }}
                    </text>
                  }
                }

                <!-- Bar / grouped_bar / stacked_bar -->
                @if (c.type === "bar" || c.type === "grouped_bar" || c.type === "stacked_bar") {
                  @for (bar of g.bars; track $index) {
                    <rect [attr.x]="bar.x" [attr.y]="bar.y" [attr.width]="bar.w" [attr.height]="Math.max(1.5, bar.h)"
                      rx="3" [attr.fill]="bar.color"
                      [attr.opacity]="hoverIdx() === null || hoverIdx() === bar.rowIdx ? 0.94 : 0.5" />
                  }
                }

                <!-- Area / Line -->
                @if (c.type === "line" || c.type === "area") {
                  @for (ln of g.lines; track ln.key) {
                    @if (c.type === "area" && ln.areaPath) {
                      <path [attr.d]="ln.areaPath" [attr.fill]="ln.color" fill-opacity="0.14" />
                    }
                    <path [attr.d]="ln.linePath" fill="none" [attr.stroke]="ln.color" stroke-width="2.25"
                      stroke-linejoin="round" stroke-linecap="round" />
                    @for (pt of ln.points; track pt.rowIdx) {
                      <circle [attr.cx]="pt.x" [attr.cy]="pt.y"
                        [attr.r]="hoverIdx() === pt.rowIdx ? 5 : 3.2"
                        [attr.fill]="ln.color" stroke="var(--card)" stroke-width="1.5" />
                    }
                  }
                }

                <!-- Scatter -->
                @if (c.type === "scatter") {
                  @for (pt of g.scatterPoints; track $index) {
                    <circle [attr.cx]="pt.x" [attr.cy]="pt.y"
                      [attr.r]="hoverIdx() === pt.rowIdx ? 6.5 : 4.5"
                      [attr.fill]="pt.color" fill-opacity="0.85" stroke="var(--card)" stroke-width="1.5" />
                  }
                }

                <!-- Transparent hover hit columns -->
                @for (hit of g.hitBands; track hit.rowIdx) {
                  <rect [attr.x]="hit.x" [attr.y]="g.padT" [attr.width]="hit.w" [attr.height]="g.plotH"
                    fill="transparent" style="cursor: crosshair"
                    (mouseenter)="onBandHover(hit.rowIdx, $event)"
                    (mousemove)="onBandHover(hit.rowIdx, $event)" />
                }
              </svg>
            }

            @if (hovered(); as tip) {
              <div class="chart-tooltip" [style.left.px]="tip.x" [style.top.px]="tip.y">
                <div class="chart-tip-head">{{ tip.heading }}</div>
                @for (r of tip.rows; track r.label) {
                  <div class="chart-tip-row">
                    <span class="chart-swatch" [style.background]="r.color"></span>
                    <span style="flex: 1">{{ r.label }}</span>
                    <b class="mono">{{ r.value }}</b>
                  </div>
                }
              </div>
            }
          </div>
        }
      </div>
    }
  `,
})
export class InlineChartComponent {
  readonly spec = input.required<ChartSpec | string>();
  readonly compact = input(false);
  readonly showExpand = input(false);
  readonly expand = output<void>();

  protected readonly Math = Math;
  protected readonly Number = Number;
  protected readonly fmtCompact = fmtCompact;
  protected readonly fmtExact = fmtExact;

  protected readonly viewMode = signal<"chart" | "table">("chart");
  protected readonly hiddenKeys = signal<Set<string>>(new Set());
  protected readonly hoverIdx = signal<number | null>(null);
  protected readonly hovered = signal<TooltipState | null>(null);
  private readonly svgEl = viewChild<ElementRef<SVGSVGElement>>("svgEl");

  protected readonly chart = computed(() => parseChartSpec(this.spec()));

  protected readonly xKey = computed(() => {
    const c = this.chart();
    if (!c) return "label";
    if (c.xKey) return c.xKey;
    const first = c.data[0] ?? {};
    const seriesKeys = new Set(c.series.map((s) => s.key));
    return Object.keys(first).find((k) => !seriesKeys.has(k) && k !== "isTotal") ?? "label";
  });

  protected readonly seriesWithColors = computed(() => {
    const c = this.chart();
    if (!c) return [];
    return c.series.map((s, idx) => ({
      ...s,
      color: s.color ?? PALETTE[idx % PALETTE.length]!,
    }));
  });

  protected readonly visibleSeries = computed(() => {
    const hid = this.hiddenKeys();
    const all = this.seriesWithColors();
    const active = all.filter((s) => !hid.has(s.key));
    return active.length ? active : all;
  });

  protected readonly donutTotal = computed(() => {
    const c = this.chart();
    if (!c || c.type !== "donut") return 0;
    const k = c.series[0]!.key;
    return c.data.reduce((sum, r) => sum + Math.max(0, Number(r[k] ?? 0)), 0);
  });

  protected readonly donutSlices = computed(() => {
    const c = this.chart();
    if (!c || c.type !== "donut") return [];
    const k = c.series[0]!.key;
    const xk = this.xKey();
    const total = this.donutTotal() || 1;
    const cx = 130;
    const cy = 110;
    const ro = 86;
    const ri = 52;
    let angle = -Math.PI / 2;
    return c.data.map((row, idx) => {
      const value = Math.max(0, Number(row[k] ?? 0));
      const frac = value / total;
      const sweep = Math.min(frac * Math.PI * 2, Math.PI * 1.999);
      const a0 = angle;
      const a1 = angle + sweep;
      angle = a1;
      const large = sweep > Math.PI ? 1 : 0;
      const x0 = cx + ro * Math.cos(a0);
      const y0 = cy + ro * Math.sin(a0);
      const x1 = cx + ro * Math.cos(a1);
      const y1 = cy + ro * Math.sin(a1);
      const xi0 = cx + ri * Math.cos(a1);
      const yi0 = cy + ri * Math.sin(a1);
      const xi1 = cx + ri * Math.cos(a0);
      const yi1 = cy + ri * Math.sin(a0);
      const path = [
        `M ${x0.toFixed(2)} ${y0.toFixed(2)}`,
        `A ${ro} ${ro} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`,
        `L ${xi0.toFixed(2)} ${yi0.toFixed(2)}`,
        `A ${ri} ${ri} 0 ${large} 0 ${xi1.toFixed(2)} ${yi1.toFixed(2)}`,
        "Z",
      ].join(" ");
      return {
        idx,
        label: String(row[xk] ?? `Item ${idx + 1}`),
        value,
        pct: frac * 100,
        color: PALETTE[idx % PALETTE.length]!,
        path,
      };
    });
  });

  protected readonly cartesian = computed(() => {
    const c = this.chart();
    if (!c || c.type === "donut") return null;
    const w = 640;
    const h = this.compact() ? 240 : 300;
    const padL = 62;
    const padR = 20;
    const padT = 22;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const xk = this.xKey();
    const series = this.visibleSeries();
    const n = c.data.length;

    // Determine Y domain across chart kind.
    let minV = 0;
    let maxV = 0;
    const wfSteps: { start: number; end: number; delta: number; isTotal: boolean; label: string }[] = [];
    if (c.type === "waterfall") {
      const k = series[0]!.key;
      let running = 0;
      c.data.forEach((row, idx) => {
        const val = Number(row[k] ?? 0);
        const isTotal = Boolean(row["isTotal"]) || idx === 0;
        let start = running;
        let end = running + val;
        if (idx === 0) {
          start = 0;
          end = val;
          running = val;
        } else if (row["isTotal"]) {
          start = 0;
          end = val;
          running = val;
        } else {
          running = end;
        }
        minV = Math.min(minV, start, end);
        maxV = Math.max(maxV, start, end);
        wfSteps.push({
          start,
          end,
          delta: val,
          isTotal,
          label: String(row[xk] ?? `Step ${idx + 1}`),
        });
      });
    } else if (c.type === "stacked_bar") {
      for (const row of c.data) {
        let pos = 0;
        let neg = 0;
        for (const s of series) {
          const v = Number(row[s.key] ?? 0);
          if (v >= 0) pos += v;
          else neg += v;
        }
        minV = Math.min(minV, neg);
        maxV = Math.max(maxV, pos);
      }
    } else {
      for (const row of c.data) {
        for (const s of series) {
          const raw = row[s.key];
          if (raw === undefined || raw === null || raw === "") continue;
          const v = Number(raw);
          minV = Math.min(minV, v);
          maxV = Math.max(maxV, v);
        }
      }
    }

    const { min, max, ticks } = niceTicks(minV, maxV, 5);
    const span = max - min || 1;
    const yOf = (v: number) => padT + plotH - ((v - min) / span) * plotH;
    const yZero = yOf(0);

    const yTicks = ticks.map((val) => ({
      val,
      y: yOf(val),
      label: fmtCompact(val, c.valuePrefix, c.valueSuffix),
    }));

    const stepW = plotW / Math.max(1, n);
    const labelEvery = n > 10 ? Math.ceil(n / 8) : 1;
    const xLabels = c.data
      .map((row, idx) => ({
        idx,
        x: padL + stepW * idx + stepW / 2,
        text: String(row[xk] ?? idx + 1).slice(0, 16),
      }))
      .filter((_, idx) => idx % labelEvery === 0 || idx === n - 1);

    const hoverX = c.data.map((_, idx) => padL + stepW * idx + stepW / 2);
    const hitBands = c.data.map((_, rowIdx) => ({
      rowIdx,
      x: padL + stepW * rowIdx,
      w: stepW,
    }));

    const waterfallBars: {
      idx: number;
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
      valLabel: string;
      labelY: number;
      connectorPath: string | null;
    }[] = [];
    if (c.type === "waterfall") {
      const bw = Math.min(54, Math.max(14, stepW * 0.56));
      wfSteps.forEach((st, idx) => {
        const cx = padL + stepW * idx + stepW / 2;
        const x = cx - bw / 2;
        const yTop = yOf(Math.max(st.start, st.end));
        const yBot = yOf(Math.min(st.start, st.end));
        const color = st.isTotal
          ? "#2563eb"
          : st.delta >= 0
            ? "#059669"
            : "#e11d48";
        let connectorPath: string | null = null;
        if (idx > 0) {
          const prev = wfSteps[idx - 1]!;
          const prevRight = padL + stepW * (idx - 1) + stepW / 2 + bw / 2;
          const cy = yOf(prev.end);
          connectorPath = `M ${prevRight.toFixed(1)} ${cy.toFixed(1)} L ${x.toFixed(1)} ${cy.toFixed(1)}`;
        }
        const prefix = !st.isTotal && st.delta > 0 ? "+" : "";
        waterfallBars.push({
          idx,
          x,
          y: yTop,
          w: bw,
          h: Math.abs(yBot - yTop),
          color,
          valLabel: `${prefix}${fmtCompact(st.delta, c.valuePrefix, c.valueSuffix)}`,
          labelY: Math.max(padT + 10, yTop - 5),
          connectorPath,
        });
      });
    }

    const bars: { rowIdx: number; x: number; y: number; w: number; h: number; color: string }[] = [];
    if (c.type === "bar" || c.type === "grouped_bar") {
      const groupW = Math.min(stepW * 0.72, 84);
      const bw = Math.max(6, groupW / Math.max(1, series.length) - 2);
      const totalGroupW = bw * series.length + Math.max(0, series.length - 1) * 2;
      c.data.forEach((row, rowIdx) => {
        const startX = padL + stepW * rowIdx + (stepW - totalGroupW) / 2;
        series.forEach((s, si) => {
          const v = Number(row[s.key] ?? 0);
          const yv = yOf(v);
          bars.push({
            rowIdx,
            x: startX + si * (bw + 2),
            y: Math.min(yv, yZero),
            w: bw,
            h: Math.abs(yv - yZero),
            color: s.color,
          });
        });
      });
    } else if (c.type === "stacked_bar") {
      const bw = Math.min(54, Math.max(12, stepW * 0.56));
      c.data.forEach((row, rowIdx) => {
        const x = padL + stepW * rowIdx + (stepW - bw) / 2;
        let pos = 0;
        let neg = 0;
        for (const s of series) {
          const v = Number(row[s.key] ?? 0);
          if (v >= 0) {
            const yTop = yOf(pos + v);
            const yBot = yOf(pos);
            pos += v;
            bars.push({ rowIdx, x, y: yTop, w: bw, h: Math.abs(yBot - yTop), color: s.color });
          } else {
            const yTop = yOf(neg);
            const yBot = yOf(neg + v);
            neg += v;
            bars.push({ rowIdx, x, y: yTop, w: bw, h: Math.abs(yBot - yTop), color: s.color });
          }
        }
      });
    }

    const lines: {
      key: string;
      color: string;
      linePath: string;
      areaPath: string;
      points: { rowIdx: number; x: number; y: number }[];
    }[] = [];
    if (c.type === "line" || c.type === "area") {
      for (const s of series) {
        const pts: { rowIdx: number; x: number; y: number }[] = [];
        c.data.forEach((row, rowIdx) => {
          const raw = row[s.key];
          if (raw === undefined || raw === null || raw === "") return;
          pts.push({
            rowIdx,
            x: padL + stepW * rowIdx + stepW / 2,
            y: yOf(Number(raw)),
          });
        });
        if (!pts.length) continue;
        const linePath = pts
          .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(" ");
        const first = pts[0]!;
        const last = pts[pts.length - 1]!;
        const areaPath = `${linePath} L ${last.x.toFixed(1)} ${yZero.toFixed(1)} L ${first.x.toFixed(1)} ${yZero.toFixed(1)} Z`;
        lines.push({ key: s.key, color: s.color, linePath, areaPath, points: pts });
      }
    }

    const scatterPoints: { rowIdx: number; x: number; y: number; color: string }[] = [];
    if (c.type === "scatter") {
      c.data.forEach((row, rowIdx) => {
        const x = padL + stepW * rowIdx + stepW / 2;
        series.forEach((s) => {
          const raw = row[s.key];
          if (raw === undefined || raw === null || raw === "") return;
          scatterPoints.push({ rowIdx, x, y: yOf(Number(raw)), color: s.color });
        });
      });
    }

    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      yTicks,
      xLabels,
      hoverX,
      hitBands,
      waterfallBars,
      bars,
      lines,
      scatterPoints,
    };
  });

  protected toggleSeries(key: string) {
    this.hiddenKeys.update((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  protected onBandHover(rowIdx: number, ev: MouseEvent) {
    const c = this.chart();
    if (!c) return;
    this.hoverIdx.set(rowIdx);
    const row = c.data[rowIdx];
    if (!row) return;
    const stage = (ev.currentTarget as Element).closest(".chart-stage");
    const rect = stage?.getBoundingClientRect();
    const x = rect ? Math.min(rect.width - 170, Math.max(8, ev.clientX - rect.left + 12)) : 12;
    const y = rect ? Math.max(8, ev.clientY - rect.top - 10) : 12;
    const xk = this.xKey();
    const rows =
      c.type === "waterfall"
        ? [
            {
              label: this.visibleSeries()[0]!.label,
              value: fmtExact(Number(row[this.visibleSeries()[0]!.key] ?? 0), c.valuePrefix, c.valueSuffix),
              color: row["isTotal"] || rowIdx === 0 ? "#2563eb" : Number(row[this.visibleSeries()[0]!.key] ?? 0) >= 0 ? "#059669" : "#e11d48",
            },
          ]
        : this.visibleSeries()
            .filter((s) => row[s.key] !== undefined && row[s.key] !== null && row[s.key] !== "")
            .map((s) => ({
              label: s.label,
              value: fmtExact(Number(row[s.key]), c.valuePrefix, c.valueSuffix),
              color: s.color,
            }));
    this.hovered.set({
      x,
      y,
      heading: String(row[xk] ?? `Row ${rowIdx + 1}`),
      rows,
    });
  }

  protected onDonutHover(
    sl: { idx: number; label: string; value: number; pct: number; color: string },
    ev: MouseEvent,
  ) {
    const c = this.chart();
    if (!c) return;
    this.hoverIdx.set(sl.idx);
    const stage = (ev.currentTarget as Element).closest(".chart-stage");
    const rect = stage?.getBoundingClientRect();
    const x = rect ? Math.min(rect.width - 170, Math.max(8, ev.clientX - rect.left + 12)) : 12;
    const y = rect ? Math.max(8, ev.clientY - rect.top - 10) : 12;
    this.hovered.set({
      x,
      y,
      heading: sl.label,
      rows: [
        {
          label: `${sl.pct.toFixed(1)}%`,
          value: fmtExact(sl.value, c.valuePrefix, c.valueSuffix),
          color: sl.color,
        },
      ],
    });
  }

  protected exportCsv(c: ChartSpec) {
    const xk = this.xKey();
    const cols = [xk, ...c.series.map((s) => s.key)];
    const esc = (v: unknown) => {
      if (typeof v === "number" && Number.isFinite(v)) return String(v);
      let s = String(v ?? "");
      // Neutralize spreadsheet formula injection (including leading whitespace before `=`)
      // while keeping valid negative/positive numbers numeric (M11).
      const trimmed = s.trimStart();
      const isPlainNumber = /^[-+]?\d+(?:\.\d+)?$/.test(s.trim());
      if (!isPlainNumber && /^[=+\-@\t\r]/.test(trimmed)) s = `'${s}`;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      [xk, ...c.series.map((s) => s.label)].map(esc).join(","),
      ...c.data.map((r) => cols.map((k) => esc(r[k])).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const slug = (c.title || "chart").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "chart";
    Object.assign(document.createElement("a"), { href: url, download: `${slug}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  protected downloadSvg(c: ChartSpec) {
    const svg = this.svgEl()?.nativeElement;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    // Embed resolved theme colors and SVG class styles so standalone exported SVGs keep full styling.
    const cs = getComputedStyle(document.documentElement);
    const card = cs.getPropertyValue("--card").trim() || "#ffffff";
    const text = cs.getPropertyValue("--text").trim() || "#18181b";
    const muted = cs.getPropertyValue("--muted-text").trim() || "#63636c";
    const line = cs.getPropertyValue("--line").trim() || "#e4e4e7";
    const lineStrong = cs.getPropertyValue("--line-strong").trim() || "#d4d4d8";
    const styleEl = document.createElementNS("http://www.w3.org/2000/svg", "style");
    styleEl.textContent = [
      `svg{background:${card};font-family:system-ui,-apple-system,sans-serif}`,
      `.chart-grid{stroke:${line};stroke-width:1}`,
      `.chart-zero{stroke:${lineStrong};stroke-width:1.25}`,
      `.chart-axis-txt{fill:${muted};font-size:11px;font-family:system-ui,-apple-system,sans-serif}`,
      `.chart-val-txt{fill:${text};font-size:11px;font-weight:600;font-family:system-ui,-apple-system,sans-serif}`,
      `.chart-donut-total{fill:${text};font-size:18px;font-weight:700;font-family:system-ui,-apple-system,sans-serif}`,
      `.chart-wf-conn{fill:none;stroke:${lineStrong};stroke-dasharray:3 3;stroke-width:1}`,
      `.chart-crosshair{stroke:${lineStrong};stroke-dasharray:3 3;stroke-width:1}`,
    ].join("");
    const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bgRect.setAttribute("width", "100%");
    bgRect.setAttribute("height", "100%");
    bgRect.setAttribute("fill", card);
    // Replace var(--card) stroke references inside circles so external SVG viewers resolve them.
    for (const el of Array.from(clone.querySelectorAll("[stroke='var(--card)']"))) {
      el.setAttribute("stroke", card);
    }
    clone.insertBefore(bgRect, clone.firstChild);
    clone.insertBefore(styleEl, clone.firstChild);
    const blob = new Blob([clone.outerHTML], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const slug = (c.title || "chart").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "chart";
    Object.assign(document.createElement("a"), { href: url, download: `${slug}.svg` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
