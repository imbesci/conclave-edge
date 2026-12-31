import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { cn } from "@/lib/utils";
import "./agent-swimlane-card.css";
import type { SwimlaneMetric } from "./swimlane-types";
import { SwimlaneCardHeader } from "./SwimlaneCardHeader";
import { MORPH_SPRING } from "./swimlane-constants";
import { MetricsFooter } from "./MetricsFooter";
import { renderCompactRow } from "./logic/render-compact-row";
import type { AgentSwimlaneCardProps } from "./agent-swimlane-card-props";
import { useSwimlaneCard, useSwimlanePresentation } from "./hooks/useSwimlaneCard";
import { useSwimlaneFrame } from "./hooks/useSwimlaneFrame";
import { SwimlaneStage } from "./SwimlaneStage";

type CardTopProps = {
  props: AgentSwimlaneCardProps;
  swimlaneFrame: ReturnType<typeof useSwimlaneFrame>;
  shouldShowMenu: boolean;
  swimlanePresentation: ReturnType<typeof useSwimlanePresentation>;
  resolvedProgress: number;
};

function CardTop({
  props,
  swimlaneFrame,
  shouldShowMenu,
  swimlanePresentation,
  resolvedProgress,
}: CardTopProps) {
  const {
    title,
    subtitle,
    icon,
    iconTone = "blue",
    status = "running",
    progressVariant = "spectrum",
    showProgress = true,
    showPercentage = true,
    showStatusBadge = true,
    menuItems,
    onMenuClick,
    headerActions,
    collapsible = true,
    theme = "auto",
  } = props;
  const { bodyId, swimlaneTimeline } = swimlaneFrame;
  const { menuOpen, setMenuOpen } = swimlanePresentation;
  return (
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
  );
}

type ExpandedBodyProps = {
  props: AgentSwimlaneCardProps;
  swimlaneCard: ReturnType<typeof useSwimlaneCard>;
  resolvedFooterMetrics: SwimlaneMetric[];
};

function ExpandedBody({ props, swimlaneCard, resolvedFooterMetrics }: ExpandedBodyProps) {
  const { swimlaneFrame, swimlaneMovement, swimlanePresentation } = swimlaneCard;
  const { showFooter = true, footer } = props;
  const { uid, reducedMotion } = swimlaneFrame;
  const { sharedTransition, layoutDep, swimlaneLayout } = swimlanePresentation;
  const { visibleTicks, cardPresentation } = swimlaneLayout;
  return (
    <>
      <SwimlaneStage
        props={props}
        swimlaneFrame={swimlaneFrame}
        swimlaneMovement={swimlaneMovement}
        swimlanePresentation={swimlanePresentation}
        visibleTicks={visibleTicks}
        cardPresentation={cardPresentation}
      />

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
    </>
  );
}

export function AgentSwimlaneCard(props: AgentSwimlaneCardProps) {
  const { title, status = "running", lanes, variant = "elevated", theme = "auto", className } = props;
  const swimlaneCard = useSwimlaneCard(props);
  const { swimlaneFrame, swimlanePresentation } = swimlaneCard;
  const { uid, bodyId, reducedMotion, swimlaneTimeline } = swimlaneFrame;
  const { labels, isExpanded, isMorphing, laneHover } = swimlaneTimeline;
  const { measuredBodyHeight, bodyMeasureRef, shouldShowMenu } = laneHover;
  const { swimlaneLayout, sharedTransition, layoutDep } = swimlanePresentation;
  const { resolvedProgress, cardPresentation } = swimlaneLayout;
  const { resolvedFooterMetrics, surfaceStyle } = cardPresentation;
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
          <CardTop
            props={props}
            swimlaneFrame={swimlaneFrame}
            shouldShowMenu={shouldShowMenu}
            swimlanePresentation={swimlanePresentation}
            resolvedProgress={resolvedProgress}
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
                    <ExpandedBody
                      props={props}
                      swimlaneCard={swimlaneCard}
                      resolvedFooterMetrics={resolvedFooterMetrics}
                    />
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
