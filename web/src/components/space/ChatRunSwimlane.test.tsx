import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  api, ApiError, type Approval, type Message, type RunState, type SpaceTaskSummary, type StreamActivity, type StreamDraft, type TaskStep,
} from "@/lib/api";
import { clearRunStore } from "@/lib/run-store";
import * as adapter from "@/lib/swimlane-adapter";
import { ChatRunSwimlane } from "./ChatRunSwimlane";

vi.mock("@/lib/swimlane-adapter", async (real) => {
  const actual = await real<typeof import("@/lib/swimlane-adapter")>();
  return { ...actual, buildRunSwimlane: vi.fn(actual.buildRunSwimlane) };
});

type Props = ComponentProps<typeof ChatRunSwimlane>;
let nth = 0;
const fresh = () => `t${++nth}`;
const ago = (sec: number) => new Date(Date.now() - sec * 1000).toISOString();

let saved: Record<string, Partial<RunState>> = {};
let asked: string[] = [];
/** Lets a test hold an answer back. */
let hold: Promise<void> | undefined;
let refuse: Error | undefined;
beforeEach(() => {
  hold = refuse = undefined;
  saved = {};
  asked = [];
  vi.spyOn(api, "run").mockImplementation(async (id) => {
    asked.push(id);
    await hold;
    if (refuse) throw refuse;
    const over = saved[id];
    const status = over?.status ?? "running";
    return {
      task_id: id,
      status,
      requested_by: "ana",
      role: "lead",
      workflow: { phase: status, activations: 1, pendingApprovals: 0, steps: [] },
      ...over,
    } as RunState;
  });
});
afterEach(() => {
  clearRunStore();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const task = (id: string, status: string, over: Partial<SpaceTaskSummary> = {}): SpaceTaskSummary => ({
  task_id: id, status, requested_by: "ana", prompt: `Prompt of ${id}`, created_at: ago(20), ...over,
});
const stream = (id: string, over: Partial<StreamDraft> = {}): StreamDraft => ({
  task_id: id, role: "lead", text: "", thinking: "", activities: [], steers: [], seq: 1, phase: "thinking", started_at: ago(20), ...over,
});
const message = (id: string, over: Partial<Message> = {}): Message => ({
  message_id: `m_${id}_${over.kind ?? "task"}`, epoch: 1, author: "ana", kind: "task", body: { prompt: `Prompt of ${id}` }, task_id: id,
  created_at: ago(20), ...over,
});

const element = (props: Partial<Props>) => <ChatRunSwimlane me="ana" messages={[]} streams={[]} {...props} />;
async function show(props: Partial<Props>, { opened = true } = {}) {
  const view = render(element(props));
  await act(async () => {});
  if (opened && trigger()) await open();
  return { ...view, again: async (next: Partial<Props>) => { view.rerender(element(next)); await act(async () => {}); } };
}
const trigger = () => screen.queryByTestId("conclave-swimlane-trigger");
const cue = () => trigger()!.getAttribute("data-run-state");
const popover = () => screen.queryByTestId("conclave-swimlane-popover");
const card = () => screen.getByTestId("agent-swimlane-card");
async function open() {
  fireEvent.click(trigger()!);
  await act(async () => {});
}
function choose(item: string) {
  fireEvent.click(screen.getByTestId("swimlane-menu-button"));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}
const menu = () => {
  fireEvent.click(screen.getByTestId("swimlane-menu-button"));
  return screen.getAllByRole("menuitem").map((m) => m.textContent);
};
/** The bars of the agent's own lane, as [label, left, width] in the card's pixels. */
const leadBars = (id: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-testid^="swimlane-task-${id}:"]`)].map((p) => [
    p.getAttribute("title"), p.style.left, p.style.width,
  ]);

it("shows nothing in a chat without runs", async () => {
  await show({ messages: [message("x", { kind: "chat", task_id: null })] });
  expect(trigger()).toBeNull();
  expect(asked).toEqual([]);
});

it("leaves the runs of threads to their threads", async () => {
  const id = fresh();
  await show({ tasks: [task(id, "running", { thread_root_id: "m1" })], streams: [stream(id)], messages: [message(id, { thread_root_id: "m1" })] });
  expect(trigger()).toBeNull();
});

it("is a button in the header that says a run goes on, and opens its time line", async () => {
  const id = fresh();
  const { again } = await show({ tasks: [task(id, "running")], streams: [stream(id)] }, { opened: false });
  expect(trigger()!.getAttribute("aria-label")).toBe("Agent activity timeline, run in progress");
  expect(trigger()!.getAttribute("title")).toBe("Agent activity timeline");
  expect(cue()).toBe("running");
  expect(trigger()!.querySelector(".run-timeline-dot")).toBeTruthy();
  // Nothing of the card takes room in the chat until it is asked for.
  expect(popover()).toBeNull();
  expect(screen.queryByTestId("agent-swimlane-card")).toBeNull();

  await open();
  expect(trigger()!.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByLabelText("Run activity")).toBe(popover());
  expect(card().getAttribute("data-expanded")).toBe("true");
  expect(card().textContent).toContain(`Prompt of ${id}`);
  expect(screen.getByTestId("conclave-swimlane-status").textContent).toBe("Running");
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toMatch(/2\d s/);

  saved[id] = { status: "done", usage: { latency_ms: 65_000 } };
  await again({ tasks: [task(id, "done")] });
  expect(cue()).toBe("idle");
  expect(trigger()!.getAttribute("aria-label")).toBe("Agent activity timeline");
  expect(trigger()!.querySelector(".run-timeline-dot")).toBeNull();
  expect(card().getAttribute("data-status")).toBe("done");
  expect(screen.getByTestId("conclave-swimlane-status").textContent).toBe("Done");
  await waitFor(() => expect(screen.getByTestId("swimlane-metric-runtime").textContent).toContain("1m 05s"));
});

// A click elsewhere closes it too. This page can't tell that to a popover, so the check in a real browser does.
it("closes on Escape and on a second click on its button, and opens again", async () => {
  const id = fresh();
  await show({ tasks: [task(id, "done")] });
  const closed = () => waitFor(() => expect(popover()).toBeNull());

  expect(popover()).toBeTruthy();
  fireEvent.keyDown(popover()!, { key: "Escape" });
  await closed();
  expect(trigger()!.getAttribute("aria-expanded")).toBe("false");

  await open();
  expect(popover()).toBeTruthy();
  fireEvent.click(trigger()!);
  await closed();

  await open();
  expect(card().textContent).toContain(`Prompt of ${id}`);
});

it("shows neither a share of the work done nor a count of steps: nobody knows how many there will be", async () => {
  const id = fresh();
  await show({ tasks: [task(id, "running")], streams: [stream(id, { activities: [handOver(id, 1)] })] });
  expect(screen.queryByTestId("swimlane-progress-bar")).toBeNull();
  expect(screen.queryByTestId("swimlane-progress-pct")).toBeNull();
  expect(screen.queryByTestId("swimlane-metric-steps")).toBeNull();
  expect(card().textContent).not.toMatch(/\d+%/);
  // What is left is on one row: how many subtasks are back, and how long the run has taken, with the card's own clock.
  const footer = screen.getByTestId("swimlane-footer");
  expect([...footer.querySelectorAll("[data-testid^=swimlane-metric-]")].map((m) => m.getAttribute("data-testid"))).toEqual([
    "swimlane-metric-handoffs", "swimlane-metric-runtime",
  ]);
  expect(screen.getByTestId("swimlane-metric-handoffs").textContent).toBe("Subtasks0/1");
  expect(screen.getByTestId("swimlane-metric-runtime").querySelector("svg circle")).toBeTruthy();
});

it("is as wide as the window lets it, in a room and in a thread", async () => {
  const id = fresh();
  const width = () => popover()!.style.width;
  const resize = (to: number) => act(async () => { window.innerWidth = to; window.dispatchEvent(new Event("resize")); });
  const was = window.innerWidth;
  try {
    const view = await show({ tasks: [task(id, "done")] });
    await resize(1280);
    expect(width()).toBe("560px");
    await resize(390);
    expect(width()).toBe("366px");
    view.unmount();
    await show({ inThread: true, messages: [message(id, { thread_root_id: "m1" })], taskStatuses: { [id]: "done" } });
    expect(width()).toBe("366px");
    await resize(1280);
    expect(width()).toBe("420px");
  } finally {
    window.innerWidth = was;
  }
});

it("opens an old chat with its last run, and has its saved steps", async () => {
  const [old, last] = [fresh(), fresh()];
  saved[last] = {
    status: "done",
    workflow: {
      phase: "done", activations: 1, pendingApprovals: 0,
      steps: [{ stepId: "s1", rootTaskId: last, taskId: last, role: "lead", tool: "store1.query", label: "Query", replaySafe: true, status: "done", startedAt: ago(19), endedAt: ago(15) }],
    },
  };
  await show({ tasks: [task(old, "done", { created_at: ago(900) }), task(last, "done")] });
  expect(asked).toEqual([last]);
  expect(cue()).toBe("idle");
  const pill = await waitFor(() => {
    const found = document.querySelector('[data-task-pill][title^="Searched the warehouse"]');
    expect(found).toBeTruthy();
    return found!;
  });
  // The bar's mark stands by itself: no tile, no ring, no box inside the bar.
  const mark = pill.querySelector('[data-source-provider="store1"]')!;
  expect(mark.getAttribute("data-source-glyph")).toBe("icon");
  expect(mark.className).not.toMatch(/ring|border|bg-|rounded/);
  expect(mark.querySelector("svg")).toBeTruthy();
});

it("asks how a run stands if only its message is there, and goes on asking while it runs, also behind a closed button", async () => {
  vi.useFakeTimers();
  const id = fresh();
  saved[id] = { status: "running" };
  await show({ messages: [message(id)] }, { opened: false });
  expect(cue()).toBe("running");
  const before = asked.length;
  saved[id] = { status: "failed" };
  await act(async () => vi.advanceTimersByTimeAsync(2600));
  expect(asked.length).toBeGreaterThan(before);
  expect(cue()).toBe("idle");
  await open();
  expect(card().getAttribute("data-status")).toBe("error");
  expect(screen.getByTestId("conclave-swimlane-status").textContent).toBe("Failed");
  const after = asked.length;
  await act(async () => vi.advanceTimersByTimeAsync(20_000));
  expect(asked.length).toBeLessThanOrEqual(after + 1);
});

it("asks only now and then while the answer streams", async () => {
  vi.useFakeTimers();
  const id = fresh();
  await show({ tasks: [task(id, "running")], streams: [stream(id)] });
  await act(async () => vi.advanceTimersByTimeAsync(7900));
  expect(asked).toEqual([id]);
  await act(async () => vi.advanceTimersByTimeAsync(200));
  expect(asked).toEqual([id, id]);
});

it("works nothing out behind a closed button, and draws nothing again each second", async () => {
  vi.useFakeTimers();
  const id = fresh();
  const built = vi.mocked(adapter.buildRunSwimlane);
  built.mockClear();
  const props = { tasks: [task(id, "running")], streams: [stream(id, { activities: [handOver(id, 1)] })] };
  const { again } = await show(props, { opened: false });
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  await again(props);
  expect(built).not.toHaveBeenCalled();
  await open();
  expect(built).toHaveBeenCalled();
  // Closed again, it stops.
  fireEvent.click(trigger()!);
  await act(async () => vi.advanceTimersByTimeAsync(600));
  expect(popover()).toBeNull();
  built.mockClear();
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(built).not.toHaveBeenCalled();
});

/** A run of quick steps, the first of them `first` seconds in. Steps come in pairs, a search and then a file. */
function longRun(id: string, age: number, first: number) {
  const tool = (n: number) => (n % 2 ? "docs.read" : "artifacts.create");
  const at = (n: number) => age - first - (n - 1) * 3;
  const activity = (n: number): StreamActivity => ({
    step_id: `s${n}`, tool: tool(n), label: `Step ${n}`, role: "lead", status: "done", started_at: ago(at(n)), ended_at: ago(at(n) - 0.2),
  });
  const step = (n: number): TaskStep => ({
    stepId: `s${n}`, rootTaskId: id, taskId: id, role: "lead", tool: tool(n), label: `Step ${n}`, replaySafe: true, status: "done",
    startedAt: ago(at(n)), endedAt: ago(at(n) - 0.2),
  });
  return {
    /** As the room shows it: the server's live answer lists only the latest 40 steps. */
    upTo: (n: number) => ({
      tasks: [task(id, "running", { created_at: ago(age) })],
      streams: [stream(id, { phase: "activity", started_at: ago(age), activities: Array.from({ length: n }, (_, i) => activity(i + 1)).slice(-40) })],
    }),
    save: (n: number) =>
      (saved[id] = { created_at: ago(age), workflow: { phase: "running", activations: 1, pendingApprovals: 0, steps: Array.from({ length: n }, (_, i) => step(i + 1)) } }),
  };
}
/** The bar the run starts with: what went on from 0:00 until its first step. */
const firstBar = (id: string) => {
  const pill = screen.getByTestId(`swimlane-task-${id}:start`);
  return { title: pill.getAttribute("title"), left: pill.style.left, width: parseFloat(pill.style.width) };
};

it("keeps the early steps of a long live run, which the live answer no longer lists", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-26T10:00:00Z") });
  const id = fresh();
  const run = longRun(id, 200, 17.6);
  run.save(5);
  const { again } = await show(run.upTo(5));
  const was = firstBar(id);
  // 17.6 seconds at the 8 pixels each of a run of three minutes, less the gap to the next bar.
  expect(was).toEqual({ title: "Reasoning", left: "26px", width: 17.6 * 8 - 3 });
  await again(run.upTo(60));
  run.save(58);
  await act(async () => vi.advanceTimersByTimeAsync(8100));
  // The bar of the first seconds is where it was, though the live answer starts at step 21 by now.
  expect(firstBar(id)).toEqual(was);
  expect(screen.getByTestId(`swimlane-task-${id}:s1`)).toBeTruthy();
});

it("has the first bar where it was after the room was left and come back to", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-26T10:00:00Z") });
  const id = fresh();
  const run = longRun(id, 66, 17.6);
  run.save(12);
  const there = run.upTo(12);
  const { again } = await show(there);
  const was = firstBar(id);
  // The bars that are over. The last one is what goes on now, and grows.
  const bars = leadBars(id).slice(0, 2);
  expect(bars).toHaveLength(2);
  expect(was).toEqual({ title: "Reasoning", left: "26px", width: 17.6 * 16 - 3 });
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toContain("1m 06s");

  // Another room: no runs of this one, and its live answers are dropped. The button goes with them.
  await again({ tasks: [], streams: [] });
  expect(trigger()).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(20_000));

  // Back: first only what the room lists, from the last visit, and what was saved.
  await again({ tasks: there.tasks, tasksFresh: false, streams: [] });
  expect(popover(), "it doesn't open by itself").toBeNull();
  await open();
  expect(firstBar(id)).toEqual(was);
  expect(leadBars(id).slice(0, 2)).toEqual(bars);
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toContain("1m 26s");
  // Then the snapshot of the live answer, with the server's word on when the run began.
  await again({ ...there, tasksFresh: true });
  expect(firstBar(id)).toEqual(was);
  expect(leadBars(id).slice(0, 2)).toEqual(bars);
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toContain("1m 26s");
});

it("has the first bar where it was after the popover was closed and opened again, and once the run is over", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-26T10:00:00Z") });
  const id = fresh();
  const run = longRun(id, 66, 17.6);
  run.save(12);
  const { again } = await show(run.upTo(12));
  const was = firstBar(id);
  const bars = leadBars(id).slice(0, 2);

  fireEvent.click(trigger()!);
  await act(async () => vi.advanceTimersByTimeAsync(10_000));
  expect(popover()).toBeNull();
  await open();
  expect(firstBar(id)).toEqual(was);
  expect(leadBars(id).slice(0, 2)).toEqual(bars);
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toContain("1m 16s");

  // Over: the live answer is gone, and the whole run is shown at once. It still starts at 0:00 with that bar.
  saved[id] = { ...saved[id], status: "done", ended_at: ago(0) };
  await again({ tasks: [task(id, "done", { created_at: ago(76), ended_at: ago(0) })], streams: [] });
  await act(async () => vi.advanceTimersByTimeAsync(3000));
  const over = firstBar(id);
  expect(over).toMatchObject({ title: "Reasoning", left: "26px" });
  expect(over.width).toBeGreaterThan(60);
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toContain("1m 16s");
});

it("ignores an answer about a run that is no longer the one shown, or after it is gone", async () => {
  const [one, two] = [fresh(), fresh()];
  let release!: () => void;
  hold = new Promise((r) => (release = r));
  saved[one] = { status: "failed" };
  saved[two] = { status: "running" };
  const { again, unmount } = await show({ messages: [message(one)] });
  await again({ messages: [message(two)] });
  expect(asked).toEqual([one, two]);
  await act(async () => release());
  expect(card().getAttribute("aria-label")).toBe(`Prompt of ${two}`);
  expect(card().getAttribute("data-status")).toBe("running");

  const problems = vi.spyOn(console, "error");
  hold = new Promise((r) => (release = r));
  await again({ messages: [message(fresh())] });
  unmount();
  await act(async () => release());
  expect(problems).not.toHaveBeenCalled();
  const count = asked.length;
  vi.useFakeTimers();
  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(asked).toHaveLength(count);
});

it.each([403, 404])("doesn't go on asking for a run it can't have (%i)", async (status) => {
  vi.useFakeTimers();
  refuse = new ApiError(status, "No");
  const id = fresh();
  const props = { tasks: [task(id, "running")] };
  const { again } = await show(props);
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  await again({ ...props, streams: [stream(id)] });
  await again({ tasks: [task(id, "done")] });
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(asked).toEqual([id]);
  expect(card().getAttribute("data-status"), "what the room knows is still shown").toBe("done");
});

it("isn't worked out anew for each word of the answer", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-26T10:00:00.100Z"));
  const id = fresh();
  const base = stream(id, { phase: "token", activities: [handOver(id, 1)], subagents: [], updatedAt: Date.now() });
  const say = (text: string) => ({ tasks: tasksOf, streams: [{ ...base, text, thinking: text, seq: text.length, updatedAt: Date.now() }], onCancelTask: () => {} });
  const tasksOf = [task(id, "running")];
  const { again } = await show(say("The"));
  const built = vi.mocked(adapter.buildRunSwimlane);
  built.mockClear();
  for (let i = 1; i <= 20; i++) {
    vi.setSystemTime(Date.now() + 40);
    await again(say("The" + " word".repeat(i)));
  }
  expect(built).not.toHaveBeenCalled();
  // A step or a second later there is something new to show.
  await again({ ...say("The word"), streams: [{ ...base, text: "The", activities: [handOver(id, 1), handOver(id, 2)] }] });
  expect(built).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(built.mock.calls.length).toBeGreaterThan(1);
});

it("runs by the server's clock, and stands still where that says while everything waits", async () => {
  const id = fresh();
  // This computer is five minutes ahead.
  const said = (sec: number) => ago(sec + 300);
  const at = { started_at: said(20), serverClockOffsetMs: -300_000 };
  const props = { tasks: [task(id, "running", { created_at: said(20) })], streams: [stream(id, at)] };
  const { again } = await show(props);
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toMatch(/2\d s/);
  const asks: Approval = { approval_id: "a1", task_id: id, approver: "ana", tool: "actions.send", status: "pending", summary: {} };
  await again({ ...props, approvals: [asks] });
  expect(card().getAttribute("data-status")).toBe("paused");
  expect(cue()).toBe("waiting");
  expect(screen.getByTestId("conclave-swimlane-status").textContent).toBe("Needs approval");
  expect(screen.queryByTestId("swimlane-status-badge"), "said once").toBeNull();
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toMatch(/2\d s/);
});

it("says nothing goes on for a run that only the last visit knows of", async () => {
  const id = fresh();
  const { again } = await show({ tasks: [task(id, "running")], tasksFresh: false }, { opened: false });
  expect(cue()).toBe("idle");
  await again({ tasks: [task(id, "running")], tasksFresh: false, streams: [stream(id)] });
  expect(cue()).toBe("running");
  await again({ tasks: [task(id, "running")], tasksFresh: true });
  expect(cue()).toBe("running");
});

const handOver = (root: string, n: number, status = "running") => ({
  step_id: `d${n}`, tool: "delegate.subagent", label: `Part ${n}`, title: `Part ${n}`, role: "lead", status,
  agent_task_id: root, child_task_id: `${root}_${n}`, queued_at: ago(15), started_at: ago(15),
});

it("shows a lane for each subtask with its name on its bar, and that one of them waits for a person", async () => {
  const id = fresh();
  const onOpenTask = vi.fn();
  const streams = [stream(id, { phase: "activity", activities: [1, 2, 3].map((n) => handOver(id, n)) })];
  const props = { tasks: [task(id, "running")], streams, onOpenTask };
  const { again } = await show(props);
  for (const n of [1, 2, 3]) {
    expect(screen.getByRole("button", { name: `Part ${n} (Subtask)` })).toBeTruthy();
    expect(screen.getByTestId(`swimlane-task-d${n}:work`).textContent).toContain(`Part ${n}`);
  }
  expect(card().textContent).toContain("3 of 3 subtasks active");
  expect(screen.getByTestId("swimlane-metric-handoffs").textContent).toContain("0/3");
  // Every lane has one row.
  const tops = new Set([1, 2, 3].map((n) => screen.getByTestId(`swimlane-task-d${n}:work`).style.top));
  expect(tops.size).toBe(3);
  fireEvent.click(screen.getByTestId("swimlane-task-d2:work"));
  expect(onOpenTask).toHaveBeenCalledWith(id);
  await waitFor(() => expect(popover(), "to make room for the run's details").toBeNull());

  const asks = (task_id: string): Approval => ({ approval_id: "a1", task_id, approver: "ana", tool: "actions.send", status: "pending", summary: {} });
  await again({ ...props, approvals: [asks("someone_elses")] });
  expect(cue()).toBe("running");
  await again({ ...props, approvals: [asks(`${id}_2`)] });
  expect(cue(), "seen without opening it").toBe("waiting");
  expect(trigger()!.getAttribute("aria-label")).toBe("Agent activity timeline, waiting for approval");
  await open();
  expect(card().getAttribute("data-status"), "the others go on").toBe("running");
  expect(card().textContent).toContain("1 waiting for approval · 2 active");
  expect(screen.getByTestId("swimlane-task-d2:work").textContent).toContain("Waiting for approval");
  await again({ ...props, approvals: [1, 2, 3].map((n) => ({ ...asks(`${id}_${n}`), approval_id: `a${n}` })) });
  expect(card().getAttribute("data-status")).toBe("paused");
  expect(screen.getByTestId("conclave-swimlane-status").textContent).toBe("Needs approval");
});

it("prefers one's own run, and lets one switch between those going on", async () => {
  const [mine, bens] = [fresh(), fresh()];
  const props = {
    tasks: [task(bens, "running", { requested_by: "ben", created_at: ago(2) }), task(mine, "running")],
    streams: [stream(bens), stream(mine)],
  };
  const { again } = await show(props);
  const runs = within(screen.getByRole("group", { name: "Active runs" }));
  expect(runs.getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
    [`Prompt of ${mine}`, "true"],
    [`Prompt of ${bens}`, "false"],
  ]);
  expect(card().getAttribute("aria-label")).toBe(`Prompt of ${mine}`);
  fireEvent.click(runs.getByRole("button", { name: `Prompt of ${bens}` }));
  await act(async () => {});
  expect(card().getAttribute("aria-label")).toBe(`Prompt of ${bens}`);
  expect(popover(), "the popover stays").toBeTruthy();
  await again({ tasks: [task(bens, "done", { requested_by: "ben" }), task(mine, "running")], streams: [stream(mine)] });
  expect(card().getAttribute("aria-label")).toBe(`Prompt of ${mine}`);
  expect(screen.queryByRole("group", { name: "Active runs" })).toBeNull();
});

it("offers what can be done with a run, and gets out of the way of it", async () => {
  const id = fresh();
  const on = { onOpenTask: vi.fn(), onLineage: vi.fn(), onCancelTask: vi.fn() };
  const props = { tasks: [task(id, "running")], streams: [stream(id)], ...on };
  const { again } = await show(props);
  expect(menu()).toEqual(["View run details", "How it was made", "Stop run"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Stop run" }));
  await waitFor(() => expect(popover()).toBeNull());
  await open();
  choose("View run details");
  await waitFor(() => expect(popover()).toBeNull());
  await open();
  choose("How it was made");
  for (const fn of Object.values(on)) expect(fn.mock.calls).toEqual([[id]]);
  await waitFor(() => expect(popover()).toBeNull());
  await again({ tasks: [task(id, "cancelled")], onOpenTask: on.onOpenTask, onCancelTask: on.onCancelTask });
  await open();
  expect(menu()).toEqual(["View run details"]);
  expect(screen.getByTestId("conclave-swimlane-status").textContent).toBe("Stopped");
});

it("is the same button in a thread, for the thread's run", async () => {
  const id = fresh();
  const props = { inThread: true, messages: [message(id, { thread_root_id: "m1" })], streams: [stream(id, { thread_root_id: "m1" })] };
  const { again } = await show(props, { opened: false });
  expect(trigger()!.getAttribute("aria-label")).toBe("Thread run timeline, run in progress");
  await open();
  expect(screen.getByLabelText("Thread run activity")).toBe(popover());
  expect(screen.queryByLabelText("Run activity")).toBeNull();
  await again({ ...props, streams: [], messages: [...props.messages, message(id, { kind: "agent", body: { text: "Hi" } })] });
  expect(card().getAttribute("data-status")).toBe("done");
  expect(cue()).toBe("idle");
});

it("goes by the room's word on a thread's run", async () => {
  const id = fresh();
  const props = { inThread: true, messages: [message(id, { thread_root_id: "m1" })] };
  const { again } = await show({ ...props, taskStatuses: { [id]: "running" } });
  expect(card().getAttribute("data-status")).toBe("running");
  expect(cue()).toBe("running");
  await again({ ...props, taskStatuses: { [id]: "failed" } });
  expect(card().getAttribute("data-status")).toBe("error");
  expect(cue()).toBe("idle");
});
