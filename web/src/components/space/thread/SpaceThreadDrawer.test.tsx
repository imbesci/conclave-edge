import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, ApiError, clearClientCaches, type Message, type RunState, type StreamDraft } from "@/lib/api";
import { DEFAULT_USER_PREFERENCES, UserPreferencesContext } from "@/lib/account/preferences";
import { clearPendingSends } from "@/lib/rooms/pending-sends/clear-pending-sends";
import { reviewApi } from "@/lib/review/review-api";
import { SpaceContext } from "@/lib/rooms/space-context";
import { SpaceThreadDrawer } from "./SpaceThreadDrawer";

const at = new Date().toISOString();
const message = (id: string, over: Partial<Message> = {}): Message => ({
  message_id: id,
  epoch: 1,
  author: "ana",
  kind: "chat",
  body: { text: id },
  task_id: null,
  thread_root_id: "root",
  created_at: at,
  ...over,
});
const root = message("root", { thread_root_id: null });
const asks = message("ask", { kind: "task", task_id: "t1", body: { prompt: "Check the covenants" } });
const draft: StreamDraft = {
  task_id: "t1",
  role: "lead",
  thread_root_id: "root",
  text: "",
  thinking: "",
  activities: [],
  steers: [],
  seq: 1,
  phase: "thinking",
  started_at: at,
};

let runs: Record<string, RunState["status"] | Error> = {};
beforeEach(() => {
  clearClientCaches();
  clearPendingSends();
  runs = {};
  vi.spyOn(api, "messages").mockResolvedValue([asks]);
  vi.spyOn(api, "run").mockImplementation(async (id) => {
    const status = runs[id] ?? "running";
    if (status instanceof Error) throw status;
    return {
      task_id: id,
      status,
      requested_by: "ana",
      role: "lead",
      workflow: { phase: status, activations: 1, pendingApprovals: 0, steps: [] },
    };
  });
  vi.spyOn(reviewApi, "address").mockResolvedValue({ hidden_from: [] } as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Props = ComponentProps<typeof SpaceThreadDrawer>;
const element = (props: Partial<Props>) => (
  <SpaceContext value={{ spaceId: "s1", me: "ana" }}>
    <SpaceThreadDrawer
      spaceId="s1"
      me="ana"
      spaceKind="personal"
      rootMessage={root}
      people={[]}
      files={[]}
      streams={[]}
      modelPref={{ provider: "scripted", modelId: null, thinkingLevel: null }}
      onClose={() => {}}
      onReplied={() => {}}
      {...props}
    />
  </SpaceContext>
);
async function open(props: Partial<Props> = {}) {
  const view = render(element(props));
  await act(async () => {});
  return {
    again: async (next: Partial<Props>) => {
      view.rerender(element(next));
      await act(async () => {});
    },
  };
}
const dock = () => screen.queryByTestId("conclave-swimlane-trigger");
const status = () => screen.getByTestId("agent-swimlane-card").getAttribute("data-status");

it("has the thread's run behind a button in its header, by the room's word on how it stands", async () => {
  const { again } = await open({ taskStatuses: { t1: "running" }, streams: [draft] });
  expect(dock()!.closest(".drawer-head")).toBeTruthy();
  expect(dock()!.getAttribute("aria-label")).toBe("Thread run timeline, run in progress");
  expect(document.querySelector(".thread-swimlane-dock, .swimlane-dock")).toBeNull();
  expect(screen.queryByTestId("agent-swimlane-card")).toBeNull();

  fireEvent.click(dock()!);
  await act(async () => {});
  expect(screen.getByLabelText("Thread run activity").textContent).toContain("Check the covenants");
  expect(status()).toBe("running");
  await again({ taskStatuses: { t1: "done" } });
  expect(status()).toBe("done");
  expect(dock()!.getAttribute("data-run-state")).toBe("idle");
});

it("shows no run where the thread can't be read", async () => {
  vi.mocked(api.messages).mockRejectedValue(new ApiError(403, "No"));
  await open({ taskStatuses: { t1: "running" }, streams: [draft] });
  expect(screen.getByText("This thread isn't available.")).toBeTruthy();
  expect(dock()).toBeNull();
});

it.each([
  ["failed", "failed", 1],
  ["done", "done", 0],
  ["gone", new ApiError(404, "No such task"), 0],
] as const)(
  "asks once for all of it how a run it started stands, and lets go of one that is %s",
  async (_, end, toasts) => {
    vi.useFakeTimers();
    const failed = vi.spyOn(toast, "error").mockReturnValue("");
    vi.spyOn(reviewApi, "sendMessage").mockResolvedValue({ to: "agent", run: { task_id: "t1" } } as never);
    await open();
    await act(async () => vi.advanceTimersByTimeAsync(100));
    const box = document.querySelector<HTMLTextAreaElement>(".thread-composer textarea")!;
    fireEvent.change(box, { target: { value: "Check the covenants" } });
    await act(async () => {
      fireEvent.submit(box.form!);
    });
    await act(async () => vi.advanceTimersByTimeAsync(100));

    vi.mocked(api.run).mockClear();
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(vi.mocked(api.run).mock.calls.length).toBe(4);

    runs.t1 = end;
    vi.mocked(api.messages).mockClear();
    await act(async () => vi.advanceTimersByTimeAsync(2600));
    expect(failed).toHaveBeenCalledTimes(toasts);
    expect(api.messages).toHaveBeenCalled();
    vi.mocked(api.run).mockClear();
    vi.mocked(api.messages).mockClear();
    await act(async () => vi.advanceTimersByTimeAsync(7900));
    expect(api.run).not.toHaveBeenCalled();
    expect(
      vi.mocked(api.messages).mock.calls.length,
      "back to asking for replies now and then",
    ).toBeLessThanOrEqual(1);
  },
);

it("looks again at a question in the thread when the room says that something about it changed", async () => {
  const ask = (more: object = {}) =>
    message("q", {
      kind: "question",
      author: "agent:lead",
      task_id: "t1",
      body: {
        question_id: "q1",
        status: "pending",
        spec: { kind: "yes_no", question: "Send it?", why: "W", yes_label: "Send", no_label: "Wait" },
        ...more,
      },
    });
  const get = vi.spyOn(api, "messages").mockResolvedValue([asks, ask()]);
  const { again } = await open({ taskStatuses: { t1: "running" }, streams: [draft], liveMessageTick: 1 });
  expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  expect(dock()!.getAttribute("aria-label")).toBe("Thread run timeline, waiting for an answer");
  get.mockResolvedValue([
    asks,
    ask({ status: "answered", answer_text: "Wait", answered_by_name: "Ben Okafor", via: "card" }),
  ]);
  await again({ taskStatuses: { t1: "running" }, streams: [draft], liveMessageTick: 2 });
  await waitFor(() => expect(screen.getByText(/Ben Okafor answered/, { selector: "p" })).toBeTruthy());
});

it("says only that the agent is working to someone who doesn't want its steps, and keeps the timeline button", async () => {
  const said = {
    ...draft,
    thinking: "Hm",
    text: "So far",
    activities: [
      { step_id: "s", tool: "sandbox.python", label: "Run Python", role: "lead", status: "running" as const },
    ],
  };
  const thread = (extras: Record<string, unknown>) => (
    <UserPreferencesContext
      value={{
        preferences: { ...DEFAULT_USER_PREFERENCES, extras },
        loaded: true,
        updatePreferences: async () => null,
      }}
    >
      {element({ taskStatuses: { t1: "running" }, streams: [said] })}
    </UserPreferencesContext>
  );
  const view = render(thread({ show_agent_steps: false }));
  await act(async () => {});
  const drawer = screen.getByTestId("conclave-thread-drawer");
  expect(screen.getAllByTestId("thinking-state").map((el) => el.getAttribute("aria-label"))).toEqual([
    "Working",
  ]);
  expect(drawer.textContent).toContain("So far");
  expect(drawer.textContent).not.toMatch(/python/i);
  expect(dock()).toBeTruthy();
  view.rerender(thread({}));
  expect(drawer.textContent).toMatch(/Running Python/);
});

it("names no steps while a reply's run has not begun to stream", async () => {
  const asked = message("ask2", { kind: "task", task_id: "t2", body: { prompt: "And now?" } });
  vi.mocked(api.messages).mockResolvedValue([]);
  vi.spyOn(reviewApi, "sendMessage").mockImplementation(async () => {
    vi.mocked(api.messages).mockResolvedValue([{ ...asked, message_id: "ask1", task_id: null }]);
    return { to: "agent", run: { task_id: "t2" } } as never;
  });
  const thread = (extras: Record<string, unknown>, tick = 1) => (
    <UserPreferencesContext
      value={{
        preferences: { ...DEFAULT_USER_PREFERENCES, extras },
        loaded: true,
        updatePreferences: async () => null,
      }}
    >
      {element({ liveMessageTick: tick })}
    </UserPreferencesContext>
  );
  const view = render(thread({ show_agent_steps: false }));
  await act(async () => {});
  const box = document.querySelector<HTMLTextAreaElement>(".thread-composer textarea")!;
  fireEvent.change(box, { target: { value: "And now?" } });
  await act(async () => {
    fireEvent.submit(box.form!);
  });
  await waitFor(() =>
    expect(document.querySelector(".thread-msg.is-agent [data-testid=thinking-state]")).toBeTruthy(),
  );
  const placeholder = () =>
    document.querySelector(".thread-msg.is-agent [data-testid=thinking-state]")!.textContent;
  expect(placeholder()).toBe("WorkingWorking");
  view.rerender(thread({}));
  expect(placeholder()).toContain("Agent is answering in this thread…");

  vi.mocked(api.messages).mockResolvedValue([asked]);
  view.rerender(thread({ show_agent_steps: false }, 2));
  await waitFor(() => expect(document.querySelector(".task-run")).toBeTruthy());
  expect(screen.getAllByTestId("thinking-state")).toHaveLength(1);
});

it("shows the answer it hangs from with its sources, numbered as in the room", async () => {
  const sources = [
    { server: "docs", object_ref: "art_aaaaaaaa1111#1" },
    { server: "docs", object_ref: "art_bbbbbbbb2222#4" },
  ];
  const answer = message("root", {
    kind: "agent",
    thread_root_id: null,
    body: {
      sources,
      text: `Net leverage was 4.1x \`art_aaaaaaaa1111#1\`. ${"It has some room under its covenants. ".repeat(4)}The loan matures in June 2031, a year after the notes do \`art_bbbbbbbb2222#4\`. More.`,
    },
  });
  const onInspectCitation = vi.fn();
  const card = () => document.querySelector(".thread-anchor-card")!;
  await open({ rootMessage: answer, onInspectCitation });
  expect(card().textContent).not.toMatch(/art_|`/);
  fireEvent.click(card().querySelector(".md-ref")!);
  expect(onInspectCitation).toHaveBeenCalledWith(
    expect.objectContaining({ source: sources[0], messageId: "root" }),
  );
  fireEvent.click(screen.getByText("Full"));
  expect([...card().querySelectorAll(".md-ref")].map((n) => n.textContent)).toEqual(["1", "2"]);
});
