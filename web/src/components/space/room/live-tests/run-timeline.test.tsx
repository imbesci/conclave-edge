import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  getServerClockOffsetMs,
  setCachedSpace,
  type SpaceDetail,
  type SpaceTaskSummary,
  type StreamEvent,
} from "@/lib/api";
import { FakeSocket } from "@/test/fake-socket";
import { tasks, open, frames, setTasks } from "./setup";

const timeline = () => screen.queryByTestId("conclave-swimlane-trigger");

it("has the room's run behind a button in its header, and leaves a thread's to its thread", async () => {
  setTasks([]);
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
  setTasks([{ ...task }]);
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
