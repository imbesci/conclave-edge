import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AgentSwimlaneCard } from "../agent-swimlane-card";
import { RuntimeClockIcon } from "../RuntimeClockIcon";
import { computeConnectors } from "../logic/compute-connectors";
import { normalizeSwimlaneTasks } from "../hooks/useSwimlaneTimeline";
import { computeTaskFillRatio } from "../logic/compute-task-fill-ratio";
import { computePillRightLimits, resolvePillWidth } from "../hooks/usePillLayout";
import { packLaneSubTracks } from "../logic/pack-lane-sub-tracks";
import { MIN_TASK_WIDTH } from "../swimlane-constants";
import { type SwimlaneAgent } from "../swimlane-types";
import "./setup";

describe("AgentSwimlaneCard: one row per lane, readable pills, honest fill", () => {
  const lane: SwimlaneAgent[] = [{ id: "a", name: "Agent" }];
  const x = (pps: number) => (t: number) => 26 + t * pps;

  it("keeps tasks that only follow each other on one track, and stacks only what overlaps in time", () => {
    const sequential = normalizeSwimlaneTasks(
      [
        { id: "one", laneId: "a", label: "One", start: 24, end: 24.8 },
        { id: "two", laneId: "a", label: "Two", start: 25, end: 25.4 },
        { id: "three", laneId: "a", label: "Three", start: 25.4, end: 40 },
      ],
      60,
    );
    const packed = packLaneSubTracks(lane, sequential, 44, 8);
    expect(packed.laneTrackCount.get("a")).toBe(1);
    expect([...packed.taskSubTrack.values()]).toEqual([0, 0, 0]);
    expect(packed.laneHeights).toEqual([44]);

    const limits = computePillRightLimits(sequential, packed.taskSubTrack, x(8));
    expect(limits.get("one")).toBe(x(8)(25) - 3);
    expect(limits.has("three")).toBe(false);
    expect(resolvePillWidth(x(8)(24), x(8)(24.8), limits.get("one"))).toBe(6);
    expect(resolvePillWidth(x(8)(25.4), x(8)(40))).toBe((40 - 25.4) * 8);
    expect(resolvePillWidth(0, 10)).toBe(MIN_TASK_WIDTH);
    expect(resolvePillWidth(100, 300, 300 - 3)).toBe(197);

    const overlapping = normalizeSwimlaneTasks(
      [
        { id: "one", laneId: "a", label: "One", start: 10, end: 20 },
        { id: "two", laneId: "a", label: "Two", start: 15, end: 25 },
      ],
      60,
    );
    expect(packLaneSubTracks(lane, overlapping, 44).laneTrackCount.get("a")).toBe(2);
  });

  it("fills an open-ended pill up to the playhead, not to a fixed share of it", () => {
    const [open] = normalizeSwimlaneTasks(
      [{ id: "o", laneId: "a", label: "Coordinating", start: 200, end: Infinity, status: "active" }],
      340,
    );
    expect(open).toMatchObject({ openEnded: true, end: 340 });
    expect(computeTaskFillRatio(open!, 312)).toBeCloseTo((312 - 200) / (340 - 200), 6);
    expect(computeTaskFillRatio(open!, 200)).toBe(0);
    expect(computeTaskFillRatio(open!, 340)).toBeLessThan(1);
    expect(computeTaskFillRatio(open!, 340)).toBeGreaterThan(0.99);
    expect(computeTaskFillRatio({ start: 200, end: Infinity, status: "active" }, 312)).toBe(0.65);
  });

  it("drops a spawn's wire just before the target and runs it into its start, and joins a returning one into the pill under way", () => {
    const tasks = normalizeSwimlaneTasks(
      [
        { id: "plan", laneId: "a", label: "Planned subtasks", start: 100, end: 283 },
        { id: "lead", laneId: "a", label: "Coordinating", start: 283, end: 600 },
        { id: "sub", laneId: "b", label: "Build deck", start: 283, end: 400 },
      ],
      600,
    );
    const centers = new Map([
      ["plan", 22],
      ["lead", 22],
      ["sub", 66],
    ]);
    const timeToX = x(4);
    const [out, back] = computeConnectors({
      handoffs: [
        { id: "out", fromTaskId: "plan", toTaskId: "sub", sourceAnchor: "bottom", atTime: 283 },
        { id: "in", fromTaskId: "sub", toTaskId: "lead", sourceAnchor: "end", targetAnchor: "edge" },
      ],
      tasks,
      taskCenterY: centers,
      timeToX,
    });
    const subStart = timeToX(283);
    expect(out!.anchorY).toBe(22 + 16);
    expect(out!.anchorX).toBeLessThanOrEqual(subStart - 12);
    expect(out!.anchorX).toBeGreaterThanOrEqual(subStart - 20);
    expect(out!.path.endsWith(`L ${subStart.toFixed(2)} 66.00`)).toBe(true);
    const subEnd = timeToX(400);
    expect(back).toMatchObject({ anchorX: subEnd, anchorY: 66 });
    expect(back!.path.endsWith(`L ${(subEnd + 12).toFixed(2)} ${(22 + 16).toFixed(2)}`)).toBe(true);
    expect(back!.path.startsWith(`M ${subEnd.toFixed(2)} 66.00`)).toBe(true);

    const tight = normalizeSwimlaneTasks(
      [
        { id: "lead", laneId: "a", label: "Delegated work", start: 0, end: 1260 },
        { id: "sub", laneId: "b", label: "Write report", start: 283, end: 1194 },
      ],
      1260,
    );
    const narrow = x(0.19);
    const [turned] = computeConnectors({
      handoffs: [
        { id: "in", fromTaskId: "sub", toTaskId: "lead", sourceAnchor: "end", targetAnchor: "edge" },
      ],
      tasks: tight,
      taskCenterY: new Map([
        ["lead", 22],
        ["sub", 66],
      ]),
      timeToX: narrow,
    });
    const xs = [...turned!.path.matchAll(/(-?\d+\.\d+) (-?\d+\.\d+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...xs)).toBeGreaterThan(narrow(1194) - 20);
    expect(Math.max(...xs)).toBeLessThan(narrow(1194) + 12);
    expect(turned!.path.endsWith(`${(22 + 16).toFixed(2)}`)).toBe(true);
  });

  it("leaves out the metrics and badges a host has no use for, and starts the axis at 0:00", () => {
    render(
      <AgentSwimlaneCard
        title="Run"
        status="paused"
        lanes={lane}
        tasks={[{ id: "t", laneId: "a", label: "Reasoning", start: 0, end: 30 }]}
        currentTime={12}
        totalDuration={30}
        fitToWidth
        showProgress={false}
        showPercentage={false}
        showStatusBadge={false}
        hiddenMetrics={["steps", "handoffs"]}
        headerActions={<span data-testid="host-status">Needs approval</span>}
      />,
    );
    expect(screen.queryByTestId("swimlane-progress-bar")).toBeNull();
    expect(screen.queryByTestId("swimlane-progress-pct")).toBeNull();
    expect(screen.queryByTestId("swimlane-status-badge")).toBeNull();
    expect(screen.getByTestId("host-status")).toBeTruthy();
    const metrics = [
      ...screen.getByTestId("swimlane-footer").querySelectorAll("[data-testid^=swimlane-metric-]"),
    ];
    expect(metrics.map((m) => m.getAttribute("data-testid"))).toEqual(["swimlane-metric-runtime"]);
    expect(screen.getByTestId("swimlane-metric-runtime").textContent).toBe("Runtime12 s");
    expect(screen.getByTestId("swimlane-axis").textContent).toMatch(/^0:00/);
    const { container } = render(<RuntimeClockIcon />);
    expect(container.querySelector("svg circle")).toBeTruthy();
  });

  it("shows a narrow pill's mark alone, never a letter and three dots, and says all of it on hover", () => {
    render(
      <AgentSwimlaneCard
        title="Run"
        lanes={lane}
        tasks={[
          {
            id: "wide",
            laneId: "a",
            label: "Searched the warehouse",
            start: 0,
            end: 20,
            source: "sql",
            meta: "3 steps",
          },
          { id: "narrow", laneId: "a", label: "Ran Python", start: 20, end: 22, source: "python" },
          { id: "bare", laneId: "a", label: "Reasoning", start: 22, end: 24 },
          { id: "last", laneId: "a", label: "Answered", start: 24, end: 60 },
        ]}
        currentTime={60}
        totalDuration={60}
        pixelsPerSecond={16}
      />,
    );
    const pill = (id: string) => screen.getByTestId(`swimlane-task-${id}`);
    const shownLabel = (id: string) => pill(id).querySelector(".truncate:not(.sr-only)");
    expect(pill("wide").getAttribute("title")).toBe("Searched the warehouse — 3 steps");
    expect(shownLabel("wide")!.textContent).toBe("Searched the warehouse");
    expect(pill("narrow").style.width).toBe("29px");
    expect(shownLabel("narrow")).toBeNull();
    expect(pill("narrow").querySelector("svg")).toBeTruthy();
    expect(pill("narrow").textContent).toContain("Ran Python");
    expect(pill("narrow").getAttribute("title")).toBe("Ran Python");
    expect(shownLabel("bare")).toBeNull();
    expect(pill("bare").querySelector("svg")).toBeNull();
    expect(new Set(["wide", "narrow", "bare", "last"].map((id) => pill(id).style.top)).size).toBe(1);
  });
});
