import { motion } from "motion/react";
import type { SwimlaneLabels } from "../swimlane-types";

export function renderJumpToLive(
  reducedMotion: boolean,
  labels: SwimlaneLabels,
  jumpToPlayhead: () => void,
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)",
) {
  return (
    <motion.button
      type="button"
      data-jump-live="true"
      data-testid="swimlane-jump-live"
      onClick={jumpToPlayhead}
      initial={reducedMotion ? false : { opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94 }}
      transition={{ duration: 0.14 }}
      className="ui-asc-focus absolute right-[6px] top-[2px] z-30 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--asc-ink)] shadow-sm cursor-pointer select-none"
      style={{
        backgroundColor: "var(--asc-jump-bg)",
        border: "1px solid var(--asc-jump-border)",
      }}
    >
      <span
        aria-hidden="true"
        className="h-[5px] w-[5px] rounded-full"
        style={{ backgroundColor: playheadDotColor }}
      />
      <span>{labels.jumpToLive}</span>
    </motion.button>
  );
}
