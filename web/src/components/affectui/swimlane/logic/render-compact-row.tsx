import type { ReactElement } from "react";
import { cn } from "@/lib/utils";
import { AnimatePresence, motion } from "motion/react";
import { useSwimlaneLayout } from "../hooks/useSwimlaneLayout";
import { RuntimeClockIcon } from "../RuntimeClockIcon";
import type { SwimlaneCardStatus, SwimlaneAgent, SwimlaneLabels } from "../swimlane-types";

type RenderCompactRowOptions = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  uid: string;
  reducedMotion: boolean;
  labels: SwimlaneLabels;
  isMorphing: boolean;
  swimlaneLayout: ReturnType<typeof useSwimlaneLayout>;
  sharedTransition:
    { type: "spring"; stiffness: number; damping: number; mass: number } | { duration: number };
  layoutDep: string;
};
type CompactRowMetricsProps = {
  lanes: SwimlaneAgent[];
  uid: string;
  reducedMotion: boolean;
  labels: SwimlaneLabels;
  isMorphing: boolean;
  sharedTransition:
    { type: "spring"; stiffness: number; damping: number; mass: number } | { duration: number };
  layoutDep: string;
  activeLane: SwimlaneAgent;
  runtimeLabel: string;
  renderLaneGlyph: (
    lane: SwimlaneAgent,
    index: number,
    options?: { size?: number; animate?: boolean },
  ) => ReactElement;
  compactAvatars: SwimlaneAgent[];
  overflowAvatarCount: number;
};

function CompactRowMetrics({
  lanes,
  uid,
  reducedMotion,
  labels,
  isMorphing,
  sharedTransition,
  layoutDep,
  activeLane,
  runtimeLabel,
  renderLaneGlyph,
  compactAvatars,
  overflowAvatarCount,
}: CompactRowMetricsProps) {
  return (
    <div className="flex shrink-0 items-center gap-[12px]">
      <motion.span
        layoutId={reducedMotion ? undefined : `${uid}-runtime`}
        layoutDependency={layoutDep}
        transition={sharedTransition}
        data-testid="swimlane-compact-runtime"
        className="inline-flex items-center gap-[6px] text-[14px] font-[480] tabular-nums text-[var(--asc-muted)]"
      >
        <RuntimeClockIcon size={16} />
        <span>{runtimeLabel}</span>
      </motion.span>

      <div
        role="group"
        aria-label={labels.participantsGroup(lanes.length)}
        className="flex items-center select-none"
      >
        {compactAvatars.map((lane, idx) => {
          const isThisActive = activeLane?.id === lane.id;
          return (
            <div
              key={lane.id}
              className="relative"
              style={{ marginLeft: idx === 0 ? 0 : -6, zIndex: idx + 1 }}
            >
              <div
                className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full transition-transform duration-150 hover:-translate-y-[1.5px]"
                style={{
                  backgroundColor: "var(--asc-avatar-bg)",
                  border: "1.25px solid var(--asc-avatar-border)",
                }}
              >
                <span className="sr-only">{lane.name}</span>
                {isThisActive ? (
                  <motion.span
                    initial={reducedMotion || !isMorphing ? false : { opacity: 0, scale: 0.72 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.2 }}
                    className="inline-flex items-center justify-center"
                  >
                    {renderLaneGlyph(lane, idx, { size: 12, animate: false })}
                  </motion.span>
                ) : (
                  <motion.span
                    layoutId={reducedMotion ? undefined : `${uid}-lane-icon-${lane.id}`}
                    layoutDependency={layoutDep}
                    transition={sharedTransition}
                    className="inline-flex items-center justify-center"
                  >
                    {renderLaneGlyph(lane, idx, { size: 12, animate: false })}
                  </motion.span>
                )}
              </div>
            </div>
          );
        })}

        {overflowAvatarCount > 0 && (
          <div
            className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full text-[11px] font-medium tabular-nums text-[var(--asc-muted)]"
            style={{
              marginLeft: -6,
              zIndex: compactAvatars.length + 1,
              backgroundColor: "var(--asc-avatar-bg)",
              border: "1.25px solid var(--asc-avatar-border)",
            }}
          >
            <span aria-hidden="true">+{overflowAvatarCount}</span>
            <span className="sr-only">{overflowAvatarCount} additional lanes</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function renderCompactRow({
  status,
  lanes,
  uid,
  reducedMotion,
  labels,
  isMorphing,
  swimlaneLayout,
  sharedTransition,
  layoutDep,
}: RenderCompactRowOptions) {
  const { activeLaneIndex, activeLane, runtimeLabel, cardPresentation } = swimlaneLayout;

  const { renderLaneGlyph, compactAvatars, overflowAvatarCount } = cardPresentation;

  return (
    <motion.div
      key="compact-body"
      data-testid="swimlane-compact-row"
      initial={reducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      className="flex items-center justify-between gap-3 pt-[13px]"
    >
      <div className="flex min-w-0 items-center gap-[10px]">
        {activeLane && (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeLane.id}
              initial={
                reducedMotion ? false : isMorphing ? { opacity: 1 } : { opacity: 0, filter: "blur(4px)" }
              }
              animate={{ opacity: 1, filter: "blur(0px)" }}
              exit={
                reducedMotion
                  ? { opacity: 0 }
                  : isMorphing
                    ? { opacity: 0 }
                    : { opacity: 0, filter: "blur(4px)" }
              }
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="flex min-w-0 items-center gap-[10px]"
            >
              <span className="inline-flex h-[24px] w-[24px] shrink-0 items-center justify-center">
                <motion.span
                  layoutId={reducedMotion ? undefined : `${uid}-lane-icon-${activeLane.id}`}
                  layoutDependency={layoutDep}
                  transition={sharedTransition}
                  className="inline-flex items-center justify-center"
                >
                  {renderLaneGlyph(activeLane, activeLaneIndex, {
                    size: 16,
                    animate: status === "running",
                  })}
                </motion.span>
              </span>

              <span
                data-testid="swimlane-compact-active-agent"
                className={cn(
                  "truncate text-[14.5px] font-[480] leading-none tracking-[-0.01em]",
                  status === "running" ? "ui-asc-shimmer" : "text-[var(--asc-ink)]",
                )}
              >
                {activeLane.name}
              </span>
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      <CompactRowMetrics
        lanes={lanes}
        uid={uid}
        reducedMotion={reducedMotion}
        labels={labels}
        isMorphing={isMorphing}
        sharedTransition={sharedTransition}
        layoutDep={layoutDep}
        activeLane={activeLane}
        runtimeLabel={runtimeLabel}
        renderLaneGlyph={renderLaneGlyph}
        compactAvatars={compactAvatars}
        overflowAvatarCount={overflowAvatarCount}
      />
    </motion.div>
  );
}
