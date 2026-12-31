import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { toast } from "sonner";
import { readDraft, roomDraftKey } from "@/lib/rooms/drafts";
import { SpaceContext } from "@/lib/rooms/space-context";
import { FakeSocket } from "@/test/fake-socket";
import { SpaceView } from "../SpaceView";
import { tasks, open, setTasks } from "./setup";

it("immediately shows sent messages optimistically in the chat and displays inline errors with retry on failure", async () => {
  setTasks([]);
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
  setTasks([]);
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
  setTasks([]);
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
  setTasks([]);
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
  setTasks([]);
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
  setTasks([]);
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
