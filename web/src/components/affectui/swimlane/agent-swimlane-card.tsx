import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useCallback, useId, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import "./agent-swimlane-card.css";
import type {
  SwimlaneTone,
  SwimlaneCardStatus,
  SwimlaneAgent,
  SwimlaneTask,
  SwimlaneHandoff,
  SwimlaneProgressVariant,
  SwimlaneMenuItem,
  SwimlanePriorityConfig,
  SwimlaneMetric,
  SwimlaneDefaultMetricId,
  SwimlaneLabels,
  SwimlaneCardVariant,
} from "./swimlane-types";
import { LEFT_ORIGIN_PAD, AXIS_HEIGHT } from "./swimlane-constants";
import { renderJumpToLive } from "./logic/jump-to-live";
import { clampValue } from "./logic/clamp-value";
import { useSwimlaneTimeline } from "./hooks/useSwimlaneTimeline";
import { useSwimlaneLayout } from "./hooks/useSwimlaneLayout";
import { useAxisScrub } from "./hooks/useAxisScrub";
import { SwimlaneCardHeader } from "./SwimlaneCardHeader";
import { TimelineAxis } from "./TimelineAxis";
import { LaneRail } from "./LaneRail";
import { LaneTooltip } from "./LaneTooltip";
import { MetricsFooter } from "./MetricsFooter";
import { useTimelineNavigation } from "./hooks/useTimelineNavigation";
import { renderCompactRow } from "./logic/render-compact-row";
import { SwimlaneViewport } from "./SwimlaneViewport";

export type AgentSwimlaneCardProps = {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  iconTone?: SwimlaneTone;
  status?: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  handoffs?: SwimlaneHandoff[];
  currentTime?: number;
  totalDuration?: number;
  startedAt?: number | string;
  live?: boolean;
  playbackRate?: number;
  loop?: boolean;
  loopStart?: number;
  progress?: number;
  progressVariant?: SwimlaneProgressVariant;
  showProgress?: boolean;
  showPercentage?: boolean;
  showStatusBadge?: boolean;
  menuItems?: SwimlaneMenuItem[];
  onMenuClick?: () => void;
  showMenu?: boolean;
  headerActions?: ReactNode;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  activeLaneId?: string;
  maxCompactAvatars?: number;
  maxVisibleLanes?: number;
  pixelsPerSecond?: number;
  fitToWidth?: boolean;
  tickInterval?: number;
  formatTick?: (seconds: number) => string;
  showPlayhead?: boolean;
  autoFollowPlayhead?: boolean;
  interactiveTimeline?: boolean;
  scrubbable?: boolean;
  onSeek?: (seconds: number) => void;
  laneHeight?: number;
  priority?: SwimlanePriorityConfig;
  runtimeSeconds?: number;
  formatRuntime?: (seconds: number) => string;
  handoffsMetric?: { completed: number; total: number } | string;
  stepsMetric?: { completed: number; total: number } | string;
  metrics?: SwimlaneMetric[];
  hiddenMetrics?: readonly SwimlaneDefaultMetricId[];
  showFooter?: boolean;
  footer?: ReactNode;
  renderSource?: (source: string, state: { muted: boolean }) => ReactNode;
  labels?: Partial<SwimlaneLabels>;
  variant?: SwimlaneCardVariant;
  theme?: "auto" | "light" | "dark";
  hoveredLaneId?: string | null;
  onTaskClick?: (task: SwimlaneTask) => void;
  onTaskHover?: (task: SwimlaneTask | null) => void;
  onLaneClick?: (lane: SwimlaneAgent) => void;
  onLaneHover?: (lane: SwimlaneAgent | null) => void;
  className?: string;
};

const EMPTY_HANDOFFS: SwimlaneHandoff[] = [];

const RIGHT_END_PAD = 64;
const MORPH_SPRING = {
  type: "spring" as const,
  stiffness: 350,
  damping: 33,
  mass: 0.88,
};

export function formatSwimlaneTick(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

export function formatSwimlaneRuntime(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${String(rem).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, "0")}m`;
}

export function AgentSwimlaneCard({
  title,
  subtitle,
  icon,
  iconTone = "blue",
  status = "running",
  lanes,
  tasks,
  handoffs = EMPTY_HANDOFFS,
  currentTime: currentTimeProp,
  totalDuration: totalDurationProp,
  startedAt,
  live = false,
  playbackRate = 1,
  loop = false,
  loopStart = 0,
  progress: progressProp,
  progressVariant = "spectrum",
  showProgress = true,
  showPercentage = true,
  showStatusBadge = true,
  menuItems,
  onMenuClick,
  showMenu: showMenuProp,
  headerActions,
  collapsible = true,
  defaultExpanded = true,
  expanded: expandedProp,
  onExpandedChange,
  activeLaneId: activeLaneIdProp,
  maxCompactAvatars = 4,
  maxVisibleLanes,
  pixelsPerSecond = 22,
  fitToWidth = false,
  tickInterval: tickIntervalProp,
  formatTick = formatSwimlaneTick,
  showPlayhead = true,
  autoFollowPlayhead = true,
  interactiveTimeline = true,
  scrubbable = false,
  onSeek,
  laneHeight = 44,
  priority,
  runtimeSeconds: runtimeSecondsProp,
  formatRuntime = formatSwimlaneRuntime,
  handoffsMetric,
  stepsMetric,
  metrics,
  hiddenMetrics,
  showFooter = true,
  footer,
  renderSource,
  labels: labelsProp,
  variant = "elevated",
  theme = "auto",
  hoveredLaneId: hoveredLaneIdProp,
  onTaskClick,
  onTaskHover,
  onLaneClick,
  onLaneHover,
  className,
}: AgentSwimlaneCardProps) {
  const uid = useId();
  const bodyId = `${uid}-body`;
  const tooltipId = `${uid}-lane-tooltip`;
  const clipId = `${uid}-connector-clip`;
  const reducedMotion = Boolean(useReducedMotion());
  const swimlaneTimeline = useSwimlaneTimeline({
    status,
    lanes,
    tasks,
    currentTimeProp,
    totalDurationProp,
    startedAt,
    live,
    playbackRate,
    loop,
    loopStart,
    menuItems,
    onMenuClick,
    showMenuProp,
    collapsible,
    defaultExpanded,
    expandedProp,
    onExpandedChange,
    laneHeight,
    showFooter,
    labelsProp,
    hoveredLaneIdProp,
    onLaneHover,
  });
  const { labels, totalDuration, isExpanded, currentTime, hoveredLaneId, isMorphing, laneHover } =
    swimlaneTimeline;
  const {
    handleLaneEnter,
    handleLaneLeave,
    measuredBodyHeight,
    bodyMeasureRef,
    shouldShowMenu,
    viewportRef,
    viewportWidth,
  } = laneHover;
  const safePps =
    typeof pixelsPerSecond === "number" && Number.isFinite(pixelsPerSecond) && pixelsPerSecond > 0
      ? pixelsPerSecond
      : 22;
  const effectivePps = useMemo(() => {
    if (!fitToWidth) return Math.max(4, safePps);
    const usable = Math.max(120, viewportWidth - LEFT_ORIGIN_PAD - 24);
    return usable / Math.max(totalDuration, 1);
  }, [fitToWidth, safePps, viewportWidth, totalDuration]);
  const timeToX = useCallback((t: number) => LEFT_ORIGIN_PAD + t * effectivePps, [effectivePps]);
  const canvasWidth = useMemo(() => {
    const contentEnd = timeToX(totalDuration) + (fitToWidth ? 24 : RIGHT_END_PAD);
    return Math.max(viewportWidth, Math.ceil(contentEnd));
  }, [timeToX, totalDuration, fitToWidth, viewportWidth]);
  const maxScrollLeft = Math.max(0, canvasWidth - viewportWidth);
  const canPanTimeline = interactiveTimeline && !fitToWidth && maxScrollLeft > 0;
  const playheadX = timeToX(clampValue(currentTime, 0, totalDuration));
  const {
    axisScrollRef,
    userPanned,
    setUserPanned,
    isPanning,
    scrollLeft,
    handleViewportScroll,
    handleAxisScroll,
    jumpToPlayhead,
    verticalScrollRef,
    handleStagePointerDown,
    handleStagePointerMove,
    handleStagePointerEnd,
    handleStageClickCapture,
  } = useTimelineNavigation({
    fitToWidth,
    autoFollowPlayhead,
    isExpanded,
    currentTime,
    viewportRef,
    viewportWidth,
    maxScrollLeft,
    canPanTimeline,
    playheadX,
  });
  const isScrubActive = Boolean(scrubbable && onSeek);
  const axisScrub = useAxisScrub({
    onSeek,
    totalDuration,
    currentTime,
    viewportRef,
    effectivePps,
    axisScrollRef,
    setUserPanned,
    isScrubActive,
  });
  const { handleAxisPointerDown, handleAxisPointerMove, handleAxisPointerEnd } = axisScrub;
  const fadeLeft = !fitToWidth && scrollLeft > 2;
  const fadeRight = !fitToWidth && maxScrollLeft - scrollLeft > 2;
  const swimlaneLayout = useSwimlaneLayout({
    status,
    lanes,
    handoffs,
    progressProp,
    activeLaneIdProp,
    maxCompactAvatars,
    tickIntervalProp,
    priority,
    runtimeSecondsProp,
    formatRuntime,
    handoffsMetric,
    stepsMetric,
    metrics,
    hiddenMetrics,
    variant,
    reducedMotion,
    swimlaneTimeline,
    viewportWidth,
    effectivePps,
    timeToX,
    canvasWidth,
    scrollLeft,
  });
  const {
    packed,
    laneIndexMap,
    visibleTicks,
    resolvedProgress,
    activeLaneId,
    isLaneActive,
    cardPresentation,
  } = swimlaneLayout;
  const { renderLaneGlyph, resolvedFooterMetrics, playheadDotColor, surfaceStyle } = cardPresentation;
  const sharedTransition = reducedMotion ? { duration: 0 } : isMorphing ? MORPH_SPRING : { duration: 0 };
  const layoutDep = `${isExpanded ? "e" : "c"}-${activeLaneId ?? ""}`;
  const hoveredLane = hoveredLaneId ? lanes.find((l) => l.id === hoveredLaneId) : null;
  const hoveredLaneIdx = hoveredLane ? (laneIndexMap.get(hoveredLane.id) ?? -1) : -1;
  const lanesBodyHeight = packed.totalLanesHeight + 8;
  const lanesScrollMaxHeight =
    maxVisibleLanes && lanes.length > maxVisibleLanes
      ? packed.laneHeights.slice(0, maxVisibleLanes).reduce((a, b) => a + b, 0) + 8
      : undefined;
  const [verticalScrollTop, setVerticalScrollTop] = useState<number>(0);
  const tooltipTop =
    hoveredLaneIdx >= 0 ? AXIS_HEIGHT + (packed.laneIconCenters[hoveredLaneIdx] ?? 0) - verticalScrollTop : 0;
  const tooltipVisible =
    Boolean(hoveredLane && hoveredLaneIdx >= 0) &&
    (!lanesScrollMaxHeight ||
      (tooltipTop >= AXIS_HEIGHT - 6 && tooltipTop <= AXIS_HEIGHT + lanesScrollMaxHeight + 6));
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <LayoutGroup id={uid}>
      <section
        aria-label={title}
        data-testid="agent-swimlane-card"
        data-expanded={isExpanded ? "true" : "false"}
        data-status={status}
        data-variant={variant}
        data-theme={theme === "auto" ? undefined : theme}
        className={cn(
          "ui-asc relative w-full min-w-0 font-sans text-[var(--asc-ink)] transition-colors duration-200",
          className,
        )}
        style={{
          borderRadius: 22,
          ...surfaceStyle,
        }}
      >
        <div className="px-[18px] py-[16px]">
          <SwimlaneCardHeader
            title={title}
            subtitle={subtitle}
            icon={icon}
            iconTone={iconTone}
            status={status}
            progressVariant={progressVariant}
            showProgress={showProgress}
            showPercentage={showPercentage}
            showStatusBadge={showStatusBadge}
            menuItems={menuItems}
            onMenuClick={onMenuClick}
            headerActions={headerActions}
            collapsible={collapsible}
            theme={theme}
            bodyId={bodyId}
            swimlaneTimeline={swimlaneTimeline}
            shouldShowMenu={shouldShowMenu}
            resolvedProgress={resolvedProgress}
            menuOpen={menuOpen}
            setMenuOpen={setMenuOpen}
          />

          <motion.div
            id={bodyId}
            className="relative"
            animate={
              reducedMotion || measuredBodyHeight === "auto" ? undefined : { height: measuredBodyHeight }
            }
            transition={reducedMotion ? { duration: 0 } : MORPH_SPRING}
            style={{
              overflow: isMorphing ? "hidden" : "visible",
            }}
          >
            <div ref={bodyMeasureRef}>
              <AnimatePresence mode="popLayout" initial={false}>
                {isExpanded ? (
                  <motion.div
                    key="expanded-body"
                    initial={reducedMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="pt-[14px]"
                  >
                    <div
                      data-testid="swimlane-stage"
                      data-panning={isPanning ? "true" : undefined}
                      onClickCapture={handleStageClickCapture}
                      onDragStart={canPanTimeline ? (e) => e.preventDefault() : undefined}
                      onPointerDown={handleStagePointerDown}
                      onPointerMove={handleStagePointerMove}
                      onPointerUp={handleStagePointerEnd}
                      onPointerCancel={handleStagePointerEnd}
                      onLostPointerCapture={handleStagePointerEnd}
                      className={cn(
                        "relative",
                        canPanTimeline && "select-none",
                        isPanning && "ui-asc-panning",
                      )}
                    >
                      {isScrubActive ? (
                        <div
                          aria-hidden="true"
                          data-scrub-axis="true"
                          data-testid="swimlane-scrub-pad-top"
                          onPointerDown={handleAxisPointerDown}
                          onPointerMove={handleAxisPointerMove}
                          onPointerUp={handleAxisPointerEnd}
                          onPointerCancel={handleAxisPointerEnd}
                          onLostPointerCapture={handleAxisPointerEnd}
                          className="absolute -top-[10px] left-[36px] right-0 h-[10px] cursor-ew-resize"
                        />
                      ) : canPanTimeline ? (
                        <div
                          aria-hidden="true"
                          data-testid="swimlane-pan-pad-top"
                          className="absolute -top-[10px] left-[36px] -right-[10px] h-[10px] cursor-grab active:cursor-grabbing"
                        />
                      ) : null}
                      {canPanTimeline && (
                        <>
                          <div
                            aria-hidden="true"
                            data-testid="swimlane-pan-pad-bottom"
                            className="absolute -bottom-[10px] left-[36px] -right-[10px] h-[10px] cursor-grab active:cursor-grabbing"
                          />
                          <div
                            aria-hidden="true"
                            className="absolute bottom-0 -right-[10px] top-0 w-[10px] cursor-grab active:cursor-grabbing"
                          />
                        </>
                      )}

                      <TimelineAxis
                        formatTick={formatTick}
                        showPlayhead={showPlayhead}
                        swimlaneTimeline={swimlaneTimeline}
                        timeToX={timeToX}
                        canvasWidth={canvasWidth}
                        canPanTimeline={canPanTimeline}
                        playheadX={playheadX}
                        axisScrollRef={axisScrollRef}
                        handleAxisScroll={handleAxisScroll}
                        isScrubActive={isScrubActive}
                        axisScrub={axisScrub}
                        fadeLeft={fadeLeft}
                        fadeRight={fadeRight}
                        visibleTicks={visibleTicks}
                        playheadDotColor={playheadDotColor}
                      />

                      <div
                        ref={verticalScrollRef}
                        onScroll={(e) => setVerticalScrollTop(e.currentTarget.scrollTop)}
                        className="relative flex items-start"
                        style={
                          lanesScrollMaxHeight
                            ? { maxHeight: lanesScrollMaxHeight, overflowY: "auto", overflowX: "hidden" }
                            : undefined
                        }
                      >
                        <LaneRail
                          lanes={lanes}
                          onLaneClick={onLaneClick}
                          uid={uid}
                          tooltipId={tooltipId}
                          reducedMotion={reducedMotion}
                          swimlaneTimeline={swimlaneTimeline}
                          handleLaneEnter={handleLaneEnter}
                          handleLaneLeave={handleLaneLeave}
                          packed={packed}
                          isLaneActive={isLaneActive}
                          renderLaneGlyph={renderLaneGlyph}
                          sharedTransition={sharedTransition}
                          layoutDep={layoutDep}
                          tooltipVisible={tooltipVisible}
                        />

                        <SwimlaneViewport
                          status={status}
                          lanes={lanes}
                          tasks={tasks}
                          fitToWidth={fitToWidth}
                          showPlayhead={showPlayhead}
                          renderSource={renderSource}
                          onTaskClick={onTaskClick}
                          onTaskHover={onTaskHover}
                          clipId={clipId}
                          swimlaneTimeline={swimlaneTimeline}
                          viewportRef={viewportRef}
                          timeToX={timeToX}
                          canvasWidth={canvasWidth}
                          canPanTimeline={canPanTimeline}
                          playheadX={playheadX}
                          scrollLeft={scrollLeft}
                          handleViewportScroll={handleViewportScroll}
                          fadeLeft={fadeLeft}
                          fadeRight={fadeRight}
                          swimlaneLayout={swimlaneLayout}
                          lanesBodyHeight={lanesBodyHeight}
                        />
                      </div>

                      <AnimatePresence>
                        {autoFollowPlayhead &&
                          userPanned &&
                          showPlayhead &&
                          !fitToWidth &&
                          renderJumpToLive(reducedMotion, labels, jumpToPlayhead, playheadDotColor)}
                      </AnimatePresence>

                      <LaneTooltip
                        tooltipId={tooltipId}
                        reducedMotion={reducedMotion}
                        hoveredLane={hoveredLane}
                        tooltipTop={tooltipTop}
                        tooltipVisible={tooltipVisible}
                      />
                    </div>

                    {showFooter && (footer || resolvedFooterMetrics.length > 0) && (
                      <MetricsFooter
                        footer={footer}
                        uid={uid}
                        reducedMotion={reducedMotion}
                        resolvedFooterMetrics={resolvedFooterMetrics}
                        sharedTransition={sharedTransition}
                        layoutDep={layoutDep}
                      />
                    )}
                  </motion.div>
                ) : (
                  renderCompactRow({
                    status,
                    lanes,
                    uid,
                    reducedMotion,
                    labels,
                    isMorphing,
                    swimlaneLayout,
                    sharedTransition,
                    layoutDep,
                  })
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </div>
      </section>
    </LayoutGroup>
  );
}
