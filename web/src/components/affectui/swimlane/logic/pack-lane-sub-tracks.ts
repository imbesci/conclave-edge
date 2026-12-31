import type { SwimlaneAgent, NormalizedSwimlaneTask, PackedLaneLayout } from "../swimlane-types";

export const SUBTRACK_STEP = 38;
export function packLaneSubTracks(
  lanes: SwimlaneAgent[],
  tasks: NormalizedSwimlaneTask[],
  baseLaneHeight: number,
  _effectivePps?: number,
): PackedLaneLayout {
  const taskSubTrack = new Map<string, number>();
  const laneTrackCount = new Map<string, number>();
  const laneTops: number[] = [];
  const laneHeights: number[] = [];
  const laneIconCenters: number[] = [];
  const taskCenterY = new Map<string, number>();

  let yCursor = 0;
  for (const lane of lanes) {
    const laneTasks = tasks
      .filter((t) => t.laneId === lane.id)
      .sort((a, b) => a.start - b.start || a.end - b.end);

    const trackEnds: number[] = [];
    for (const task of laneTasks) {
      let placed = -1;
      for (let i = 0; i < trackEnds.length; i++) {
        if (task.start >= trackEnds[i]! - 0.05) {
          placed = i;
          trackEnds[i] = task.end;
          break;
        }
      }
      if (placed === -1) {
        placed = trackEnds.length;
        trackEnds.push(task.end);
      }
      taskSubTrack.set(task.id, placed);
    }

    const count = Math.max(1, trackEnds.length);
    laneTrackCount.set(lane.id, count);
    const height = count === 1 ? baseLaneHeight : baseLaneHeight + (count - 1) * SUBTRACK_STEP;

    laneTops.push(yCursor);
    laneHeights.push(height);
    laneIconCenters.push(yCursor + height / 2);

    for (const task of laneTasks) {
      const subIdx = taskSubTrack.get(task.id) ?? 0;
      const center =
        count === 1 ? yCursor + height / 2 : yCursor + baseLaneHeight / 2 + subIdx * SUBTRACK_STEP;
      taskCenterY.set(task.id, center);
    }

    yCursor += height;
  }

  return {
    taskSubTrack,
    laneTrackCount,
    laneTops,
    laneHeights,
    laneIconCenters,
    taskCenterY,
    totalLanesHeight: Math.max(baseLaneHeight, yCursor),
  };
}
