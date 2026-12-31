import { describe, expect, it } from "vitest";
import { formatSwimlaneRuntime, formatSwimlaneTick } from "../logic/swimlane-formats";
import { computeConnectors } from "../logic/compute-connectors";
import { resolveActiveLaneId } from "../hooks/useSwimlaneLayout";
import { normalizeSwimlaneTasks } from "../hooks/useSwimlaneTimeline";
import { computeTaskFillRatio } from "../logic/compute-task-fill-ratio";
import { computeSwimlaneMetrics } from "../hooks/usePillLayout";
import { packLaneSubTracks } from "../logic/pack-lane-sub-tracks";
import { MIN_TASK_WIDTH } from "../swimlane-constants";
import { type SwimlaneHandoff, type SwimlaneTask } from "../swimlane-types";
import { DEMO_LANES, DEMO_TASKS, DEMO_HANDOFFS } from "./setup";

describe("AgentSwimlaneCard pure helpers & edge cases", () => {
  it("formats ticks and runtime strings safely including non-finite inputs", () => {
    expect(formatSwimlaneTick(0)).toBe("0:00");
    expect(formatSwimlaneTick(5)).toBe("0:05");
    expect(formatSwimlaneTick(65)).toBe("1:05");
    expect(formatSwimlaneTick(Number.NaN)).toBe("0:00");

    expect(formatSwimlaneRuntime(0)).toBe("0 s");
    expect(formatSwimlaneRuntime(13.9)).toBe("13 s");
    expect(formatSwimlaneRuntime(75)).toBe("1m 15s");
    expect(formatSwimlaneRuntime(3720)).toBe("1h 02m");
    expect(formatSwimlaneRuntime(Number.NaN)).toBe("0 s");
  });

  it("normalizes non-finite, negative, reversed, and open-ended (Infinity) tasks", () => {
    const normalized = normalizeSwimlaneTasks(
      [
        { id: "nan", laneId: "lane-a", label: "NaN end", start: -5, end: Number.NaN },
        { id: "rev", laneId: "lane-a", label: "Reversed", start: 10, end: 4 },
        { id: "inf", laneId: "lane-a", label: "Open ended", start: 6, end: Infinity },
      ],
      20,
    );

    expect(normalized[0]).toMatchObject({ start: 0, end: 1, openEnded: false });
    expect(normalized[1]).toMatchObject({ start: 10, end: 10, openEnded: false });
    expect(normalized[2]).toMatchObject({ start: 6, end: 20, openEnded: true });

    expect(computeTaskFillRatio(normalized[2]!, 2)).toBe(0);
    expect(computeTaskFillRatio(normalized[2]!, 10)).toBeGreaterThan(0);
    expect(computeTaskFillRatio(normalized[2]!, 10)).toBeLessThan(1);
  });

  it("excludes dangling handoffs, respects explicit pending targets, and ignores unknown lanes", () => {
    const tasks: SwimlaneTask[] = [
      ...DEMO_TASKS,
      { id: "orphan", laneId: "ghost-lane", label: "Ghost", start: 12, end: 18 },
      { id: "explicit-pending", laneId: "lane-b", label: "Held", start: 5, end: 10, status: "pending" },
    ];
    const handoffs: SwimlaneHandoff[] = [
      ...DEMO_HANDOFFS,
      { id: "dangling", fromTaskId: "plan", toTaskId: "does-not-exist" },
      { id: "to-pending", fromTaskId: "plan", toTaskId: "explicit-pending" },
    ];

    const m = computeSwimlaneMetrics(tasks, handoffs, 13);
    expect(m.handoffsTotal).toBe(5);
    expect(m.handoffsCompleted).toBe(2);

    const onlyOrphan = [{ id: "orphan", laneId: "ghost-lane", label: "Ghost", start: 0, end: 10 }];
    expect(resolveActiveLaneId(DEMO_LANES, onlyOrphan, 5)).toBe("lane-a");
  });

  it("packs overlapping concurrent tasks on the same lane into stacked sub-tracks", () => {
    const overlapping = normalizeSwimlaneTasks(
      [
        { id: "a", laneId: "lane-a", label: "Task A", start: 0, end: 10 },
        { id: "b", laneId: "lane-a", label: "Task B", start: 3, end: 12 },
        { id: "c", laneId: "lane-a", label: "Task C", start: 12.5, end: 16 },
      ],
      20,
    );

    const packed = packLaneSubTracks(DEMO_LANES.slice(0, 1), overlapping, 44, 22);
    expect(packed.laneTrackCount.get("lane-a")).toBe(2);
    expect(packed.taskSubTrack.get("a")).toBe(0);
    expect(packed.taskSubTrack.get("b")).toBe(1);
    expect(packed.taskSubTrack.get("c")).toBe(0);
    expect(packed.taskCenterY.get("b")!).toBeGreaterThan(packed.taskCenterY.get("a")!);
    expect(packed.laneHeights[0]).toBeGreaterThan(44);
  });

  it("builds clean orthogonal connectors for sequential, parallel, fan-in, same-row, and degenerate routes", () => {
    const norm = normalizeSwimlaneTasks(
      [
        ...DEMO_TASKS,
        { id: "same-next", laneId: "lane-a", label: "After plan", start: 6.5, end: 9 },
        { id: "backwards", laneId: "lane-c", label: "Earlier", start: 2, end: 4 },
      ],
      30,
    );
    const packed = packLaneSubTracks(DEMO_LANES, norm, 44, 22);
    const timeToX = (t: number) => 26 + t * 22;

    const connectors = computeConnectors({
      handoffs: [
        ...DEMO_HANDOFFS,
        { id: "same", fromTaskId: "plan", toTaskId: "same-next" },
        { id: "opp", fromTaskId: "compare", toTaskId: "plan", sourceAnchor: "bottom" },
        { id: "rev", fromTaskId: "build", toTaskId: "backwards" },
      ],
      tasks: norm,
      taskCenterY: packed.taskCenterY,
      timeToX,
    });

    expect(connectors).toHaveLength(7);
    for (const c of connectors) {
      expect(c.path.startsWith("M ")).toBe(true);
      expect(c.path).not.toContain("NaN");
      expect(Number.isFinite(c.anchorX)).toBe(true);
      expect(Number.isFinite(c.anchorY)).toBe(true);
    }

    const h3 = connectors.find((c) => c.key === "h3")!;
    const h4 = connectors.find((c) => c.key === "h4")!;
    expect(h3.path).toContain("Q ");
    expect(h4.path).toContain("Q ");
    const shortTasks = normalizeSwimlaneTasks(
      [
        { id: "tiny", laneId: "lane-a", label: "T", start: 0, end: 0.1 },
        { id: "after", laneId: "lane-b", label: "A", start: 5, end: 10 },
      ],
      10,
    );
    const shortPacked = packLaneSubTracks(DEMO_LANES, shortTasks, 44, 22);
    const [shortConn] = computeConnectors({
      handoffs: [{ fromTaskId: "tiny", toTaskId: "after" }],
      tasks: shortTasks,
      taskCenterY: shortPacked.taskCenterY,
      timeToX,
    });
    expect(shortConn?.anchorX).toBe(timeToX(0) + MIN_TASK_WIDTH);
  });
});
