import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { clearClientCaches } from "@/lib/api";
import { SpaceContext } from "@/lib/space-context";
import { FakeSocket } from "@/test/fake-socket";
import { SpaceView } from "./SpaceView";

let tasks: unknown[] = [];

beforeEach(() => {
  clearClientCaches();
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("fetch", async (input: string) => {
    const path = new URL(input, "http://x").pathname;
    const answer = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
    if (path === "/api/spaces/s1")
      return answer({ space_id: "s1", kind: "personal", name: "Deal", current_epoch: 1, member: true, members: ["ana"], people: [] });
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

function open() {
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
      />
    </SpaceContext>,
  );
}

it("stops steering a run that was stopped somewhere else", async () => {
  tasks = [running];
  open();
  await waitFor(() => expect(steering()).toBeTruthy());
  tasks = [{ ...running, status: "cancelled" }];
  await act(async () => FakeSocket.last().receive({ stream: { type: "stream", kind: "clear", task_id: "t1", space_id: "s1" } }));
  await waitFor(() => expect(steering()).toBeNull());
});

it("drops a live answer that ended while the connection was down", async () => {
  tasks = [];
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  await act(async () => {
    FakeSocket.last().onopen?.();
    FakeSocket.last().receive({ stream: { type: "stream", kind: "token", task_id: "t1", space_id: "s1", delta: "Half an ans", seq: 1 } });
  });
  expect(screen.getByTestId("conclave-stream-card")).toBeTruthy();
  await act(async () => FakeSocket.last().onopen?.()); // connected again
  await waitFor(() => expect(screen.queryByTestId("conclave-stream-card")).toBeNull());
  expect(steering()).toBeNull();
});
