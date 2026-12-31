import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  api,
  ApiError,
  clearClientCaches,
  type Message,
  type RunState,
  type StreamActivity,
  type StreamDraft,
} from "@/lib/api";
import { DEFAULT_USER_PREFERENCES, UserPreferencesContext } from "@/lib/account/preferences";
import { SpaceContext } from "@/lib/rooms/space-context";
import { verificationApi } from "@/lib/verification/verification-api";
import { MemoMessageRow } from "./MessageFeedList";
import { LiveStreamCard } from "./LiveStreamCard";

const python: StreamActivity = {
  step_id: "s1",
  tool: "sandbox.python",
  label: "Run Python analysis",
  role: "lead",
  status: "running",
  args_preview: "code=print(margin)",
};
const failed: StreamActivity = { ...python, step_id: "s0", status: "failed", error: "NameError: margin" };
const handedOver: StreamActivity = {
  step_id: "d1",
  tool: "delegate.researcher",
  label: "Delegate to researcher",
  role: "lead",
  status: "running",
  agent_task_id: "t1",
  child_task_id: "one",
  args_preview: "Find the covenants",
};
const draft = (more: Partial<StreamDraft> = {}): StreamDraft => ({
  task_id: "t1",
  role: "lead",
  thread_root_id: null,
  text: "",
  thinking: "Secret musings",
  activities: [failed, python, handedOver],
  subagents: [{ task_id: "one", role: "researcher", status: "running", step_count: 1 }],
  steers: [],
  seq: 1,
  phase: "writing",
  writing: { tool: "sandbox.python", lines: 12, preview: "import pandas" },
  started_at: new Date(Date.now() - 125_000).toISOString(),
  ...more,
});
const message = (over: Partial<Message>): Message => ({
  message_id: "m1",
  epoch: 1,
  author: "ana",
  kind: "task",
  task_id: "t1",
  thread_root_id: null,
  created_at: new Date(Date.now() - 125_000).toISOString(),
  body: { prompt: "Check the covenants" },
  ...over,
});
const answer = message({
  message_id: "m2",
  kind: "agent",
  author: "agent:lead",
  body: { text: "All is well.", thinking: "Secret musings" },
});

let saved: RunState["status"] = "running";
beforeEach(() => {
  clearClientCaches();
  saved = "running";
  vi.spyOn(api, "run").mockImplementation(
    async (id) =>
      ({
        task_id: id,
        status: saved,
        requested_by: "ana",
        role: "lead",
        workflow: {
          phase: saved,
          activations: 1,
          pendingApprovals: 0,
          steps: [
            {
              stepId: "s1",
              tool: "sandbox.python",
              label: "Run Python analysis",
              role: "lead",
              status: "done",
              replaySafe: true,
              argsPreview: "code=print(margin)",
            },
          ],
        },
      }) as RunState,
  );
  vi.spyOn(verificationApi, "getSendCheck").mockRejectedValue(new ApiError(404, "not found"));
});
afterEach(() => vi.restoreAllMocks());

const page = (children: ReactNode, extras: Record<string, unknown> = { show_agent_steps: false }) => (
  <UserPreferencesContext
    value={{
      preferences: { ...DEFAULT_USER_PREFERENCES, extras },
      loaded: true,
      updatePreferences: async () => null,
    }}
  >
    <SpaceContext value={{ spaceId: "s1", me: "ana" }}>{children}</SpaceContext>
  </UserPreferencesContext>
);
const statuses = {
  running: { t1: "running" },
  done: { t1: "done" },
  failed: { t1: "failed" },
  cancelled: { t1: "cancelled" },
};
const none: never[] = [];
const openTask = vi.fn();
const stop = vi.fn();
const live = draft();
const row = (m: Message, status: keyof typeof statuses, d?: StreamDraft, inThread = false) => (
  <MemoMessageRow
    message={m}
    me="ana"
    people={none}
    files={none}
    approvals={none}
    taskStatuses={statuses[status]}
    draft={d}
    inThread={inThread}
    onOpenTask={openTask}
    onCancelTask={stop}
  />
);
const prompt = message({});
const show = async (ui: ReactNode) => {
  const view = render(ui);
  await act(async () => {});
  return view;
};
const NOISE =
  /python|pandas|margin|musings|covenants found|researcher|delegate|failed|reasoning|thinking|writing|step/i;

it.each([false, true])(
  "says only that a run goes on, for how long, and lets it be stopped (in a thread: %s)",
  async (inThread) => {
    await show(page(row(prompt, "running", live, inThread)));
    const run = document.querySelector(".task-run")!;
    expect(run.textContent).toMatch(/^WorkingWorking2m 0\ds\s*Stop$/);
    expect(run.innerHTML).not.toMatch(/pandas|musings|sandbox|researcher/i);
    expect(run.querySelector("[aria-expanded]")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Working");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalledWith("t1");
  },
);

it("does the same where the live answer carries the run, and still streams its text and steers", async () => {
  const { container } = await show(
    page(
      <LiveStreamCard
        draft={draft({
          text: "So far so good",
          steers: [{ steer_id: "st", author: "ana", text: "Use Q4", mode: "steer", applied: false }] as never,
        })}
      />,
    ),
  );
  expect(container.textContent).toContain("Working");
  expect(container.textContent).toContain("So far so good");
  expect(container.textContent).toContain("Use Q4");
  expect(container.textContent).not.toMatch(NOISE);
  expect(screen.queryByRole("button", { name: "Stop" }), "not for someone who may not stop it").toBeNull();
});

it("says that a run waits for a person, and nothing about what for", async () => {
  const waits = draft({
    activities: [
      {
        ...python,
        step_id: "w1",
        tool: "actions.email_send",
        label: "Send email",
        status: "waiting",
        detail: "Waiting for approval",
      },
    ],
  });
  await show(page(row(prompt, "running", waits)));
  expect(screen.getByRole("status").textContent).toBe("Waiting");
  const run = document.querySelector(".task-run")!.textContent;
  expect(run).toContain("Waiting");
  expect(run).not.toMatch(/working|email|approval/i);
});

it("leaves nothing of a finished run, not even an empty wrapper, and skips fetching it", async () => {
  saved = "done";
  await show(
    page(
      <>
        {row(prompt, "done")}
        {row(answer, "done")}
      </>,
    ),
  );
  await act(async () => {});
  expect(api.run).not.toHaveBeenCalled();
  expect(document.querySelector(".task-run")).toBeNull();
  expect(document.querySelector(".task-turn")!.children).toHaveLength(1);
  expect(screen.getByText("All is well.")).toBeTruthy();
  expect(screen.queryByTestId("conclave-thinking-line")).toBeNull();
  expect(screen.queryByTestId("conclave-reset-python")).toBeNull();
});

it.each([
  ["failed", "Run failed"],
  ["cancelled", "Run stopped"],
] as const)("keeps the one line of a run that %s", async (status, words) => {
  saved = status;
  openTask.mockClear();
  await show(page(row(prompt, status, live)));
  const run = document.querySelector(".task-run")!;
  expect(run.textContent).toBe(`${words}Run details`);
  fireEvent.click(screen.getByRole("button", { name: "Run details" }));
  expect(openTask).toHaveBeenCalledWith("t1");
});

it("still shows approvals, questions and errors", async () => {
  const approval = message({
    message_id: "a",
    kind: "approval",
    author: "system",
    body: {
      approval_id: "apr",
      approver: "ana",
      action: "Send email",
      tool: "actions.email_send",
      status: "pending",
    },
  });
  const question = message({
    message_id: "q",
    kind: "question",
    author: "agent:lead",
    body: {
      question_id: "q1",
      status: "pending",
      spec: { kind: "yes_no", question: "Send it?", why: "W", yes_label: "Send", no_label: "Wait" },
    },
  });
  const error = message({
    message_id: "e",
    kind: "chat",
    author: "system",
    body: { error: "Spend cap reached" },
  });
  vi.spyOn(api, "approval").mockRejectedValue(new ApiError(404, "no"));
  await show(
    page(
      <>
        {row(approval, "running")}
        {row(question, "running")}
        {row(error, "running")}
      </>,
    ),
  );
  expect(screen.getByTestId("conclave-approval-card")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  expect(screen.getByText("Spend cap reached")).toBeTruthy();
});

it("follows the setting at once in an open chat, and brings back the steps of old runs on expand", async () => {
  saved = "done";
  const chat = (
    <>
      {row(prompt, "done")}
      {row(answer, "done")}
    </>
  );
  const view = await show(page(chat));
  await act(async () => {});
  expect(api.run).not.toHaveBeenCalled();
  expect(screen.queryByTestId("thinking-state")).toBeNull();

  view.rerender(page(chat, { show_agent_steps: true }));
  expect(document.querySelector(".task-run")!.textContent).toContain("Thought");
  expect(screen.getByTestId("conclave-thinking-line")).toBeTruthy();
  expect(api.run).not.toHaveBeenCalled();
  fireEvent.click(document.querySelector<HTMLElement>(".task-run [aria-expanded]")!);
  await vi.waitFor(() => expect(api.run).toHaveBeenCalled());
  await vi.waitFor(() => expect(document.querySelector(".task-run")!.textContent).toContain("Ran Python"));
  expect(screen.getByTestId("conclave-reset-python")).toBeTruthy();

  view.rerender(page(chat));
  expect(screen.queryByTestId("thinking-state")).toBeNull();
});

it("keeps an expanded historical run visible when it has 0 steps and stops loading on 404", async () => {
  saved = "done";
  vi.spyOn(api, "run").mockResolvedValueOnce({
    task_id: "t1",
    status: "done",
    requested_by: "ana",
    role: "lead",
    workflow: { phase: "done", activations: 0, pendingApprovals: 0, steps: [] },
  } as RunState);

  const view = await show(
    page(
      <>
        {row(prompt, "done")}
        {row(answer, "done")}
      </>,
      { show_agent_steps: true },
    ),
  );
  fireEvent.click(document.querySelector<HTMLElement>(".task-run [aria-expanded]")!);
  await vi.waitFor(() =>
    expect(document.querySelector(".task-run")!.textContent).toContain("No recorded tool steps"),
  );
  view.unmount();

  const remounted = await show(
    page(
      <>
        {row(prompt, "done")}
        {row(answer, "done")}
      </>,
      { show_agent_steps: true },
    ),
  );
  expect(document.querySelector(".task-run [aria-expanded]")).toBeTruthy();
  fireEvent.click(document.querySelector<HTMLElement>(".task-run [aria-expanded]")!);
  expect(document.querySelector(".task-run")!.textContent).toContain("No recorded tool steps");
  remounted.unmount();

  clearClientCaches();
  vi.spyOn(api, "run").mockRejectedValueOnce(new ApiError(404, "not found"));
  await show(
    page(
      <>
        {row(prompt, "done")}
        {row(answer, "done")}
      </>,
      { show_agent_steps: true },
    ),
  );
  fireEvent.click(document.querySelector<HTMLElement>(".task-run [aria-expanded]")!);
  await vi.waitFor(() =>
    expect(document.querySelector(".task-run")!.textContent).toContain("Steps unavailable"),
  );
  expect(document.querySelector(".task-run")!.textContent).not.toContain("Loading steps");
});

it("shows the steps to someone who never chose", async () => {
  await show(page(row(prompt, "running", live), {}));
  const run = document.querySelector(".task-run")!.textContent;
  for (const words of [
    "Thinking",
    "Ran Python",
    "Writing code · 12 lines",
    "import pandas",
    "Run details",
    "Stop",
  ])
    expect(run).toContain(words);
  expect(run).not.toContain("1 failed");
  expect(run).not.toContain("NameError");
  expect(screen.getByTestId("conclave-subagent")).toBeTruthy();
  expect(screen.queryByTestId("conclave-quiet-run")).toBeNull();
});
