import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  api, ApiError, type Approval, type Message, type RunState, type SpaceTaskSummary, type StreamActivity, type StreamDraft, type TaskStep,
} from "@/lib/api";
import { clearRunStore } from "@/lib/run-store";
import * as adapter from "@/lib/swimlane-adapter";
import { ChatRunSwimlane, forgetHiddenRuns } from "./ChatRunSwimlane";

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
  forgetHiddenRuns();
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
async function show(props: Partial<Props>) {
  const view = render(element(props));
  await act(async () => {});
  return { ...view, again: async (next: Partial<Props>) => { view.rerender(element(next)); await act(async () => {}); } };
}
const dock = () => screen.queryByTestId("conclave-swimlane-dock");
const card = () => screen.getByTestId("agent-swimlane-card");
const isOpen = () => card().getAttribute("data-expanded") === "true";
const toggle = () => fireEvent.click(screen.getByTestId("swimlane-header-toggle"));
function choose(item: string) {
  fireEvent.click(screen.getByTestId("swimlane-menu-button"));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}
const menu = () => {
  fireEvent.click(screen.getByTestId("swimlane-menu-button"));
  return screen.getAllByRole("menuitem").map((m) => m.textContent);
};

it("shows nothing in a chat without runs", async () => {
  await show({ messages: [message("x", { kind: "chat", task_id: null })] });
  expect(dock()).toBeNull();
  expect(asked).toEqual([]);
});

it("leaves the runs of threads to their threads", async () => {
  const id = fresh();
  await show({ tasks: [task(id, "running", { thread_root_id: "m1" })], streams: [stream(id)], messages: [message(id, { thread_root_id: "m1" })] });
  expect(dock()).toBeNull();
});

it("is open while a run goes on, closes with it, can be put away, and comes back with the next run", async () => {
  const [one, two] = [fresh(), fresh()];
  const { again } = await show({ tasks: [task(one, "running")], streams: [stream(one)] });
  expect(screen.getByLabelText("Run activity")).toBe(dock());
  expect(isOpen()).toBe(true);
  expect(card().textContent).toContain(`Prompt of ${one}`);
  expect(screen.queryByTestId("swimlane-metric-handoffs")).toBeNull();
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toMatch(/2\d s/);

  saved[one] = { status: "done", usage: { latency_ms: 65_000 } };
  await again({ tasks: [task(one, "done")] });
  expect(isOpen()).toBe(false);
  expect(card().getAttribute("data-status")).toBe("done");
  await waitFor(() => expect(screen.getByTestId("swimlane-compact-runtime").textContent).toBe("1m 05s"));

  choose("Hide");
  expect(dock()).toBeNull();
  await again({ tasks: [task(two, "running", { created_at: ago(1) }), task(one, "done")], streams: [stream(two)] });
  expect(card().textContent).toContain(`Prompt of ${two}`);
  expect(isOpen()).toBe(true);
  // An older run doesn't take the place of the one that was put away.
  await again({ tasks: [task(one, "done"), task(fresh(), "done", { created_at: ago(900) })] });
  expect(dock()).toBeNull();
});

it("stays the way the reader left it", async () => {
  const id = fresh();
  const { again } = await show({ tasks: [task(id, "running")], streams: [stream(id)] });
  toggle();
  expect(isOpen()).toBe(false);
  await again({ tasks: [task(id, "running")], streams: [stream(id, { phase: "token", text: "Hi" })] });
  expect(isOpen()).toBe(false);
  toggle();
  await again({ tasks: [task(id, "done")] });
  expect(isOpen()).toBe(true);
});

it("opens an old chat with its last run closed, and has its saved steps", async () => {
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
  expect(isOpen()).toBe(false);
  toggle();
  const pill = screen.getByTestId(`swimlane-task-${last}:s1`);
  expect(pill.textContent).toContain("Searched the warehouse");
  expect(pill.querySelector('[data-source-provider="store1"]')).toBeTruthy();
});

it("asks how a run stands if only its message is there, and goes on asking while it runs", async () => {
  vi.useFakeTimers();
  const id = fresh();
  saved[id] = { status: "running" };
  await show({ messages: [message(id)] });
  expect(isOpen()).toBe(true);
  const before = asked.length;
  saved[id] = { status: "failed" };
  await act(async () => vi.advanceTimersByTimeAsync(2600));
  expect(asked.length).toBeGreaterThan(before);
  expect(card().getAttribute("data-status")).toBe("error");
  expect(card().textContent).toContain("Failed");
  expect(isOpen()).toBe(false);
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

it("keeps the early steps of a long live run, which the live answer no longer lists", async () => {
  vi.useFakeTimers();
  const id = fresh();
  // Alternating tools, so that each step has its own bar.
  const tool = (n: number) => (n % 2 ? "artifacts.create" : "docs.read");
  const activity = (n: number): StreamActivity => ({
    step_id: `s${n}`, tool: tool(n), label: `Step ${n}`, role: "lead", status: "done", started_at: ago(100 - n), ended_at: ago(99 - n),
  });
  const step = (n: number): TaskStep => ({
    stepId: `s${n}`, rootTaskId: id, taskId: id, role: "lead", tool: tool(n), label: `Step ${n}`, replaySafe: true, status: "done",
    startedAt: ago(100 - n), endedAt: ago(99 - n),
  });
  const upTo = (n: number) => ({
    tasks: [task(id, "running", { created_at: ago(101) })],
    streams: [stream(id, { phase: "activity", started_at: ago(101), activities: Array.from({ length: n }, (_, i) => activity(i + 1)).slice(-40) })],
  });
  const save = (n: number) =>
    (saved[id] = { workflow: { phase: "running", activations: 1, pendingApprovals: 0, steps: Array.from({ length: n }, (_, i) => step(i + 1)) } });
  save(5);
  const { again } = await show(upTo(5));
  await again(upTo(60));
  expect(screen.queryByTestId(`swimlane-task-${id}:s15`), "gone from the live answer, and not asked for yet").toBeNull();
  save(58);
  await act(async () => vi.advanceTimersByTimeAsync(8100));
  for (const n of [1, 15, 20, 21, 60]) expect(screen.getByTestId(`swimlane-task-${id}:s${n}`)).toBeTruthy();
  expect(screen.getByTestId("swimlane-metric-steps").textContent).toContain("60/60");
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
  expect(screen.getByTestId("swimlane-metric-runtime").textContent).toMatch(/2\d s/);
});

/** As on a phone, or in a low window. */
function shrink() {
  const real = window.matchMedia;
  const listeners = new Set<() => void>();
  let matches = true;
  window.matchMedia = ((media: string) => ({
    media, matches: media.includes("max-width: 768px") && matches,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn), removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  })) as unknown as typeof window.matchMedia;
  return {
    listeners,
    restore: () => (window.matchMedia = real),
    grow: () => act(async () => { matches = false; listeners.forEach((fn) => fn()); }),
  };
}

it("is closed where there is little room, until it is opened or there is more", async () => {
  const screenSize = shrink();
  try {
    const [one, two] = [fresh(), fresh()];
    const { again, unmount } = await show({ tasks: [task(one, "running")], streams: [stream(one)] });
    expect(isOpen()).toBe(false);
    toggle();
    expect(isOpen()).toBe(true);
    await again({ tasks: [task(two, "running")], streams: [stream(two)] });
    expect(isOpen()).toBe(false);
    await screenSize.grow();
    expect(isOpen()).toBe(true);
    unmount();
    expect(screenSize.listeners.size).toBe(0);
  } finally {
    screenSize.restore();
  }
});

it("doesn't open for a run that only the last visit says goes on", async () => {
  const id = fresh();
  const { again } = await show({ tasks: [task(id, "running")], tasksFresh: false });
  expect(isOpen()).toBe(false);
  await again({ tasks: [task(id, "running")], tasksFresh: false, streams: [stream(id)] });
  expect(isOpen()).toBe(true);
  await again({ tasks: [task(id, "running")], tasksFresh: true });
  expect(isOpen()).toBe(true);
});

it("keeps a run put away when the page is opened again, for the person who did", async () => {
  const id = fresh();
  const props = { tasks: [task(id, "done")] };
  const { unmount } = await show(props);
  choose("Hide");
  expect(dock()).toBeNull();
  unmount();
  forgetHiddenRuns(); // the page is loaded anew, in the same tab
  const mine = await show(props);
  expect(dock()).toBeNull();
  mine.unmount();
  await show({ ...props, me: "ben" });
  expect(dock()).toBeTruthy();
});

it("puts a run away also where the browser keeps nothing, and forgets the oldest of many", async () => {
  const [id, next] = [fresh(), fresh()];
  const full = vi.spyOn(sessionStorage, "setItem").mockImplementation(() => { throw new Error("full"); });
  const { unmount } = await show({ tasks: [task(id, "done")] });
  choose("Hide");
  expect(dock()).toBeNull();
  unmount();
  (await show({ tasks: [task(id, "done")] })).unmount();
  expect(dock()).toBeNull();
  full.mockRestore();

  const many = Array.from({ length: 60 }, (_, i) => `old${i}`);
  sessionStorage.setItem("conclave.hiddenSwimlanes.ana", JSON.stringify(many));
  await show({ tasks: [task(next, "done")] });
  choose("Hide");
  expect(JSON.parse(sessionStorage.getItem("conclave.hiddenSwimlanes.ana")!)).toEqual([...many.slice(1), next]);
});

it("hands the focus to the message box when it is put away", async () => {
  const id = fresh();
  const page = (box: boolean) => (
    <div>
      <button type="button">Before</button>
      {element({ tasks: [task(id, "done")] })}
      {box && <form><button type="button">Attach</button><textarea aria-label="Message" /></form>}
    </div>
  );
  const view = render(page(true));
  await act(async () => {});
  screen.getByTestId("swimlane-menu-button").focus();
  choose("Hide");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Message")));

  // Where nobody can write, to what is left.
  view.unmount();
  sessionStorage.clear();
  render(page(false));
  await act(async () => {});
  choose("Hide");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Before" })));
});

const handOver = (root: string, n: number, status = "running") => ({
  step_id: `d${n}`, tool: "delegate.subagent", label: `Part ${n}`, title: `Part ${n}`, role: "lead", status,
  agent_task_id: root, child_task_id: `${root}_${n}`, queued_at: ago(15), started_at: ago(15),
});

it("shows a lane for each subagent, and that one of them waits for a person", async () => {
  const id = fresh();
  const onOpenTask = vi.fn();
  const streams = [stream(id, { phase: "activity", activities: [1, 2, 3].map((n) => handOver(id, n)) })];
  const { again } = await show({ tasks: [task(id, "running")], streams, onOpenTask });
  for (const n of [1, 2, 3]) expect(screen.getByRole("button", { name: `Part ${n} (Subtask)` })).toBeTruthy();
  expect(card().textContent).toContain("3 of 3 subtasks active");
  expect(screen.getByTestId("swimlane-metric-handoffs").textContent).toContain("0/3");
  fireEvent.click(screen.getByTestId("swimlane-task-subpill:d2"));
  expect(onOpenTask).toHaveBeenCalledWith(id);

  const asks = (task_id: string): Approval => ({ approval_id: "a1", task_id, approver: "ana", tool: "actions.send", status: "pending", summary: {} });
  await again({ tasks: [task(id, "running")], streams, approvals: [asks("someone_elses")] });
  expect(card().getAttribute("data-status")).toBe("running");
  await again({ tasks: [task(id, "running")], streams, approvals: [asks(`${id}_2`)] });
  expect(card().getAttribute("data-status"), "the others go on").toBe("running");
  expect(card().textContent).toContain("1 waiting for approval · 2 active");
  expect(screen.getByTestId("swimlane-task-subpill:d2").textContent).toContain("Waiting for approval");
  await again({ tasks: [task(id, "running")], streams, approvals: [1, 2, 3].map((n) => ({ ...asks(`${id}_${n}`), approval_id: `a${n}` })) });
  expect(card().getAttribute("data-status")).toBe("paused");
  expect(card().textContent).toContain("Waiting for approval");
  expect(isOpen()).toBe(true);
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
  await again({ tasks: [task(bens, "done", { requested_by: "ben" }), task(mine, "running")], streams: [stream(mine)] });
  expect(card().getAttribute("aria-label")).toBe(`Prompt of ${mine}`);
  expect(screen.queryByRole("group", { name: "Active runs" })).toBeNull();
});

it("offers what can be done with a run", async () => {
  const id = fresh();
  const on = { onOpenTask: vi.fn(), onLineage: vi.fn(), onCancelTask: vi.fn() };
  const { again } = await show({ tasks: [task(id, "running")], streams: [stream(id)], ...on });
  expect(menu()).toEqual(["View run details", "How it was made", "Stop run"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Stop run" }));
  choose("View run details");
  choose("How it was made");
  for (const fn of Object.values(on)) expect(fn.mock.calls).toEqual([[id]]);
  await again({ tasks: [task(id, "cancelled")], onOpenTask: on.onOpenTask, onCancelTask: on.onCancelTask });
  expect(menu()).toEqual(["View run details", "Hide"]);
});

it("is closed in a thread until it is opened", async () => {
  const id = fresh();
  const props = { inThread: true, messages: [message(id, { thread_root_id: "m1" })], streams: [stream(id, { thread_root_id: "m1" })] };
  const { again } = await show(props);
  expect(isOpen()).toBe(false);
  toggle();
  expect(isOpen()).toBe(true);
  await again({ ...props, streams: [], messages: [...props.messages, message(id, { kind: "agent", body: { text: "Hi" } })] });
  expect(card().getAttribute("data-status")).toBe("done");
  expect(isOpen()).toBe(true);
});

it("goes by the room's word on a thread's run, and isn't mistaken for the room's own", async () => {
  const id = fresh();
  const props = { inThread: true, messages: [message(id, { thread_root_id: "m1" })] };
  const { again } = await show({ ...props, taskStatuses: { [id]: "running" } });
  expect(screen.getByLabelText("Thread run activity")).toBe(dock());
  expect(screen.queryByLabelText("Run activity")).toBeNull();
  expect(card().getAttribute("data-status")).toBe("running");
  await again({ ...props, taskStatuses: { [id]: "failed" } });
  expect(card().getAttribute("data-status")).toBe("error");
  expect(isOpen()).toBe(false);
});
