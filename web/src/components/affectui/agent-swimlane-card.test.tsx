import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AgentMatrixGlyph,
  AgentSwimlaneCard,
  computeConnectors,
  computePillRightLimits,
  computeSwimlaneMetrics,
  computeTaskFillRatio,
  formatSwimlaneRuntime,
  formatSwimlaneTick,
  MIN_TASK_WIDTH,
  normalizeSwimlaneTasks,
  packLaneSubTracks,
  resolveActiveLaneId,
  resolvePillWidth,
  RuntimeClockIcon,
  type SwimlaneAgent,
  type SwimlaneHandoff,
  type SwimlaneTask,
} from "./agent-swimlane-card";

const DEMO_LANES: SwimlaneAgent[] = [
  { id: "lane-a", name: "Planner", tone: "blue", glyph: "plus" },
  { id: "lane-b", name: "Builder", tone: "purple", glyph: "bridge" },
  { id: "lane-c", name: "Reviewer", tone: "emerald", glyph: "funnel" },
];

const DEMO_TASKS: SwimlaneTask[] = [
  { id: "plan", laneId: "lane-a", label: "Plan issue", start: 0, end: 5.5 },
  {
    id: "build",
    laneId: "lane-b",
    label: "Build pricing page",
    start: 7,
    end: 17.5,
    source: "github",
  },
  {
    id: "compare",
    laneId: "lane-c",
    label: "Compare design",
    start: 11.8,
    end: 20.6,
    source: "figma",
  },
  {
    id: "ship",
    laneId: "lane-a",
    label: "Ship preview",
    start: 22.2,
    end: 27.5,
    source: "vercel",
  },
];

const DEMO_HANDOFFS: SwimlaneHandoff[] = [
  { id: "h1", fromTaskId: "plan", toTaskId: "build" },
  { id: "h2", fromTaskId: "build", toTaskId: "compare", sourceAnchor: "bottom", atTime: 11.1 },
  { id: "h3", fromTaskId: "build", toTaskId: "ship" },
  { id: "h4", fromTaskId: "compare", toTaskId: "ship" },
];

afterEach(() => {
  vi.useRealTimers();
});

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
    // 5 valid handoffs (dangling dropped); only h1 and h2 completed (to-pending stays uncounted)
    expect(m.handoffsTotal).toBe(5);
    expect(m.handoffsCompleted).toBe(2);

    // Unknown lane task does not hijack active lane resolution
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

    // Fan-in h3 and h4 share the exact same vertical trunk X coordinate
    const h3 = connectors.find((c) => c.key === "h3")!;
    const h4 = connectors.find((c) => c.key === "h4")!;
    expect(h3.path).toContain("Q ");
    expect(h4.path).toContain("Q ");
    // Verify anchor uses consistent MIN_TASK_WIDTH on ultra-short tasks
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

describe("AgentSwimlaneCard rendering, interaction & accessibility", () => {
  it("renders accessible structure: progressbar outside button, single task text + status, and no dead menu button", () => {
    render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        handoffs={DEMO_HANDOFFS}
        currentTime={13}
        totalDuration={35}
        priority="urgent"
        onTaskClick={vi.fn()}
      />,
    );

    const toggle = screen.getByTestId("swimlane-header-toggle");
    const progressbar = screen.getByRole("progressbar", { name: "Pricing Page progress" });
    // Progressbar is NOT nested inside the header toggle button
    expect(toggle.contains(progressbar)).toBe(false);

    // No dead menu button when neither menuItems nor onMenuClick is passed
    expect(screen.queryByTestId("swimlane-menu-button")).toBeNull();

    // Interactive task pill exposes clean single label + status (not duplicated text)
    const buildPill = screen.getByTestId("swimlane-task-build");
    expect(buildPill.getAttribute("aria-label")).toBe("Build pricing page, in progress");
  });

  it("clears lane hover tooltip on collapse and notifies onLaneHover(null)", async () => {
    const onLaneHover = vi.fn();
    render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={13}
        onLaneHover={onLaneHover}
      />,
    );

    const laneBtn = screen.getByTestId("swimlane-lane-btn-lane-a");
    fireEvent.mouseEnter(laneBtn);
    const tip = screen.getByTestId("swimlane-lane-tooltip");
    expect(laneBtn.getAttribute("aria-describedby")).toBe(tip.id);

    // Collapse clears hover state and calls onLaneHover(null)
    fireEvent.click(screen.getByTestId("swimlane-header-toggle"));
    expect(onLaneHover).toHaveBeenLastCalledWith(null);

    // Expanding again does NOT bring back stale tooltip
    fireEvent.click(screen.getByTestId("swimlane-header-toggle"));
    await waitFor(() => {
      const liveTips = screen
        .queryAllByTestId("swimlane-lane-tooltip")
        .filter((el) => !el.closest("[inert]"));
      expect(liveTips).toHaveLength(0);
    });
  });

  it("supports Radix Popover overflow menu with keyboard navigation without collapsing card", async () => {
    const onReset = vi.fn();
    const onCancel = vi.fn();
    const onExpandedChange = vi.fn();

    render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={14}
        onExpandedChange={onExpandedChange}
        menuItems={[
          { id: "reset", label: "Restart run", onSelect: onReset },
          { id: "cancel", label: "Cancel run", danger: true, onSelect: onCancel },
        ]}
      />,
    );

    const menuBtn = screen.getByTestId("swimlane-menu-button");
    fireEvent.click(menuBtn);
    expect(onExpandedChange).not.toHaveBeenCalled();

    const menu = await screen.findByRole("menu");
    const items = screen.getAllByRole("menuitem");
    expect(items).toHaveLength(2);

    // ArrowDown moves focus from item 0 to item 1
    items[0]!.focus();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);

    // Selecting triggers callback and closes portal menu
    fireEvent.click(items[1]!);
    expect(onCancel).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull();
    });
  });

  it("supports continuous pointer & keyboard scrubbing and gates scrub attribute on onSeek", () => {
    const onSeek = vi.fn();
    const { rerender } = render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={10}
        totalDuration={30}
        scrubbable
      />,
    );

    // Without onSeek, axis is not marked scrubbable
    const axisWithoutHandler = screen.getByTestId("swimlane-axis");
    expect(axisWithoutHandler.getAttribute("data-scrub-axis")).toBeNull();
    expect(axisWithoutHandler.getAttribute("role")).toBeNull();

    rerender(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={10}
        totalDuration={30}
        scrubbable
        onSeek={onSeek}
      />,
    );

    const slider = screen.getByRole("slider", { name: "Timeline playhead" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onSeek).toHaveBeenLastCalledWith(11);

    fireEvent.keyDown(slider, { key: "ArrowRight", shiftKey: true });
    expect(onSeek).toHaveBeenLastCalledWith(15);

    fireEvent.keyDown(slider, { key: "Home" });
    expect(onSeek).toHaveBeenLastCalledWith(0);

    fireEvent.keyDown(slider, { key: "End" });
    expect(onSeek).toHaveBeenLastCalledWith(30);

    // Continuous pointer drag emits multiple seeks
    onSeek.mockClear();
    fireEvent.pointerDown(slider, { button: 0, buttons: 1, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(slider, { buttons: 1, pointerId: 1, clientX: 140 });
    fireEvent.pointerMove(slider, { buttons: 1, pointerId: 1, clientX: 180 });
    fireEvent.pointerUp(slider, { pointerId: 1 });
    expect(onSeek).toHaveBeenCalledTimes(3);
  });

  it("ignores right-click pan drags and recovers auto-follow via Jump-to-Live", async () => {
    render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={18}
        totalDuration={40}
      />,
    );

    const vp = screen.getByTestId("swimlane-timeline-viewport");
    // Right-click must not initiate drag or show Jump-to-Live
    fireEvent.pointerDown(vp, { button: 2, buttons: 2, pointerId: 7, clientX: 200 });
    fireEvent.pointerMove(vp, { buttons: 2, pointerId: 7, clientX: 80 });
    expect(screen.queryByTestId("swimlane-jump-live")).toBeNull();

    // Primary drag pans and surfaces Jump-to-Live
    fireEvent.pointerDown(vp, { button: 0, buttons: 1, pointerId: 8, clientX: 200 });
    fireEvent.pointerMove(vp, { buttons: 1, pointerId: 8, clientX: 100 });
    fireEvent.lostPointerCapture(vp, { pointerId: 8 });
    const jumpBtn = screen.getByTestId("swimlane-jump-live");
    fireEvent.click(jumpBtn);
    await waitFor(() => {
      const liveJump = screen
        .queryAllByTestId("swimlane-jump-live")
        .filter((el) => !el.hasAttribute("inert"));
      expect(liveJump).toHaveLength(0);
    });
  });

  it("keeps time axis pinned outside vertical scroll container when maxVisibleLanes is set and windows large durations", () => {
    const manyLanes: SwimlaneAgent[] = Array.from({ length: 6 }, (_, i) => ({
      id: `l-${i}`,
      name: `Lane ${i + 1}`,
    }));
    render(
      <AgentSwimlaneCard
        title="Long Run"
        lanes={manyLanes}
        tasks={[{ id: "long", laneId: "l-0", label: "Hour task", start: 0, end: 3600 }]}
        currentTime={1800}
        totalDuration={3600}
        maxVisibleLanes={2}
      />,
    );

    const axis = screen.getByTestId("swimlane-axis");
    const viewport = screen.getByTestId("swimlane-timeline-viewport");
    // Axis is not a descendant of the vertical scrolling lane wrapper
    expect(viewport.contains(axis)).toBe(false);
    // Windowed ticks stay bounded even on a 3600s run
    expect(axis.querySelectorAll("span").length).toBeLessThan(20);
  });

  it("handles live wall-clock progression, NaN playbackRate, and snaps to done", () => {
    vi.useFakeTimers();
    const startMs = Date.now() - 5000;
    const { rerender } = render(
      <AgentSwimlaneCard
        title="Live Run"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        totalDuration={20}
        live
        startedAt={startMs}
        playbackRate={Number.NaN}
      />,
    );

    expect(screen.getByTestId("swimlane-metric-runtime").textContent).toContain("5 s");

    act(() => {
      rerender(
        <AgentSwimlaneCard
          title="Live Run"
          lanes={DEMO_LANES}
          tasks={DEMO_TASKS}
          totalDuration={20}
          live
          startedAt={startMs}
          status="done"
        />,
      );
    });

    expect(screen.getByTestId("swimlane-progress-pct").textContent).toBe("100%");
    expect(screen.getByTestId("swimlane-task-plan").getAttribute("data-task-status")).toBe("done");
    expect(screen.getByTestId("swimlane-metric-runtime").textContent).toContain("20 s");
  });

  it("renders arbitrary string/emoji glyphs, custom renderSource, and distinct accent vs tone progress bars", () => {
    const renderSource = vi.fn((src: string) => <span data-testid={`custom-src-${src}`}>{src}</span>);
    render(
      <AgentSwimlaneCard
        title="Custom Card"
        iconTone="rose"
        progressVariant="accent"
        lanes={[{ id: "emoji", name: "Bot", glyph: "🚀" }]}
        tasks={[{ id: "t1", laneId: "emoji", label: "Launch", start: 0, end: 10, source: "custom-tool" }]}
        currentTime={5}
        totalDuration={10}
        renderSource={renderSource}
      />,
    );

    expect(screen.getByTestId("swimlane-lane-btn-emoji").textContent).toContain("🚀");
    expect(renderSource).toHaveBeenCalledWith("custom-tool", expect.any(Object));
    expect(screen.getAllByTestId("custom-src-custom-tool").length).toBeGreaterThan(0);

    // Custom 9-cell matrix renders exact active rect count
    const { container } = render(
      <AgentMatrixGlyph pattern={[true, false, true, false, true, false, true, false, true]} />,
    );
    expect(container.querySelectorAll("rect").length).toBe(5);
  });
});

describe("AgentSwimlaneCard: one row per lane, readable pills, honest fill", () => {
  const lane: SwimlaneAgent[] = [{ id: "a", name: "Agent" }];
  const x = (pps: number) => (t: number) => 26 + t * pps;

  it("keeps tasks that only follow each other on one track, and stacks only what overlaps in time", () => {
    // 0.8s and 0.4s at 8px a second are far narrower than the minimum pill: they used to be pushed a row down.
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

    // The earlier pill is squeezed to leave a gap before the next one, never below a sliver.
    const limits = computePillRightLimits(sequential, packed.taskSubTrack, x(8));
    expect(limits.get("one")).toBe(x(8)(25) - 3);
    expect(limits.has("three")).toBe(false);
    expect(resolvePillWidth(x(8)(24), x(8)(24.8), limits.get("one"))).toBe(6);
    expect(resolvePillWidth(x(8)(25.4), x(8)(40))).toBe((40 - 25.4) * 8);
    expect(resolvePillWidth(0, 10)).toBe(MIN_TASK_WIDTH);
    // Two that follow each other exactly keep a gap of three pixels.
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
    const [open] = normalizeSwimlaneTasks([{ id: "o", laneId: "a", label: "Coordinating", start: 200, end: Infinity, status: "active" }], 340);
    expect(open).toMatchObject({ openEnded: true, end: 340 });
    // 312s into a run whose line goes on to 340s: the seam is where the playhead is.
    expect(computeTaskFillRatio(open!, 312)).toBeCloseTo((312 - 200) / (340 - 200), 6);
    expect(computeTaskFillRatio(open!, 200)).toBe(0);
    // Never drawn as finished, however far the playhead has come.
    expect(computeTaskFillRatio(open!, 340)).toBeLessThan(1);
    expect(computeTaskFillRatio(open!, 340)).toBeGreaterThan(0.99);
    // Before it is laid out, all that is known is that it has begun.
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
    const centers = new Map([["plan", 22], ["lead", 22], ["sub", 66]]);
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
    // Out of the bottom of the bar that ends where the subtask begins: down, then a short run right into its start.
    const subStart = timeToX(283);
    expect(out!.anchorY).toBe(22 + 16);
    expect(out!.anchorX).toBeLessThanOrEqual(subStart - 12);
    expect(out!.anchorX).toBeGreaterThanOrEqual(subStart - 20);
    expect(out!.path.endsWith(`L ${subStart.toFixed(2)} 66.00`)).toBe(true);
    // Back from its right end, a few pixels on, straight up into the bottom edge of the bar that is going on there.
    const subEnd = timeToX(400);
    expect(back).toMatchObject({ anchorX: subEnd, anchorY: 66 });
    expect(back!.path.endsWith(`L ${(subEnd + 12).toFixed(2)} ${(22 + 16).toFixed(2)}`)).toBe(true);
    expect(back!.path.startsWith(`M ${subEnd.toFixed(2)} 66.00`)).toBe(true);

    // The bar above ends right after the one that returns: the wire turns in under its last corner. It never runs
    // all the way round to that bar's start.
    const tight = normalizeSwimlaneTasks(
      [
        { id: "lead", laneId: "a", label: "Delegated work", start: 0, end: 1260 },
        { id: "sub", laneId: "b", label: "Write report", start: 283, end: 1194 },
      ],
      1260,
    );
    const narrow = x(0.19);
    const [turned] = computeConnectors({
      handoffs: [{ id: "in", fromTaskId: "sub", toTaskId: "lead", sourceAnchor: "end", targetAnchor: "edge" }],
      tasks: tight,
      taskCenterY: new Map([["lead", 22], ["sub", 66]]),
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
    const metrics = [...screen.getByTestId("swimlane-footer").querySelectorAll("[data-testid^=swimlane-metric-]")];
    expect(metrics.map((m) => m.getAttribute("data-testid"))).toEqual(["swimlane-metric-runtime"]);
    expect(screen.getByTestId("swimlane-metric-runtime").textContent).toBe("Runtime12 s");
    expect(screen.getByTestId("swimlane-axis").textContent).toMatch(/^0:00/);
    // The clock is the card's own, for hosts that show the runtime themselves.
    const { container } = render(<RuntimeClockIcon />);
    expect(container.querySelector("svg circle")).toBeTruthy();
  });

  it("shows a narrow pill's mark alone, never a letter and three dots, and says all of it on hover", () => {
    render(
      <AgentSwimlaneCard
        title="Run"
        lanes={lane}
        tasks={[
          { id: "wide", laneId: "a", label: "Searched the warehouse", start: 0, end: 20, source: "sql", meta: "3 steps" },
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
    // 2 seconds at 16px: room for the mark, not for words.
    expect(pill("narrow").style.width).toBe("29px");
    expect(shownLabel("narrow")).toBeNull();
    expect(pill("narrow").querySelector("svg")).toBeTruthy();
    expect(pill("narrow").textContent).toContain("Ran Python");
    expect(pill("narrow").getAttribute("title")).toBe("Ran Python");
    expect(shownLabel("bare")).toBeNull();
    expect(pill("bare").querySelector("svg")).toBeNull();
    // All four on one row.
    expect(new Set(["wide", "narrow", "bare", "last"].map((id) => pill(id).style.top)).size).toBe(1);
  });
});
