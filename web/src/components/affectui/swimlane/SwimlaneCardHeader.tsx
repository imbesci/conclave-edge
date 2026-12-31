import { cn } from "@/lib/utils";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { SwimlaneHexEmblem } from "./SwimlaneHexEmblem";
import type {
  SwimlaneTone,
  SwimlaneCardStatus,
  SwimlaneProgressVariant,
  SwimlaneLabels,
  SwimlaneMenuItem,
} from "./swimlane-types";
import { SwimlaneProgressBar } from "./SwimlaneProgressBar";
import { HeaderActionsMenu } from "./HeaderActionsMenu";
import { ExpandToggle } from "./ExpandToggle";
import { useSwimlaneTimeline } from "./hooks/useSwimlaneTimeline";

type HeaderSummaryProps = {
  title: string;
  subtitle: string | undefined;
  icon: ReactNode;
  iconTone: SwimlaneTone;
  status: SwimlaneCardStatus;
};
export function HeaderSummary({ title, subtitle, icon, iconTone, status }: HeaderSummaryProps) {
  return (
    <div data-testid="swimlane-header-toggle" className="flex min-w-0 flex-1 items-center gap-[11px]">
      <span
        aria-hidden="true"
        data-tone={status === "error" ? "rose" : iconTone}
        className="inline-flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[9px] transition-colors duration-200"
        style={{
          backgroundColor: "var(--asc-tone-tile-bg)",
          color: "var(--asc-tone-tile-ink)",
        }}
      >
        {icon ?? <SwimlaneHexEmblem size={17} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15.5px] font-medium leading-[1.2] tracking-[-0.015em] text-[var(--asc-ink)]">
          {title}
        </div>
        {subtitle && (
          <div className="mt-0.5 truncate text-[12px] leading-tight text-[var(--asc-muted)]">{subtitle}</div>
        )}
      </div>
    </div>
  );
}
type HeaderStatusProps = {
  title: string;
  iconTone: SwimlaneTone;
  progressVariant: SwimlaneProgressVariant;
  showProgress: boolean;
  showPercentage: boolean;
  collapsible: boolean;
  labels: SwimlaneLabels;
  toggleExpanded: () => void;
  resolvedProgress: number;
};
export function HeaderStatus({
  title,
  iconTone,
  progressVariant,
  showProgress,
  showPercentage,
  collapsible,
  labels,
  toggleExpanded,
  resolvedProgress,
}: HeaderStatusProps) {
  return (
    <div
      onClick={collapsible ? toggleExpanded : undefined}
      className={cn("flex shrink-0 items-center gap-3 select-none", collapsible && "cursor-pointer")}
    >
      {showProgress && (
        <SwimlaneProgressBar
          value={resolvedProgress}
          variant={progressVariant}
          tone={iconTone}
          label={labels.progressLabel(title)}
        />
      )}
      {showPercentage && (
        <span
          data-testid="swimlane-progress-pct"
          className="min-w-[34px] text-right text-[14px] font-normal tabular-nums text-[var(--asc-muted)]"
        >
          {Math.round(resolvedProgress)}%
        </span>
      )}
    </div>
  );
}
type SwimlaneCardHeaderProps = {
  title: string;
  subtitle: string | undefined;
  icon: ReactNode;
  iconTone: SwimlaneTone;
  status: SwimlaneCardStatus;
  progressVariant: SwimlaneProgressVariant;
  showProgress: boolean;
  showPercentage: boolean;
  showStatusBadge: boolean;
  menuItems: SwimlaneMenuItem[] | undefined;
  onMenuClick: (() => void) | undefined;
  headerActions: ReactNode;
  collapsible: boolean;
  theme: "auto" | "light" | "dark";
  bodyId: string;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  shouldShowMenu: boolean;
  resolvedProgress: number;
  menuOpen: boolean;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
};
export function SwimlaneCardHeader({
  title,
  subtitle,
  icon,
  iconTone,
  status,
  progressVariant,
  showProgress,
  showPercentage,
  showStatusBadge,
  menuItems,
  onMenuClick,
  headerActions,
  collapsible,
  theme,
  bodyId,
  swimlaneTimeline,
  shouldShowMenu,
  resolvedProgress,
  menuOpen,
  setMenuOpen,
}: SwimlaneCardHeaderProps) {
  const { labels, isExpanded, toggleExpanded, laneHover } = swimlaneTimeline;

  return (
    <div className="flex items-center justify-between gap-2">
      {collapsible ? (
        <ExpandToggle
          title={title}
          subtitle={subtitle}
          icon={icon}
          iconTone={iconTone}
          status={status}
          showStatusBadge={showStatusBadge}
          bodyId={bodyId}
          isExpanded={isExpanded}
          toggleExpanded={toggleExpanded}
        />
      ) : (
        <HeaderSummary title={title} subtitle={subtitle} icon={icon} iconTone={iconTone} status={status} />
      )}

      {(showProgress || showPercentage) && (
        <HeaderStatus
          title={title}
          iconTone={iconTone}
          progressVariant={progressVariant}
          showProgress={showProgress}
          showPercentage={showPercentage}
          collapsible={collapsible}
          labels={labels}
          toggleExpanded={toggleExpanded}
          resolvedProgress={resolvedProgress}
        />
      )}

      {(headerActions || shouldShowMenu) && (
        <HeaderActionsMenu
          menuItems={menuItems}
          onMenuClick={onMenuClick}
          headerActions={headerActions}
          theme={theme}
          labels={labels}
          laneHover={laneHover}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
        />
      )}
    </div>
  );
}
