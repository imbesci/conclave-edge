import { cn } from "@/lib/utils";
import { AGENT_GLYPH_MATRICES } from "../swimlane-constants";
import type {
  AgentGlyphPreset,
  SwimlaneAgent,
  SwimlaneCardStatus,
  SwimlaneCardVariant,
  SwimlaneDefaultMetricId,
  SwimlaneLabels,
  SwimlaneMetric,
  SwimlanePriorityConfig,
} from "../swimlane-types";
import type { JSX } from "react";
import { resolveLaneTone } from "../logic/resolve-status";
import { useCardMetrics } from "./useCardMetrics";

export const DEFAULT_GLYPH_ORDER: AgentGlyphPreset[] = [
  "plus",
  "bridge",
  "funnel",
  "diamond",
  "corners",
  "spark",
  "bars",
  "grid",
];
export function isAgentGlyphPreset(value: unknown): value is AgentGlyphPreset {
  return typeof value === "string" && Object.hasOwn(AGENT_GLYPH_MATRICES, value);
}
const GLYPH_DELAYS = [0.0, 0.14, 0.28, 0.12, 0.24, 0.38, 0.24, 0.36, 0.5];

export function AgentMatrixGlyph({
  pattern = "plus",
  color,
  size = 15,
  active = false,
  className,
}: {
  pattern?: AgentGlyphPreset | readonly boolean[];
  color?: string;
  size?: number;
  active?: boolean;
  className?: string;
}) {
  const cells =
    typeof pattern === "string" ? (AGENT_GLYPH_MATRICES[pattern] ?? AGENT_GLYPH_MATRICES.plus) : pattern;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
      style={color ? { color } : undefined}
    >
      {cells.slice(0, 9).map((on, idx) => {
        if (!on) return null;
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const x = 0.75 + col * 5.0;
        const y = 0.75 + row * 5.0;
        return (
          <rect
            key={idx}
            x={x}
            y={y}
            width="3.4"
            height="3.4"
            rx="0.95"
            fill="currentColor"
            className={active ? "ui-asc-glyph-cell" : undefined}
            style={active ? { animationDelay: `${GLYPH_DELAYS[idx]}s` } : undefined}
          />
        );
      })}
    </svg>
  );
}
export type UseCardPresentationOptions = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  maxCompactAvatars: number;
  priority: SwimlanePriorityConfig | undefined;
  handoffsMetric: string | { completed: number; total: number } | undefined;
  stepsMetric: string | { completed: number; total: number } | undefined;
  metrics: SwimlaneMetric[] | undefined;
  hiddenMetrics: readonly SwimlaneDefaultMetricId[] | undefined;
  variant: SwimlaneCardVariant;
  reducedMotion: boolean;
  labels: SwimlaneLabels;
  derivedMetrics: {
    stepsCompleted: number;
    stepsTotal: number;
    handoffsCompleted: number;
    handoffsTotal: number;
  };
  runtimeLabel: string;
};
export function useCardPresentation({
  status,
  lanes,
  maxCompactAvatars,
  priority,
  handoffsMetric,
  stepsMetric,
  metrics,
  hiddenMetrics,
  variant,
  reducedMotion,
  labels,
  derivedMetrics,
  runtimeLabel,
}: UseCardPresentationOptions): {
  renderLaneGlyph: (
    lane: SwimlaneAgent,
    index: number,
    options?: { size?: number; animate?: boolean },
  ) => JSX.Element;
  resolvedFooterMetrics: SwimlaneMetric[];
  compactAvatars: SwimlaneAgent[];
  overflowAvatarCount: number;
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)";
  surfaceStyle:
    | { backgroundColor: string; boxShadow: string; border?: undefined }
    | { backgroundColor: string; border: string; boxShadow?: undefined };
} {
  const renderLaneGlyph = (
    lane: SwimlaneAgent,
    index: number,
    options: { size?: number; animate?: boolean } = {},
  ) => {
    const { size = 16, animate = false } = options;
    const tone = resolveLaneTone(lane, index);

    if (lane.glyph === undefined) {
      const pattern = DEFAULT_GLYPH_ORDER[index % DEFAULT_GLYPH_ORDER.length]!;
      return (
        <span data-tone={tone} style={{ color: "var(--asc-tone-glyph)" }} className="inline-flex">
          <AgentMatrixGlyph pattern={pattern} size={size} active={animate && !reducedMotion} />
        </span>
      );
    }

    if (isAgentGlyphPreset(lane.glyph) || Array.isArray(lane.glyph)) {
      return (
        <span data-tone={tone} style={{ color: "var(--asc-tone-glyph)" }} className="inline-flex">
          <AgentMatrixGlyph
            pattern={lane.glyph as AgentGlyphPreset | readonly boolean[]}
            size={size}
            active={animate && !reducedMotion}
          />
        </span>
      );
    }

    return (
      <span
        data-tone={tone}
        className="inline-flex shrink-0 items-center justify-center leading-none"
        style={{ width: size, height: size, color: "var(--asc-tone-glyph)", fontSize: size * 0.85 }}
      >
        {lane.glyph}
      </span>
    );
  };
  const { resolvedFooterMetrics, compactAvatars, overflowAvatarCount, playheadDotColor, surfaceStyle } =
    useCardMetrics({
      status,
      lanes,
      maxCompactAvatars,
      priority,
      handoffsMetric,
      stepsMetric,
      metrics,
      hiddenMetrics,
      variant,
      labels,
      derivedMetrics,
      runtimeLabel,
    });
  return {
    renderLaneGlyph,
    resolvedFooterMetrics,
    compactAvatars,
    overflowAvatarCount,
    playheadDotColor,
    surfaceStyle,
  };
}
