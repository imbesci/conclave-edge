import { act, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { FakeSocket } from "@/test/fake-socket";
import { open, setTasks } from "./setup";

const running = { task_id: "t1", status: "running", requested_by: "ana", thread_root_id: null };

const steering = () => screen.queryByPlaceholderText(/Steer the live agent/);

it("stops steering a run that was stopped somewhere else", async () => {
  setTasks([running]);
  open();
  await waitFor(() => expect(steering()).toBeTruthy());
  setTasks([{ ...running, status: "cancelled" }]);
  await act(async () =>
    FakeSocket.last().receive({ stream: { type: "stream", kind: "clear", task_id: "t1", space_id: "s1" } }),
  );
  await waitFor(() => expect(steering()).toBeNull());
});

it("drops a live answer that ended while the connection was down", async () => {
  setTasks([]);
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
  setTasks([{ ...running, created_at: new Date(Date.now() - 125_000).toISOString() }]);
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
  setTasks([]);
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
