import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { clearClientCaches } from "@/lib/api";
import { clearDrafts, readDraft, roomDraftKey } from "@/lib/drafts";
import { clearPendingSends } from "@/lib/pending-sends";
import { SpaceContext } from "@/lib/space-context";
import { FakeSocket } from "@/test/fake-socket";
import { SpaceView } from "./SpaceView";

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

function open(spaceId = "s1") {
  return render(
    <SpaceContext value={{ spaceId, me: "ana" }}>
      <SpaceView
        spaceId={spaceId}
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

it("shows a run where it is when the page is opened again: its true time, and what it is writing", async () => {
  tasks = [{ ...running, created_at: new Date(Date.now() - 125_000).toISOString() }];
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  const step = { step_id: "s", tool: "sandbox.load_data", label: "Load data", role: "lead", status: "done" };
  const say = (stream: object) =>
    act(async () => FakeSocket.last().receive({ stream: { type: "stream", task_id: "t1", space_id: "s1", ...stream } }));
  await say({ kind: "snapshot", text: "", thinking: "Hm", activities: [step], steers: [], seq: 5, phase: "writing", writing: { tool: "sandbox.python", lines: 140 } });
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
      return answer({ space_id: "s1", kind: "personal", name: "Deal", current_epoch: 1, member: true, members: ["ana"], people: [] });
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

  // Message appears immediately in chat and input clears BEFORE /send responds
  await waitFor(() => expect(screen.getByTestId("conclave-optimistic-message").textContent).toContain("Check Q4 leverage headroom"));
  expect(box.value).toBe("");
  expect(screen.getByTestId("conclave-optimistic-message").getAttribute("data-send-status")).toBe("sending");

  // When /send fails, error + Retry/Edit/Dismiss appear inline on the chat message
  act(() => rejectSend());
  await waitFor(() => expect(screen.getByTestId("conclave-optimistic-message").getAttribute("data-send-status")).toBe("failed"));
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
      return answer({ space_id: "s1", kind: "personal", name: "Deal", current_epoch: 1, member: true, members: ["ana"], people: [] });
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

  // User navigates away before /send fails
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
      return answer({ space_id: "s1", kind: "personal", name: "Deal", current_epoch: 1, member: true, members: ["ana"], people: [] });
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

  // Only the first prompt hits /send while the second waits in the room queue
  await waitFor(() => expect(sendCalls).toHaveLength(1));
  act(() => resolveFirst());
  await waitFor(() => expect(steerCalls).toHaveLength(1));
  expect(sendCalls).toHaveLength(1);
  expect(steerCalls[0]!.body).toContain("follow_up");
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
