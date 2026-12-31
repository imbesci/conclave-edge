import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SpaceContext } from "@/lib/rooms/space-context";
import { FakeSocket } from "@/test/fake-socket";
import { SpaceView } from "../SpaceView";
import { tasks, open, setTasks } from "./setup";

it("refreshes the session header and sidebar immediately when a renamed space_event arrives", async () => {
  setTasks([]);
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
  setTasks([]);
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
