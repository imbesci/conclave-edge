import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SpaceDetail, SpaceTaskSummary } from "@/lib/api";
import { clearDrafts } from "@/lib/drafts";
import { SpaceComposer } from "./SpaceComposer";
import { activeRoomRun } from "./SpaceView";

const room = (id: string) =>
  ({ space_id: id, kind: "personal", name: id, current_epoch: 1, member: true, members: ["ana"], people: [] }) as unknown as SpaceDetail;

const props = {
  me: "ana",
  skills: [],
  files: [],
  sending: false,
  uploading: false,
  modelPref: { provider: "scripted" as const, modelId: null, thinkingLevel: null },
  onModelPrefChange: () => {},
  onSend: async () => true,
  onSteer: async () => true,
  onRunSkill: async () => true,
};
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const enter = () => fireEvent.keyDown(box(), { key: "Enter" });

beforeEach(clearDrafts);

describe("what is typed in the message box", () => {
  it("stays when the room finishes loading, and is not sent before that", async () => {
    const onSend = vi.fn(async () => true);
    const { rerender } = render(<SpaceComposer {...props} onSend={onSend} roomId="a" space={undefined} />);
    type("Check clause 14");
    enter();
    expect(onSend).not.toHaveBeenCalled();
    rerender(<SpaceComposer {...props} onSend={onSend} roomId="a" space={room("a")} />);
    expect(box().value).toBe("Check clause 14");
  });

  it("is kept per room, also when the page is left", () => {
    const { rerender, unmount } = render(<SpaceComposer {...props} roomId="a" space={room("a")} />);
    type("for a");
    rerender(<SpaceComposer {...props} roomId="b" space={undefined} />);
    expect(box().value).toBe("");
    type("for b");
    rerender(<SpaceComposer {...props} roomId="a" space={room("a")} />);
    expect(box().value).toBe("for a");
    unmount();
    render(<SpaceComposer {...props} roomId="b" space={room("b")} />);
    expect(box().value).toBe("for b");
  });

  it("is never shown to another person", () => {
    const { rerender } = render(<SpaceComposer {...props} roomId="a" space={room("a")} />);
    type("ana's words");
    rerender(<SpaceComposer {...props} me="ben" roomId="a" space={room("a")} />);
    expect(box().value).toBe("");
  });

  it.each([
    [true, ""],
    [false, "slow one"],
  ])("a send that ends (%s) in the next room only touches its own room", async (ok, left) => {
    let done: (ok: boolean) => void = () => undefined;
    const onSend = () => new Promise<boolean>((r) => (done = r));
    const { rerender } = render(<SpaceComposer {...props} onSend={onSend} roomId="a" space={room("a")} />);
    type("slow one");
    enter();
    rerender(<SpaceComposer {...props} onSend={onSend} roomId="b" space={room("b")} />);
    type("for b");
    await act(async () => done(ok));
    expect(box().value).toBe("for b");
    rerender(<SpaceComposer {...props} onSend={onSend} roomId="a" space={room("a")} />);
    expect(box().value).toBe(left);
  });
});

it("sends the text as a new question when the run it was meant for is over", async () => {
  const onSend = vi.fn(async (_: { text: string }) => true);
  render(
    <SpaceComposer {...props} onSend={onSend} onSteer={async () => "ended"} activeTaskId="t1" roomId="a" space={room("a")} />,
  );
  type("And the covenants?");
  enter();
  await waitFor(() => expect(onSend).toHaveBeenCalledOnce());
  expect(onSend.mock.calls[0]![0].text).toBe("And the covenants?");
  await waitFor(() => expect(box().value).toBe(""));
});

it("lets the user switch between Steer and Queue cleanly in the footer without a top banner", async () => {
  const onSteer = vi.fn(async (_text: string, _mode: "steer" | "follow_up") => true);
  const { container } = render(
    <SpaceComposer {...props} onSteer={onSteer} activeTaskId="t1" roomId="a" space={room("a")} />,
  );
  expect(container.querySelector(".steer-composer-bar")).toBeNull();
  expect(container.querySelector(".is-agent-live")).toBeNull();

  fireEvent.click(screen.getByRole("radio", { name: "Queue" }));
  type("Check maturities next");
  enter();
  await waitFor(() =>
    expect(onSteer).toHaveBeenCalledWith("Check maturities next", "follow_up", expect.objectContaining({ role: "lead" })),
  );

  fireEvent.click(screen.getByRole("radio", { name: "Steer" }));
  type("Actually focus on 2027 capex");
  enter();
  await waitFor(() =>
    expect(onSteer).toHaveBeenCalledWith("Actually focus on 2027 capex", "steer", expect.objectContaining({ role: "lead" })),
  );
});

describe("the run the room's own box talks to", () => {
  const task = (task_id: string, more: Partial<SpaceTaskSummary> = {}): SpaceTaskSummary => ({
    task_id,
    status: "running",
    requested_by: "ana",
    thread_root_id: null,
    ...more,
  });
  it("is never a thread's run, nor a colleague's that is not on screen", () => {
    expect(activeRoomRun([], [task("t1", { thread_root_id: "m1" })], "ana")).toBeNull();
    expect(activeRoomRun([], [task("t1", { requested_by: "ben" })], "ana")).toBeNull();
    expect(activeRoomRun([], [task("t1", { status: "cancelled" })], "ana")).toBeNull();
    expect(activeRoomRun([{ task_id: "t1", thread_root_id: null }], [task("t1", { thread_root_id: "m1" })], "ana")).toBeNull();
  });
  it("is the person's own, or the one answering on screen", () => {
    expect(activeRoomRun([], [task("t0", { requested_by: "ben" }), task("t1")], "ana")).toBe("t1");
    const shown = [{ task_id: "t0", thread_root_id: null }, { task_id: "t1", thread_root_id: null }];
    expect(activeRoomRun(shown, [task("t0", { requested_by: "ben" }), task("t1")], "ana")).toBe("t1");
    expect(activeRoomRun(shown.slice(0, 1), [task("t0", { requested_by: "ben" })], "ana")).toBe("t0");
  });
});
