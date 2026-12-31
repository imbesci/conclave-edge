import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AgentSwimlaneCard } from "../agent-swimlane-card";
import { AgentMatrixGlyph } from "../hooks/useCardPresentation";
import { type SwimlaneAgent } from "../swimlane-types";
import { DEMO_LANES, DEMO_TASKS, DEMO_HANDOFFS } from "./setup";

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
    expect(toggle.contains(progressbar)).toBe(false);

    expect(screen.queryByTestId("swimlane-menu-button")).toBeNull();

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

    fireEvent.click(screen.getByTestId("swimlane-header-toggle"));
    expect(onLaneHover).toHaveBeenLastCalledWith(null);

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

    items[0]!.focus();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);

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
    fireEvent.pointerDown(vp, { button: 2, buttons: 2, pointerId: 7, clientX: 200 });
    fireEvent.pointerMove(vp, { buttons: 2, pointerId: 7, clientX: 80 });
    expect(screen.queryByTestId("swimlane-jump-live")).toBeNull();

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

  it("allows dragging to pan from task pills, time axis, and extended edge pads while preserving pill clicks", () => {
    const onTaskClick = vi.fn();
    const onLaneClick = vi.fn();
    render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={18}
        totalDuration={40}
        onTaskClick={onTaskClick}
        onLaneClick={onLaneClick}
      />,
    );

    const vp = screen.getByTestId("swimlane-timeline-viewport");
    const axis = screen.getByTestId("swimlane-axis");
    const pill = screen.getByTestId("swimlane-task-build");

    expect(axis.style.pointerEvents).toBe("auto");
    expect(axis.getAttribute("data-scrub-axis")).toBeNull();
    expect(axis.getAttribute("role")).toBeNull();
    expect(pill.className).toContain("cursor-pointer");

    const initialScroll = vp.scrollLeft;
    fireEvent.pointerDown(pill, { button: 0, buttons: 1, pointerId: 10, clientX: 200 });
    fireEvent.pointerMove(pill, { buttons: 1, pointerId: 10, clientX: 202 });
    fireEvent.pointerUp(pill, { pointerId: 10 });
    fireEvent.click(pill);
    expect(onTaskClick).toHaveBeenCalledTimes(1);
    expect(vp.scrollLeft).toBe(initialScroll);
    expect(screen.queryByTestId("swimlane-jump-live")).toBeNull();

    onTaskClick.mockClear();
    fireEvent.pointerDown(pill, { button: 0, buttons: 1, pointerId: 11, clientX: 200 });
    fireEvent.pointerMove(pill, { buttons: 1, pointerId: 11, clientX: 120 });
    fireEvent.pointerUp(pill, { pointerId: 11 });
    fireEvent.click(pill);
    expect(onTaskClick).not.toHaveBeenCalled();
    expect(vp.scrollLeft).toBe(initialScroll + 76);
    expect(axis.scrollLeft).toBe(initialScroll + 76);
    expect(screen.getByTestId("swimlane-jump-live")).toBeTruthy();

    const afterPillDrag = vp.scrollLeft;
    fireEvent.pointerDown(axis, { button: 0, buttons: 1, pointerId: 12, clientX: 200 });
    fireEvent.pointerMove(axis, { buttons: 1, pointerId: 12, clientX: 231 });
    fireEvent.pointerUp(axis, { pointerId: 12 });
    expect(vp.scrollLeft).toBe(afterPillDrag - 30);
    expect(axis.scrollLeft).toBe(afterPillDrag - 30);

    const topPad = screen.getByTestId("swimlane-pan-pad-top");
    const bottomPad = screen.getByTestId("swimlane-pan-pad-bottom");
    const beforePadDrag = vp.scrollLeft;
    fireEvent.pointerDown(topPad, { button: 0, buttons: 1, pointerId: 13, clientX: 200 });
    fireEvent.pointerMove(topPad, { buttons: 1, pointerId: 13, clientX: 169 });
    fireEvent.pointerUp(topPad, { pointerId: 13 });
    expect(vp.scrollLeft).toBe(beforePadDrag + 30);

    fireEvent.pointerDown(bottomPad, { button: 0, buttons: 1, pointerId: 14, clientX: 200 });
    fireEvent.pointerMove(bottomPad, { buttons: 1, pointerId: 14, clientX: 221 });
    fireEvent.pointerUp(bottomPad, { pointerId: 14 });
    expect(vp.scrollLeft).toBe(beforePadDrag + 10);

    axis.scrollLeft = 45;
    fireEvent.scroll(axis);
    expect(vp.scrollLeft).toBe(45);

    const laneBtn = screen.getByTestId("swimlane-lane-btn-lane-a");
    fireEvent.pointerDown(laneBtn, { button: 0, buttons: 1, pointerId: 15, clientX: 200 });
    fireEvent.pointerMove(laneBtn, { buttons: 1, pointerId: 15, clientX: 120 });
    fireEvent.pointerUp(laneBtn, { pointerId: 15 });
    fireEvent.click(laneBtn);
    expect(vp.scrollLeft).toBe(45);
    expect(onLaneClick).toHaveBeenCalledTimes(1);
  });

  it("rebases pan drags after a hold on a live run so auto-follow advances do not cause a jump", () => {
    const { rerender } = render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={18}
        totalDuration={40}
      />,
    );

    const vp = screen.getByTestId("swimlane-timeline-viewport");
    const pill = screen.getByTestId("swimlane-task-build");

    fireEvent.pointerDown(pill, { button: 0, buttons: 1, pointerId: 18, clientX: 200 });
    rerender(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={20}
        totalDuration={40}
      />,
    );
    const heldScroll = vp.scrollLeft;

    fireEvent.pointerMove(pill, { buttons: 1, pointerId: 18, clientX: 205 });
    expect(vp.scrollLeft).toBe(heldScroll - 1);
    fireEvent.pointerUp(pill, { pointerId: 18 });
  });

  it("keeps small pan drags away from live, resumes auto-follow when dragging back, and ignores scrollbar presses", async () => {
    const manyLanes: SwimlaneAgent[] = Array.from({ length: 5 }, (_, i) => ({
      id: `lane-${i}`,
      name: `Lane ${i + 1}`,
    }));
    render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={manyLanes}
        tasks={[{ id: "t1", laneId: "lane-0", label: "Work", start: 0, end: 40 }]}
        currentTime={18}
        totalDuration={40}
        maxVisibleLanes={2}
      />,
    );

    const stage = screen.getByTestId("swimlane-stage");
    const vp = screen.getByTestId("swimlane-timeline-viewport");
    const verticalScroll = vp.parentElement!;
    const startSl = vp.scrollLeft;

    fireEvent.pointerDown(verticalScroll, { button: 0, buttons: 1, pointerId: 19, clientX: 200 });
    expect(stage.getAttribute("data-panning")).toBeNull();
    fireEvent.pointerMove(verticalScroll, { buttons: 1, pointerId: 19, clientX: 120 });
    fireEvent.pointerUp(verticalScroll, { pointerId: 19 });
    expect(vp.scrollLeft).toBe(startSl);

    fireEvent.pointerDown(vp, { button: 0, buttons: 1, pointerId: 20, clientX: 200 });
    fireEvent.pointerMove(vp, { buttons: 1, pointerId: 20, clientX: 213 });
    fireEvent.scroll(vp);
    fireEvent.pointerUp(vp, { pointerId: 20 });
    fireEvent.scroll(vp);

    expect(vp.scrollLeft).toBe(startSl - 12);
    expect(screen.getByTestId("swimlane-jump-live")).toBeTruthy();

    fireEvent.pointerDown(vp, { button: 0, buttons: 1, pointerId: 21, clientX: 200 });
    fireEvent.pointerMove(vp, { buttons: 1, pointerId: 21, clientX: 281 });
    fireEvent.pointerUp(vp, { pointerId: 21 });
    expect(vp.scrollLeft).toBe(startSl - 92);

    fireEvent.pointerDown(vp, { button: 0, buttons: 1, pointerId: 22, clientX: 200 });
    fireEvent.pointerMove(vp, { buttons: 1, pointerId: 22, clientX: 119 });
    fireEvent.pointerUp(vp, { pointerId: 22 });
    await waitFor(() => {
      const liveJump = screen
        .queryAllByTestId("swimlane-jump-live")
        .filter((el) => !el.hasAttribute("inert"));
      expect(liveJump).toHaveLength(0);
    });
    expect(vp.scrollLeft).toBe(startSl);
  });

  it("does not pull the viewport back when a classic vertical scrollbar makes the axis maxScrollLeft smaller", () => {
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
    const axis = screen.getByTestId("swimlane-axis");

    Object.defineProperty(vp, "scrollWidth", { value: 2210, configurable: true });
    Object.defineProperty(vp, "clientWidth", { value: 433, configurable: true });
    Object.defineProperty(axis, "scrollWidth", { value: 2210, configurable: true });
    Object.defineProperty(axis, "clientWidth", { value: 448, configurable: true });

    vp.scrollLeft = 1777;
    fireEvent.scroll(vp);
    expect(axis.scrollLeft).toBe(1762);

    fireEvent.scroll(axis);
    expect(vp.scrollLeft).toBe(1777);

    fireEvent.scroll(axis);
    expect(vp.scrollLeft).toBe(1777);
  });

  it("recovers cleanly after pointercancel mid-drag and keeps Enter/Space pill activation working after a drag", () => {
    const onTaskClick = vi.fn();
    render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={18}
        totalDuration={40}
        onTaskClick={onTaskClick}
      />,
    );

    const stage = screen.getByTestId("swimlane-stage");
    const pill = screen.getByTestId("swimlane-task-build");

    fireEvent.pointerDown(pill, { button: 0, buttons: 1, pointerId: 25, clientX: 200 });
    fireEvent.pointerMove(pill, { buttons: 1, pointerId: 25, clientX: 150 });
    expect(stage.getAttribute("data-panning")).toBe("true");
    fireEvent.pointerCancel(pill, { pointerId: 25 });
    expect(stage.getAttribute("data-panning")).toBeNull();

    fireEvent.pointerDown(pill, { button: 0, buttons: 1, pointerId: 26, clientX: 200 });
    fireEvent.pointerUp(pill, { pointerId: 26 });
    fireEvent.click(pill);
    expect(onTaskClick).toHaveBeenCalledTimes(1);

    onTaskClick.mockClear();
    fireEvent.pointerDown(pill, { button: 0, buttons: 1, pointerId: 27, clientX: 200 });
    fireEvent.pointerMove(pill, { buttons: 1, pointerId: 27, clientX: 140 });
    fireEvent.pointerUp(pill, { pointerId: 27 });
    fireEvent.keyDown(pill, { key: "Enter" });
    fireEvent.keyDown(pill, { key: " " });
    expect(onTaskClick).toHaveBeenCalledTimes(2);
  });

  it("expands scrub hit area above the axis without blocking pill clicks behind the playhead", () => {
    const onSeek = vi.fn();
    const onTaskClick = vi.fn();
    render(
      <AgentSwimlaneCard
        title="Pricing Page"
        lanes={DEMO_LANES}
        tasks={DEMO_TASKS}
        currentTime={10}
        totalDuration={30}
        scrubbable
        onSeek={onSeek}
        onTaskClick={onTaskClick}
      />,
    );

    const playhead = screen.getByTestId("swimlane-playhead");
    const scrubPad = screen.getByTestId("swimlane-scrub-pad-top");
    const buildPill = screen.getByTestId("swimlane-task-build");

    expect(playhead.className).toContain("pointer-events-none");
    expect(playhead.getAttribute("data-scrub-axis")).toBeNull();
    fireEvent.click(buildPill);
    expect(onTaskClick).toHaveBeenCalledTimes(1);
    expect(onSeek).not.toHaveBeenCalled();

    fireEvent.pointerDown(scrubPad, { button: 0, buttons: 1, pointerId: 31, clientX: 140 });
    fireEvent.pointerMove(scrubPad, { buttons: 1, pointerId: 31, clientX: 170 });
    fireEvent.pointerUp(scrubPad, { pointerId: 31 });
    expect(onSeek).toHaveBeenCalledTimes(2);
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
    expect(viewport.contains(axis)).toBe(false);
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

    const { container } = render(
      <AgentMatrixGlyph pattern={[true, false, true, false, true, false, true, false, true]} />,
    );
    expect(container.querySelectorAll("rect").length).toBe(5);
  });
});
