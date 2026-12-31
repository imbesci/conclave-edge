import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast } from "sonner";

import {
  clearClientCaches,
  getServerClockOffsetMs,
  setCachedSpace,
  type ModelsCatalog,
  type SpaceDetail,
  type SpaceTaskSummary,
  type StreamDraft,
  type StreamEvent,
} from "@/lib/api";
import { DEFAULT_USER_PREFERENCES, UserPreferencesContext } from "@/lib/account/preferences";
import { clearDrafts, readDraft, roomDraftKey } from "@/lib/rooms/drafts";
import { clearPendingSends } from "@/lib/rooms/pending-sends/clear-pending-sends";
import { SpaceContext } from "@/lib/rooms/space-context";
import { FakeSocket } from "@/test/fake-socket";
import recorded from "@/test/subagent-frames.json";
import { SpaceView } from "./SpaceView";
import { reduceStreamEvent } from "./logic/reduce-stream-event";

let tasks: unknown[] = [];

beforeEach(() => {
  clearClientCaches();
  clearDrafts();
  clearPendingSends();
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input, "http://x").pathname;
    const answer = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
    if (path === "/api/spaces/s1")
      return answer({
        space_id: "s1",
        kind: "personal",
        name: "Deal",
        current_epoch: 1,
        member: true,
        members: ["ana"],
        people: [],
      });
    if (path === "/api/spaces/s1/tasks") return answer(tasks);
    if (path.endsWith("/messages") || path.endsWith("/messages/page"))
      return answer({ messages: [], older: null, newer: null, focus_id: null, thread_root_id: null });
    if (path === "/api/models" || path.startsWith("/api/runs/")) return answer({});
    return answer([]);
  });
});
afterEach(() => vi.unstubAllGlobals());

const running = { task_id: "t1", status: "running", requested_by: "ana", thread_root_id: null };
const steering = () => screen.queryByPlaceholderText(/Steer the live agent/);

function open(spaceId = "s1") {
  return render(room(spaceId));
}

function room(spaceId: string, modelsCatalog?: ModelsCatalog) {
  return (
    <SpaceContext value={{ spaceId, me: "ana" }}>
      <SpaceView
        modelsCatalog={modelsCatalog}
        spaceId={spaceId}
        me="ana"
        allSpaces={[]}
        onSelectSpace={() => {}}
        onRefreshSpaces={() => {}}
        onOpenTask={() => {}}
        onLeftSpace={() => {}}
        onAuthExpired={() => {}}
      />
    </SpaceContext>
  );
}

it("stops steering a run that was stopped somewhere else", async () => {
  tasks = [running];
  open();
  await waitFor(() => expect(steering()).toBeTruthy());
  tasks = [{ ...running, status: "cancelled" }];
  await act(async () =>
    FakeSocket.last().receive({ stream: { type: "stream", kind: "clear", task_id: "t1", space_id: "s1" } }),
  );
  await waitFor(() => expect(steering()).toBeNull());
});

it("drops a live answer that ended while the connection was down", async () => {
  tasks = [];
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  await act(async () => {
    FakeSocket.last().onopen?.();
    FakeSocket.last().receive({
      stream: { type: "stream", kind: "token", task_id: "t1", space_id: "s1", delta: "Half an ans", seq: 1 },
    });
  });
  expect(screen.getByTestId("conclave-stream-card")).toBeTruthy();
  await act(async () => FakeSocket.last().onopen?.());
  await waitFor(() => expect(screen.queryByTestId("conclave-stream-card")).toBeNull());
  expect(steering()).toBeNull();
});

it("shows a run where it is when the page is opened again: its true time, and what it is writing", async () => {
  tasks = [{ ...running, created_at: new Date(Date.now() - 125_000).toISOString() }];
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  const step = { step_id: "s", tool: "sandbox.load_data", label: "Load data", role: "lead", status: "done" };
  const say = (stream: object) =>
    act(async () =>
      FakeSocket.last().receive({ stream: { type: "stream", task_id: "t1", space_id: "s1", ...stream } }),
    );
  await say({
    kind: "snapshot",
    text: "",
    thinking: "Hm",
    activities: [step],
    steers: [],
    seq: 5,
    phase: "writing",
    writing: { tool: "sandbox.python", lines: 140 },
  });
  await waitFor(() => expect(screen.getByTestId("conclave-stream-card").textContent).toMatch(/2m 0\ds/));
  expect(screen.getByTestId("conclave-stream-card").textContent).toContain("Writing code · 140 lines");
  await say({ kind: "writing", tool: "sandbox.python", lines: 152, seq: 6 });
  expect(screen.getByTestId("conclave-stream-card").textContent).toContain("152 lines");
  await say({ kind: "thinking", delta: " so", seq: 7 });
  expect(screen.getByTestId("conclave-stream-card").textContent).toContain("Reasoning");
});

it("checks the connection when the tab is looked at again, and replaces a dead one", async () => {
  tasks = [];
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  const first = FakeSocket.last();
  const count = FakeSocket.all.length;
  vi.useFakeTimers();
  try {
    document.dispatchEvent(new Event("visibilitychange"));
    expect(first.sent).toContain('{"type":"ping"}');
    first.receive({ pong: true });
    vi.advanceTimersByTime(3000);
    expect(FakeSocket.all).toHaveLength(count);
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(3000);
    expect(FakeSocket.all).toHaveLength(count + 1);
  } finally {
    vi.useRealTimers();
  }
});

it("immediately shows sent messages optimistically in the chat and displays inline errors with retry on failure", async () => {
  tasks = [];
  let rejectSend!: () => void;
  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input, "http://x").pathname;
    const answer = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (path === "/api/spaces/s1")
      return answer({
        space_id: "s1",
        kind: "personal",
        name: "Deal",
        current_epoch: 1,
        member: true,
        members: ["ana"],
        people: [],
      });
    if (path === "/api/spaces/s1/tasks") return answer(tasks);
    if (path.endsWith("/messages") || path.endsWith("/messages/page"))
      return answer({ messages: [], older: null, newer: null, focus_id: null, thread_root_id: null });
    if (path === "/api/spaces/s1/send") {
      return await new Promise<Response>((resolve) => {
        rejectSend = () => resolve(answer({ detail: "Spend cap reached" }, 403));
      });
    }
    if (path === "/api/models" || path.startsWith("/api/runs/")) return answer({});
    return answer([]);
  });

  open();
  const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));

  fireEvent.change(box, { target: { value: "Check Q4 leverage headroom" } });
  fireEvent.keyDown(box, { key: "Enter" });

  await waitFor(() =>
    expect(screen.getByTestId("conclave-optimistic-message").textContent).toContain(
      "Check Q4 leverage headroom",
    ),
  );
  expect(box.value).toBe("");
  expect(screen.getByTestId("conclave-optimistic-message").getAttribute("data-send-status")).toBe("sending");

  act(() => rejectSend());
  await waitFor(() =>
    expect(screen.getByTestId("conclave-optimistic-message").getAttribute("data-send-status")).toBe("failed"),
  );
  expect(screen.getByRole("alert").textContent).toContain("Spend cap reached");
  expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Dismiss" })).toBeTruthy();
});

it("restores draft and raises an error toast if a send fails after leaving the room (H2)", async () => {
  tasks = [];
  let rejectSend!: () => void;
  const errSpy = vi.spyOn(toast, "error");
  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input, "http://x").pathname;
    const answer = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (path === "/api/spaces/s1")
      return answer({
        space_id: "s1",
        kind: "personal",
        name: "Deal",
        current_epoch: 1,
        member: true,
        members: ["ana"],
        people: [],
      });
    if (path === "/api/spaces/s1/tasks") return answer(tasks);
    if (path.endsWith("/messages") || path.endsWith("/messages/page"))
      return answer({ messages: [], older: null, newer: null, focus_id: null, thread_root_id: null });
    if (path === "/api/spaces/s1/send") {
      return await new Promise<Response>((resolve) => {
        rejectSend = () => resolve(answer({ detail: "Gateway timeout" }, 504));
      });
    }
    return answer([]);
  });

  const view = open();
  const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));

  fireEvent.change(box, { target: { value: "Do not lose this message" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(box.value).toBe(""));

  view.unmount();

  act(() => rejectSend());
  await waitFor(() => expect(errSpy).toHaveBeenCalled());
  expect(readDraft(roomDraftKey("ana", "s1")).text).toBe("Do not lose this message");
  errSpy.mockRestore();
});

it("preserves people audience when clicking Edit on a failed shared-room message (H3)", async () => {
  tasks = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input, "http://x").pathname;
    const answer = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (path === "/api/spaces/s1")
      return answer({
        space_id: "s1",
        kind: "private",
        name: "Deal Team",
        current_epoch: 1,
        member: true,
        members: ["ana", "ben"],
        people: [
          { principal_id: "ana", display_name: "Ana" },
          { principal_id: "ben", display_name: "Ben" },
        ],
      });
    if (path === "/api/spaces/s1/tasks") return answer(tasks);
    if (path.endsWith("/messages") || path.endsWith("/messages/page"))
      return answer({ messages: [], older: null, newer: null, focus_id: null, thread_root_id: null });
    if (path === "/api/spaces/s1/send") return answer({ detail: "Room temporarily locked" }, 503);
    return answer([]);
  });

  open();
  const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  const peopleRadio = screen.getByRole("radio", { name: /people/i });
  fireEvent.click(peopleRadio);
  expect(peopleRadio.getAttribute("aria-checked")).toBe("true");

  fireEvent.change(box, { target: { value: "Quick note for Ben" } });
  fireEvent.keyDown(box, { key: "Enter" });

  await waitFor(() => expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));

  await waitFor(() => expect(box.value).toBe("Quick note for Ben"));
  expect(screen.getByRole("radio", { name: /people/i }).getAttribute("aria-checked")).toBe("true");
});

it("serializes rapid questions and queues the second as a follow-up steer instead of starting two runs (M2)", async () => {
  tasks = [];
  let resolveFirst!: () => void;
  const sendCalls: string[] = [];
  const steerCalls: Array<{ path: string; body: string }> = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const path = new URL(input, "http://x").pathname;
    const answer = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (path === "/api/spaces/s1")
      return answer({
        space_id: "s1",
        kind: "personal",
        name: "Deal",
        current_epoch: 1,
        member: true,
        members: ["ana"],
        people: [],
      });
    if (path === "/api/spaces/s1/tasks") return answer(tasks);
    if (path.endsWith("/messages") || path.endsWith("/messages/page"))
      return answer({ messages: [], older: null, newer: null, focus_id: null, thread_root_id: null });
    if (path === "/api/spaces/s1/send") {
      sendCalls.push(String(init?.body ?? ""));
      return await new Promise<Response>((resolve) => {
        resolveFirst = () =>
          resolve(
            answer({
              to: "agent",
              role: "lead",
              mentions: [],
              run: { task_id: "t_first", workflow_id: "wf_1", epoch: 1 },
            }),
          );
      });
    }
    if (path === "/api/runs/t_first/steer") {
      steerCalls.push({ path, body: String(init?.body ?? "") });
      return answer({
        steer: { steerId: "st_1", author: "ana", text: "Second prompt", mode: "follow_up", applied: false },
      });
    }
    return answer([]);
  });

  open();
  const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));

  fireEvent.change(box, { target: { value: "First prompt" } });
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.change(box, { target: { value: "Second prompt" } });
  fireEvent.keyDown(box, { key: "Enter" });

  await waitFor(() => expect(sendCalls).toHaveLength(1));
  act(() => resolveFirst());
  await waitFor(() => expect(steerCalls).toHaveLength(1));
  expect(sendCalls).toHaveLength(1);
  expect(steerCalls[0]!.body).toContain("follow_up");
});

it("uploads a file attached to a /skill before the run, and keeps text and files when that fails", async () => {
  tasks = [];
  let failing = "b.pdf";
  const uploads: string[] = [];
  const runs: { artifact_ids?: string[] }[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const path = new URL(input, "http://x").pathname;
    const answer = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (path === "/api/spaces/s1")
      return answer({
        space_id: "s1",
        kind: "personal",
        name: "Deal",
        current_epoch: 1,
        member: true,
        members: ["ana"],
        people: [],
      });
    if (path === "/api/spaces/s1/tasks") return answer(tasks);
    if (path.endsWith("/messages") || path.endsWith("/messages/page"))
      return answer({ messages: [], older: null, newer: null, focus_id: null, thread_root_id: null });
    if (path === "/api/skills")
      return answer([{ skill_id: "k1", slug: "brief", name: "Brief", enabled: true, parameters: [] }]);
    if (path === "/api/spaces/s1/files") {
      const form = init!.body as FormData;
      const { name } = form.get("file") as File;
      expect(form.get("post_message")).toBe("false");
      uploads.push(name);
      return name === failing
        ? answer({ detail: "Upload refused" }, 503)
        : answer({ artifact_id: `id-${name}` });
    }
    if (path === "/api/skills/k1/run") {
      runs.push(JSON.parse(String(init!.body)));
      return answer({ task_id: "t9" });
    }
    if (path === "/api/models" || path.startsWith("/api/runs/")) return answer({});
    return answer([]);
  });

  const { container } = open();
  const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  await act(async () => {});
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: { files: [new File(["a"], "a.pdf"), new File(["b"], "b.pdf")] },
  });
  fireEvent.change(box, { target: { value: "/brief look at these" } });
  await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
  await waitFor(() => expect(uploads).toEqual(["a.pdf", "b.pdf"]));
  await waitFor(() => expect(box.value).toBe("/brief look at these"));
  expect(runs).toHaveLength(0);
  expect(screen.getByText("a.pdf")).toBeTruthy();
  expect(screen.getByText("b.pdf")).toBeTruthy();

  failing = "";
  await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
  await waitFor(() => expect(runs).toHaveLength(1));
  expect(uploads).toEqual(["a.pdf", "b.pdf", "b.pdf"]);
  expect(runs[0]!.artifact_ids).toEqual(["id-a.pdf", "id-b.pdf"]);
  await waitFor(() => expect(box.value).toBe(""));
  expect(screen.queryByText("a.pdf")).toBeNull();
});

it("keeps mobile hamburger and notification bell hidden on desktop via Tailwind utilities", async () => {
  tasks = [];
  render(
    <SpaceContext value={{ spaceId: "s1", me: "ana" }}>
      <SpaceView
        spaceId="s1"
        me="ana"
        allSpaces={[]}
        onSelectSpace={() => {}}
        onRefreshSpaces={() => {}}
        onOpenTask={() => {}}
        onLeftSpace={() => {}}
        onAuthExpired={() => {}}
        onOpenMobileNav={() => {}}
        onOpenNotifications={() => {}}
        hasUnreadOtherRooms
        notificationCount={3}
      />
    </SpaceContext>,
  );
  const menuBtn = await screen.findByRole("button", { name: /Open navigation/i });
  const bellBtn = screen.getByRole("button", { name: /Open notifications/i });
  for (const btn of [menuBtn, bellBtn]) {
    const classes = btn.className.split(/\s+/);
    expect(classes).toContain("hidden");
    expect(classes).toContain("max-[960px]:inline-flex");
    expect(classes).not.toContain("inline-flex");
  }
});

const frames = (...events: Partial<StreamEvent>[]): StreamDraft =>
  events.reduce<Record<string, StreamDraft>>(
    (all, ev) =>
      reduceStreamEvent(all, { type: "stream", task_id: "root", space_id: "s1", ...ev } as StreamEvent),
    {},
  ).root!;
const childStep = (task: string, step_id: string, over: Partial<StreamEvent> = {}): Partial<StreamEvent> => ({
  kind: "activity",
  step_id,
  tool: "docs.read",
  label: step_id,
  role: "researcher",
  status: "running",
  agent_task_id: task,
  parent_task_id: "root",
  ...over,
});

it("lets a subagent add its steps without touching what the lead is at", () => {
  const lead: Partial<StreamEvent>[] = [
    { kind: "token", role: "lead", delta: "So far", seq: 1 },
    {
      kind: "activity",
      step_id: "d1",
      tool: "delegate.researcher",
      role: "lead",
      status: "running",
      agent_task_id: "root",
      child_task_id: "one",
      args_preview: "Find it",
    },
    { kind: "writing", role: "lead", tool: "sandbox.python", lines: 12, seq: 2 },
  ];
  const before = frames(...lead);
  const after = frames(
    ...lead,
    childStep("one", "s"),
    childStep("two", "s"),
    childStep("one", "s", { status: "done" }),
  );
  for (const key of ["role", "phase", "writing", "text", "thinking", "seq"] as const)
    expect(after[key], key).toEqual(before[key]);
  expect(after.phase).toBe("writing");
  expect(
    after.activities.slice(1).map((a) => [a.agent_task_id, a.parent_task_id, a.step_id, a.status]),
  ).toEqual([
    ["one", "root", "s", "done"],
    ["two", "root", "s", "running"],
  ]);
  expect(after.activities[0]!.child_task_id).toBe("one");
  expect(after.subagents).toMatchObject([
    { task_id: "one", role: "researcher", brief: "Find it", step_count: 1, status: "running" },
    { task_id: "two", role: "researcher", step_count: 1, status: "running" },
  ]);
  expect(frames(...lead, childStep("one", "s", { parent_task_id: undefined })).phase).toBe("writing");
  expect(frames(childStep("one", "s"))).toMatchObject({ role: "lead", activities: [{ role: "researcher" }] });
});

it("keeps each agent's own latest steps", () => {
  const many = Array.from({ length: 60 }, (_, i) => childStep("busy", `b${i}`));
  const got = frames(
    { kind: "activity", step_id: "r1", tool: "docs.read", role: "lead" },
    childStep("quiet", "q1"),
    ...many,
  );
  const ids = (task?: string) => got.activities.filter((a) => a.agent_task_id === task).map((a) => a.step_id);
  expect([ids(undefined), ids("quiet")]).toEqual([["r1"], ["q1"]]);
  expect(ids("busy")).toEqual(Array.from({ length: 40 }, (_, i) => `b${i + 20}`));
  expect(got.subagents?.find((s) => s.task_id === "busy")?.step_count).toBe(60);
});

it("keeps 200 steps in all, and drops the oldest of the agent with the most", () => {
  const of = (task: string, n: number) => Array.from({ length: n }, (_, i) => childStep(task, `${task}${i}`));
  const got = frames(...of("a", 39), ...["b", "c", "d", "e"].flatMap((t) => of(t, 40)), ...of("f", 3));
  const ids = (task: string) => got.activities.filter((a) => a.agent_task_id === task).map((a) => a.step_id);
  expect(got.activities).toHaveLength(200);
  expect(["a", "b", "c", "d", "e", "f"].map((t) => ids(t).length)).toEqual([39, 39, 39, 40, 40, 3]);
  expect([ids("b")[0], ids("c")[0], ids("d")[0]]).toEqual(["b1", "c1", "d0"]);
  expect(got.subagents?.find((s) => s.task_id === "b")?.step_count).toBe(40);
});

it("counts a step once, also when it changes after it has left the list", () => {
  const count = (d: StreamDraft) => d.subagents!.find((s) => s.task_id === "busy")!.step_count;
  const many = Array.from({ length: 50 }, (_, i) => childStep("busy", `b${i}`));
  const evicted = childStep("busy", "b0", { status: "done" });
  const got = frames(...many, evicted, childStep("busy", "b1", { status: "done" }), evicted);
  expect(got.activities).toHaveLength(40);
  expect(count(got)).toBe(50);
  expect(count(frames(...many, evicted, childStep("busy", "b50")))).toBe(51);

  const listed = many.slice(10).map(({ kind: _, ...a }) => a) as StreamDraft["activities"];
  const sub = { task_id: "busy", role: "researcher", status: "running", step_count: 50 };
  const snapshot: Partial<StreamEvent> = {
    kind: "snapshot",
    role: "lead",
    activities: listed,
    steers: [],
    subagents: [sub],
  };
  expect(count(frames(snapshot, { ...evicted, step_count: 50 }))).toBe(50);
  expect(count(frames(snapshot, childStep("busy", "b49", { status: "done" })))).toBe(50);
  expect(count(frames(snapshot, childStep("busy", "b50", { step_count: 51 })))).toBe(51);
});

it("keeps what a step was asked, and whom it was handed to, when an update leaves that out", () => {
  const start: Partial<StreamEvent> = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.researcher",
    role: "lead",
    status: "running",
    agent_task_id: "root",
    child_task_id: "one",
    args_preview: "Find it",
    detail: "Under way",
  };
  const update: Partial<StreamEvent> = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.researcher",
    role: "lead",
    status: "waiting",
    agent_task_id: "root",
  };
  const got = frames(start, update);
  expect(got.activities).toHaveLength(1);
  expect(got.activities[0]).toMatchObject({
    status: "waiting",
    args_preview: "Find it",
    child_task_id: "one",
  });
  expect(got.activities[0]!.detail, "how it stood before says nothing now").toBeUndefined();
  expect(got.subagents).toMatchObject([{ task_id: "one", brief: "Find it", status: "waiting" }]);
});

it("hears that a subagent ended, and takes a snapshot's word for how each one stands", () => {
  const sub = { task_id: "one", role: "researcher", status: "running", step_count: 3 };
  const snapshot: Partial<StreamEvent> = {
    kind: "snapshot",
    role: "lead",
    text: "Hi",
    activities: [],
    steers: [],
    subagents: [sub],
    phase: "token",
    seq: 4,
  };
  expect(frames(snapshot).subagents).toEqual([sub]);
  const ended: Partial<StreamEvent> = { kind: "subagent", child_task_id: "one", status: "failed" };
  expect(frames(snapshot, ended)).toMatchObject({
    role: "lead",
    text: "Hi",
    phase: "token",
    seq: 4,
    subagents: [{ status: "failed", step_count: 3 }],
  });
  const late = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.researcher",
    role: "lead",
    status: "running",
    child_task_id: "one",
  } as const;
  expect(frames(snapshot, ended, late).subagents![0]!.status).toBe("failed");
  expect(frames(snapshot, ended, { ...ended, status: "running" }).subagents![0]!.status).toBe("failed");
  expect(frames(snapshot, ended, { ...ended, status: "done" }).subagents![0]!.status).toBe("failed");
  expect(frames(ended), "it starts no live answer").toBeUndefined();
});

it("keeps a subagent's title, times and place in the run, whatever a later frame leaves out", () => {
  const [T0, T1, T2, T3, T4] = [0, 1, 2, 3, 4].map((s) => `2026-12-26T10:00:0${s}.000Z`);
  const title = "Build Q4 Credit Deck";
  const lead: Partial<StreamEvent> = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.subagent",
    label: title,
    role: "lead",
    agent_task_id: "root",
  };
  const began: Partial<StreamEvent>[] = [
    { kind: "snapshot", role: "lead", started_at: T0, activities: [], subagents: [] },
    { ...lead, status: "queued", title, queued_at: T1 },
    { ...lead, status: "running", title, started_at: T2, child_task_id: "one" },
    childStep("one", "s1", { role: "subagent", started_at: T3 }),
    childStep("one", "s1", { role: "subagent", status: "done", ended_at: T4 }),
    childStep("one", "s2", { role: "subagent" }),
  ];
  const sub = {
    task_id: "one",
    role: "subagent",
    title,
    spawned_from_step_id: "d1",
    queued_at: T1,
    started_at: T2,
    first_step_id: "s1",
    last_step_id: "s2",
    step_count: 2,
  };
  const live = frames(...began, { ...lead, status: "waiting" });
  expect(live.started_at, "a step's start isn't the run's").toBe(T0);
  expect(live.subagents).toMatchObject([{ ...sub, status: "waiting" }]);
  expect(live.subagents![0]!.ended_at).toBeUndefined();
  expect(live.activities).toMatchObject([
    { step_id: "d1", title, queued_at: T1, started_at: T2 },
    { step_id: "s1", started_at: T3, ended_at: T4 },
    { step_id: "s2" },
  ]);

  const done = { ...sub, status: "done", ended_at: T4 };
  expect(frames(...began, { ...lead, status: "done", ended_at: T4 }).subagents).toMatchObject([done]);
  const ended = [
    ...began,
    { kind: "subagent", child_task_id: "one", status: "done", ended_at: T4 },
  ] as Partial<StreamEvent>[];
  expect(frames(...ended).subagents).toMatchObject([done]);
  expect(frames(...ended, { ...lead, status: "done" }).subagents).toMatchObject([done]);

  const more = {
    ...lead,
    step_id: "d2",
    subagent: { ...sub, spawned_from_step_id: "d2", status: "running" },
  } as Partial<StreamEvent>;
  expect(frames(...ended, more).subagents).toMatchObject([
    { task_id: "one", status: "running", spawned_from_step_id: "d2" },
  ]);
  expect(frames(...ended, more).subagents![0]!.ended_at).toBeUndefined();
  expect(
    frames(...ended, {
      ...more,
      step_id: "d1",
      subagent: { ...sub, status: "running" },
    } as Partial<StreamEvent>).subagents,
  ).toMatchObject([done]);

  const full: Partial<StreamEvent> = {
    kind: "snapshot",
    role: "lead",
    started_at: T0,
    activities: live.activities,
    subagents: live.subagents,
  };
  expect(frames(full)).toMatchObject({
    started_at: T0,
    activities: live.activities,
    subagents: live.subagents,
  });
  const bare: Partial<StreamEvent> = {
    kind: "snapshot",
    role: "lead",
    activities: live.activities.map(({ title: _t, queued_at: _q, started_at: _s, ...a }) => a),
    subagents: [{ task_id: "one", role: "subagent", status: "running", step_count: 2 }],
  };
  const { last_step_id: _, ...kept } = sub;
  expect(frames(...began, bare)).toMatchObject({
    started_at: T0,
    activities: [{ title, started_at: T2 }, {}, {}],
    subagents: [kept],
  });
});

const { frames: sent, snapshots } = recorded as unknown as {
  frames: StreamEvent[];
  snapshots: StreamEvent[];
};

it("knows as much from the frames alone as from a snapshot, after every one of them", () => {
  expect(sent.map((f) => f.kind)).toEqual(["token", ...Array(5).fill("activity"), "subagent", "activity"]);
  const shown = ({ updatedAt: _u, subagentStepIds: _s, serverClockOffsetMs: _c, ...draft }: StreamDraft) => ({
    ...draft,
    subagents: draft.subagents ?? [],
  });
  sent.forEach((_, i) => {
    const live = frames(...sent.slice(0, i + 1));
    expect(shown(live), `after frame ${i}`).toEqual(shown(frames(snapshots[i]!)));
    expect(live.started_at).toBe(snapshots[i]!.started_at);
    expect(live.subagents ?? []).toEqual(snapshots[i]!.subagents);
  });
  const [sub] = frames(...sent).subagents!;
  expect(sub).toMatchObject({
    queued_at: sub!.started_at,
    ended_at: "2026-12-26T10:01:00+00:00",
    status: "done",
  });
});

it("takes core's word for a subagent, except that one that ended stays that way", () => {
  const [, start, , , waits, , ended, last] = sent;
  const late = frames(...sent, waits!).subagents![0]!;
  expect(late).toEqual(last!.subagent);
  const other = {
    ...last!,
    subagent: { ...last!.subagent!, status: "failed", ended_at: "2026-12-26T11:00:00+00:00" },
  };
  expect(frames(...sent, other).subagents![0]).toMatchObject({
    status: "done",
    ended_at: last!.subagent!.ended_at,
  });
  expect(frames(sent[0]!, ended!).subagents).toEqual([ended!.subagent]);
  expect(frames(ended!)).toBeUndefined();
  for (const f of [sent[0]!, start!]) expect(frames(f).started_at).toBe("2026-12-26T10:00:00+00:00");
  const steer: Partial<StreamEvent> = { kind: "steer", steer_id: "s", text: "Hm" };
  expect(frames(steer).started_at).toBeUndefined();
  expect(frames(steer, sent[0]!, { ...start!, run_started_at: "2026-12-26T12:00:00+00:00" }).started_at).toBe(
    sent[0]!.run_started_at,
  );
});

it("calls a step and its subagent what they were called first", () => {
  const line: Partial<StreamEvent> = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.subagent",
    role: "lead",
    agent_task_id: "root",
    child_task_id: "one",
  };
  const got = frames(
    line,
    { ...line, title: "First" },
    { ...line, title: "Second" },
    childStep("one", "s1", { title: "Third" }),
  );
  expect(got.activities.map((a) => a.title)).toEqual(["First", "Third"]);
  expect(got.subagents).toMatchObject([{ title: "First" }]);
  expect(
    frames(childStep("one", "s1", { title: "Third" }), { ...line, title: "First" }).subagents,
  ).toMatchObject([{ title: "Third" }]);
});

it("shows parallel subagents as cards in the live answer, while the lead goes on", async () => {
  tasks = [];
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  const say = (stream: object) =>
    act(async () =>
      FakeSocket.last().receive({ stream: { type: "stream", task_id: "t1", space_id: "s1", ...stream } }),
    );
  const start = (step_id: string, child: string) => ({
    kind: "activity",
    step_id,
    tool: "delegate.researcher",
    label: "Delegate to researcher",
    role: "lead",
    status: "running",
    agent_task_id: "t1",
    child_task_id: child,
    args_preview: `Task of ${child}`,
  });
  const work = (task: string, step_id: string) => ({ ...childStep(task, step_id), parent_task_id: "t1" });
  for (const ev of [
    start("d1", "one"),
    start("d2", "two"),
    work("one", "a1"),
    work("two", "b1"),
    work("one", "a2"),
  ])
    await say(ev);
  const heads = () =>
    screen.getAllByTestId("conclave-subagent").map((c) => c.querySelector("button")!.textContent);
  expect(heads()).toEqual(["ResearchTask of oneRunning· 2 steps", "ResearchTask of twoRunning· 1 step"]);
  await say({ kind: "token", delta: "The answer", seq: 9, role: "lead" });
  await say(work("two", "b2"));
  await say({ kind: "subagent", child_task_id: "one", status: "done" });
  expect(heads()).toEqual(["ResearchTask of oneDone· 2 steps", "ResearchTask of twoRunning· 2 steps"]);
  expect(screen.getByTestId("conclave-stream-card").textContent).toContain("The answer");
});

it("refreshes the session header and sidebar immediately when a renamed space_event arrives", async () => {
  tasks = [];
  let currentName = "New session";
  const onRefreshSpaces = vi.fn();
  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input, "http://x").pathname;
    const answer = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
    if (path === "/api/spaces/s1")
      return answer({
        space_id: "s1",
        kind: "personal",
        name: currentName,
        current_epoch: 1,
        member: true,
        members: ["ana"],
        people: [],
      });
    if (path === "/api/spaces/s1/tasks") return answer(tasks);
    if (path.endsWith("/messages") || path.endsWith("/messages/page"))
      return answer({ messages: [], older: null, newer: null, focus_id: null, thread_root_id: null });
    if (path === "/api/models" || path.startsWith("/api/runs/")) return answer({});
    return answer([]);
  });

  render(
    <SpaceContext value={{ spaceId: "s1", me: "ana" }}>
      <SpaceView
        spaceId="s1"
        me="ana"
        allSpaces={[]}
        onSelectSpace={() => {}}
        onRefreshSpaces={onRefreshSpaces}
        onOpenTask={() => {}}
        onLeftSpace={() => {}}
        onAuthExpired={() => {}}
      />
    </SpaceContext>,
  );

  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("New session"));
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));

  currentName = "Northwind Q4 Covenant Review";
  await act(async () => FakeSocket.last().receive({ space_event: { kind: "renamed", epoch: 1 } }));

  await waitFor(() =>
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Northwind Q4 Covenant Review"),
  );
  expect(onRefreshSpaces).toHaveBeenCalled();
});

it("ignores stale out-of-order renamed fetches so the latest session title always wins", async () => {
  tasks = [];
  let spaceCall = 0;
  let resolveStale!: (res: Response) => void;
  let resolveLatest!: (res: Response) => void;
  const answer = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });

  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input, "http://x").pathname;
    if (path === "/api/spaces/s1") {
      spaceCall += 1;
      if (spaceCall === 1) {
        return answer({
          space_id: "s1",
          kind: "personal",
          name: "New session",
          current_epoch: 1,
          member: true,
          members: ["ana"],
          people: [],
        });
      }
      if (spaceCall === 2) {
        return new Promise<Response>((r) => {
          resolveStale = r;
        });
      }
      return new Promise<Response>((r) => {
        resolveLatest = r;
      });
    }
    if (path === "/api/spaces/s1/tasks") return answer(tasks);
    if (path.endsWith("/messages") || path.endsWith("/messages/page"))
      return answer({ messages: [], older: null, newer: null, focus_id: null, thread_root_id: null });
    if (path === "/api/models" || path.startsWith("/api/runs/")) return answer({});
    return answer([]);
  });

  open();
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("New session"));
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));

  await act(async () => FakeSocket.last().receive({ space_event: { kind: "renamed", epoch: 1 } }));
  await act(async () => FakeSocket.last().receive({ space_event: { kind: "renamed", epoch: 1 } }));
  await waitFor(() => expect(spaceCall).toBe(3));

  await act(async () => {
    resolveLatest(
      answer({
        space_id: "s1",
        kind: "personal",
        name: "LLM Final Title",
        current_epoch: 1,
        member: true,
        members: ["ana"],
        people: [],
      }),
    );
  });
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("LLM Final Title"));

  await act(async () => {
    resolveStale(
      answer({
        space_id: "s1",
        kind: "personal",
        name: "Truncated Fallback...",
        current_epoch: 1,
        member: true,
        members: ["ana"],
        people: [],
      }),
    );
  });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("LLM Final Title");
});

const timeline = () => screen.queryByTestId("conclave-swimlane-trigger");

it("has the room's run behind a button in its header, and leaves a thread's to its thread", async () => {
  tasks = [];
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  const say = (stream: object) =>
    act(async () =>
      FakeSocket.last().receive({
        stream: { type: "stream", space_id: "s1", kind: "thinking", delta: "Hm", ...stream },
      }),
    );
  await say({ task_id: "t_thread", thread_root_id: "m1" });
  expect(timeline()).toBeNull();
  await say({ task_id: "t_room" });
  expect(timeline()!.parentElement!.className).toBe("space-head-acts");
  const next = timeline()!.nextElementSibling!;
  expect(
    next.matches('[aria-label="Room options"]') || Boolean(next.querySelector('[aria-label="Room options"]')),
  ).toBe(true);
  expect(timeline()!.getAttribute("data-run-state")).toBe("running");
  expect(screen.queryByTestId("agent-swimlane-card"), "not until it is asked for").toBeNull();
  expect(document.querySelector(".swimlane-dock, .thread-swimlane-dock")).toBeNull();

  fireEvent.click(timeline()!);
  await act(async () => {});
  expect(screen.getByLabelText("Run activity").contains(screen.getByTestId("agent-swimlane-card"))).toBe(
    true,
  );
  expect(screen.queryByRole("group", { name: "Active runs" }), "only the one").toBeNull();
  expect(screen.getByTestId("agent-swimlane-card").getAttribute("data-status")).toBe("running");
});

it("doesn't say a run from the last visit goes on before the room says that it does", async () => {
  const task = {
    task_id: "t_old",
    status: "running",
    requested_by: "ana",
    thread_root_id: null,
    prompt: "Old",
  } as SpaceTaskSummary;
  tasks = [{ ...task }];
  setCachedSpace("s1", {
    space: {
      space_id: "s1",
      kind: "personal",
      name: "Deal",
      current_epoch: 1,
      member: true,
      members: ["ana"],
      people: [],
    } as SpaceDetail,
    messages: [],
    tasks: [task],
  });
  const real = fetch;
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  vi.stubGlobal("fetch", async (input: string) => {
    if (new URL(input, "http://x").pathname === "/api/spaces/s1/tasks") await held;
    return real(input);
  });
  open();
  await act(async () => {});
  const says = () => timeline()!.getAttribute("data-run-state");
  expect(says()).toBe("idle");
  await act(async () => release());
  await waitFor(() => expect(says()).toBe("running"));
});

it("learns from the frames how far this computer's clock is off", () => {
  const now = Date.parse("2026-12-26T10:05:00Z");
  vi.useFakeTimers({ now });
  try {
    const step = (over: Partial<StreamEvent>): Partial<StreamEvent> => ({
      kind: "activity",
      step_id: "s1",
      tool: "docs.read",
      role: "lead",
      ...over,
    });
    const ended = step({
      status: "done",
      started_at: "2026-12-26T09:50:00Z",
      ended_at: "2026-12-26T10:00:00Z",
    });
    expect(
      frames(ended, step({ step_id: "s2", started_at: "2026-12-26T09:00:00Z" })).serverClockOffsetMs,
    ).toBe(-300_000);
    expect(
      frames(step({ started_at: "2026-12-26T10:04:58Z" })).serverClockOffsetMs,
      "only the way it took",
    ).toBeUndefined();
    expect(frames({ kind: "token", delta: "Hi", seq: 1 }).serverClockOffsetMs).toBeUndefined();
    expect(getServerClockOffsetMs()).toBeUndefined();

    const said = "2026-12-26T10:07:00Z";
    expect(frames(ended, step({ status: "running", server_time: said })).serverClockOffsetMs).toBe(120_000);
    expect(frames({ kind: "snapshot", role: "lead", server_time: said }).serverClockOffsetMs).toBe(120_000);
    expect(getServerClockOffsetMs()).toBe(120_000);
  } finally {
    vi.useRealTimers();
  }
});

it("sends no OpenRouter model once an admin moved to Bedrock, whether it was picked here or saved as the default", async () => {
  const catalog = (provider: "openrouter" | "bedrock", id: string, name: string): ModelsCatalog => ({
    provider,
    default_model: id,
    specialist_model: id,
    models: [id, `${id}-two`].map((m, i) => ({
      id: m,
      name: i ? `${name} Two` : name,
      group: "Lab",
      note: "",
      reasoning: false,
      thinking_levels: ["off"],
    })),
  });
  const openrouter = catalog("openrouter", "lab/one", "Router One");
  const arn = "arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/a1b2c3d4e5f6";
  const bedrock = catalog("bedrock", arn, "Team Sonnet");
  const sent: Record<string, unknown>[] = [];
  const before = globalThis.fetch as unknown as (input: string, init?: RequestInit) => Promise<Response>;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (new URL(input, "http://x").pathname === "/api/spaces/s1/send")
      sent.push(JSON.parse(String(init?.body)));
    return before(input, init);
  });
  const say = async (text: string) => {
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: text } });
    await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
  };
  tasks = [];
  for (const picked of [true, false]) {
    localStorage.clear();
    sent.length = 0;
    if (picked)
      localStorage.setItem(
        "conclave.threadModel.ana.s1",
        JSON.stringify({ provider: "openrouter", modelId: "lab/one-two", thinkingLevel: null }),
      );
    const preferences = {
      ...DEFAULT_USER_PREFERENCES,
      ...(picked ? {} : { default_model: "lab/one-two", extras: { default_model_provider: "openrouter" } }),
    };
    const page = (models: ModelsCatalog) => (
      <UserPreferencesContext
        value={{ preferences, loaded: true, updatePreferences: async () => preferences } as never}
      >
        {room("s1", models)}
      </UserPreferencesContext>
    );
    const view = render(page(openrouter));
    const model = () => screen.getByRole("button", { name: "Choose model for this thread" }).textContent;
    await waitFor(() => expect(model()).toBe("Router One Two"));
    view.rerender(page(bedrock));
    await waitFor(() => expect(model()).toBe("Team Sonnet"));
    await say("Hello");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.model_id ?? null).toBeNull();
    view.unmount();
    clearPendingSends();
  }
});

it("closes a question for everybody as soon as one person has answered it", async () => {
  tasks = [];
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  const ask = (more: object = {}) => ({
    messages: [
      {
        message_id: "m_q",
        epoch: 1,
        author: "agent:lead",
        kind: "question",
        task_id: "t1",
        created_at: "2026-12-27T10:00:00Z",
        body: {
          question_id: "q1",
          status: "pending",
          spec: { kind: "yes_no", question: "Send it?", why: "W", yes_label: "Send", no_label: "Wait" },
          ...more,
        },
      },
    ],
  });
  await act(async () => FakeSocket.last().receive(ask()));
  expect(await screen.findByRole("button", { name: "Send" })).toBeTruthy();
  await act(async () =>
    FakeSocket.last().receive(
      ask({ status: "answered", answer_text: "Wait", answered_by_name: "Ben Okafor", via: "card" }),
    ),
  );
  expect(await screen.findByText(/Ben Okafor answered/, { selector: "p" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
});

it("ignores unchanged WS approvals/files snapshots and refreshes spaces only on actual approval changes", async () => {
  tasks = [];
  const onRefreshSpaces = vi.fn();
  render(
    <SpaceContext value={{ spaceId: "s1", me: "ana" }}>
      <SpaceView
        spaceId="s1"
        me="ana"
        allSpaces={[]}
        onSelectSpace={() => {}}
        onRefreshSpaces={onRefreshSpaces}
        onOpenTask={() => {}}
        onLeftSpace={() => {}}
        onAuthExpired={() => {}}
      />
    </SpaceContext>,
  );
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));

  await act(async () => FakeSocket.last().receive({ approvals: [], files: [], memories: [] }));
  expect(onRefreshSpaces).not.toHaveBeenCalled();

  const apr = {
    approval_id: "apr_1",
    task_id: "t1",
    space_id: "s1",
    approver: "ana",
    tool: "actions.email_send",
    status: "pending",
    summary: {},
  };
  await act(async () => FakeSocket.last().receive({ approvals: [apr] }));
  expect(onRefreshSpaces).toHaveBeenCalledTimes(1);
  await act(async () => FakeSocket.last().receive({ approvals: [apr] }));
  expect(onRefreshSpaces).toHaveBeenCalledTimes(1);

  await act(async () => FakeSocket.last().receive({ approvals: [{ ...apr, status: "approved" }] }));
  expect(onRefreshSpaces).toHaveBeenCalledTimes(2);
});
