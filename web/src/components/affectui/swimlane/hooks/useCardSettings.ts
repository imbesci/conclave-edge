import { useMemo } from "react";
import { DEFAULT_LABELS } from "../swimlane-constants";
import type { UseCardSettingsOptions, SwimlaneLabels } from "../swimlane-types";

export function useCardSettings({
  tasks,
  totalDurationProp,
  playbackRate,
  loopStart,
  laneHeight,
  labelsProp,
}: UseCardSettingsOptions) {
  const labels = useMemo<SwimlaneLabels>(
    () => ({
      ...DEFAULT_LABELS,
      ...labelsProp,
      statusSuffix: {
        ...DEFAULT_LABELS.statusSuffix,
        ...labelsProp?.statusSuffix,
      },
    }),
    [labelsProp],
  );
  const safeRate =
    typeof playbackRate === "number" && Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const safeLoopStart =
    typeof loopStart === "number" && Number.isFinite(loopStart) && loopStart >= 0 ? loopStart : 0;
  const safeLaneHeight =
    typeof laneHeight === "number" && Number.isFinite(laneHeight) && laneHeight >= 32 ? laneHeight : 44;
  const totalDuration = useMemo(() => {
    if (
      typeof totalDurationProp === "number" &&
      Number.isFinite(totalDurationProp) &&
      totalDurationProp > 0
    ) {
      return totalDurationProp;
    }
    let maxEnd = 0;
    for (const t of tasks) {
      if (Number.isFinite(t.end) && t.end > maxEnd) maxEnd = t.end;
      else if (Number.isFinite(t.start) && t.start + 1 > maxEnd) maxEnd = t.start + 1;
    }
    return maxEnd > 0 ? maxEnd : 25;
  }, [totalDurationProp, tasks]);
  return { labels, safeRate, safeLoopStart, safeLaneHeight, totalDuration };
}
