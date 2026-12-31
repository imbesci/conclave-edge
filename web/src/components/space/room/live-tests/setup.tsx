import { render } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { clearClientCaches, type ModelsCatalog, type StreamDraft, type StreamEvent } from "@/lib/api";
import { clearDrafts } from "@/lib/rooms/drafts";
import { clearPendingSends } from "@/lib/rooms/pending-sends/clear-pending-sends";
import { SpaceContext } from "@/lib/rooms/space-context";
import { FakeSocket } from "@/test/fake-socket";
import recorded from "@/test/subagent-frames.json";
import { SpaceView } from "../SpaceView";
import { reduceStreamEvent } from "../logic/reduce-stream-event";

export let tasks: unknown[] = [];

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

export function open(spaceId = "s1") {
  return render(room(spaceId));
}

export function room(spaceId: string, modelsCatalog?: ModelsCatalog) {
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

export const frames = (...events: Partial<StreamEvent>[]): StreamDraft =>
  events.reduce<Record<string, StreamDraft>>(
    (all, ev) =>
      reduceStreamEvent(all, { type: "stream", task_id: "root", space_id: "s1", ...ev } as StreamEvent),
    {},
  ).root!;

export const { frames: sent, snapshots } = recorded as unknown as {
  frames: StreamEvent[];
  snapshots: StreamEvent[];
};

export function setTasks(value: unknown[]) {
  tasks = value;
}
