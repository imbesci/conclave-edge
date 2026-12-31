import type { ReactNode } from "react";
import { SwimlaneHexEmblem } from "./SwimlaneHexEmblem";
import type { SwimlaneTone, SwimlaneCardStatus } from "./swimlane-types";

type ExpandToggleProps = {
  title: string;
  subtitle: string | undefined;
  icon: ReactNode;
  iconTone: SwimlaneTone;
  status: SwimlaneCardStatus;
  showStatusBadge: boolean;
  bodyId: string;
  isExpanded: boolean;
  toggleExpanded: () => void;
};
export function ExpandToggle({
  title,
  subtitle,
  icon,
  iconTone,
  status,
  showStatusBadge,
  bodyId,
  isExpanded,
  toggleExpanded,
}: ExpandToggleProps) {
  return (
    <button
      type="button"
      aria-expanded={isExpanded}
      aria-controls={bodyId}
      onClick={toggleExpanded}
      data-testid="swimlane-header-toggle"
      className="ui-asc-focus flex min-w-0 flex-1 items-center gap-[11px] rounded-[10px] border-0 bg-transparent p-0 text-left cursor-pointer select-none"
    >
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

      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[15.5px] font-medium leading-[1.2] tracking-[-0.015em] text-[var(--asc-ink)]">
            {title}
          </span>
          {showStatusBadge && status === "paused" && (
            <span
              data-testid="swimlane-status-badge"
              className="inline-flex shrink-0 items-center rounded-full px-1.5 py-[1px] text-[10.5px] font-medium leading-tight"
              style={{
                backgroundColor: "color-mix(in srgb, var(--asc-playhead-paused) 16%, transparent)",
                color: "var(--asc-playhead-paused)",
              }}
            >
              Paused
            </span>
          )}
          {showStatusBadge && status === "idle" && (
            <span
              data-testid="swimlane-status-badge"
              className="inline-flex shrink-0 items-center rounded-full px-1.5 py-[1px] text-[10.5px] font-medium leading-tight text-[var(--asc-muted)]"
              style={{ backgroundColor: "var(--asc-hover-tile)" }}
            >
              Idle
            </span>
          )}
        </span>
        {subtitle && (
          <span className="mt-0.5 block truncate text-[12px] leading-tight text-[var(--asc-muted)]">
            {subtitle}
          </span>
        )}
      </span>
    </button>
  );
}
