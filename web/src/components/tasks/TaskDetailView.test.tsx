import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, ApiError, type TaskDetails } from "@/lib/api";
import { verificationApi } from "@/lib/verification/verification-api";
import { TaskDetailView } from "./TaskDetailView";

const details = (id: string, status: string, approvals: unknown[] = []) =>
  ({
    task: {
      task_id: id,
      space_id: "s1",
      epoch: 1,
      requested_by: "ana",
      agent_role: "lead",
      scope: [],
      status,
    },
    prompt: `Prompt of ${id}`,
    space: { space_id: "s1", kind: "private", name: "Deal" },
    participants: [],
    children: [],
    sources: [],
    artifacts: [],
    approvals,
    token_mints: [],
    workflow: null,
  }) as unknown as TaskDetails;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.useFakeTimers();
  vi.spyOn(verificationApi, "getSendCheck").mockRejectedValue(new ApiError(404, "none"));
});
afterEach(() => vi.useRealTimers());

it("stops asking once the task is finished", async () => {
  const get = vi.spyOn(api, "taskDetails").mockResolvedValue(details("t1", "running"));
  render(<TaskDetailView taskId="t1" onBack={() => {}} />);
  await wait(3100);
  expect(get).toHaveBeenCalledTimes(2);
  get.mockResolvedValue(details("t1", "done"));
  await wait(3000);
  expect(get).toHaveBeenCalledTimes(3);
  await wait(60_000);
  expect(get).toHaveBeenCalledTimes(3);
});

it("drops a late answer for the task that was open before", async () => {
  const answers: Record<string, (d: TaskDetails) => void> = {};
  vi.spyOn(api, "taskDetails").mockImplementation((id) => new Promise((done) => (answers[id] = done)));
  const { rerender } = render(<TaskDetailView taskId="t1" onBack={() => {}} />);
  rerender(<TaskDetailView taskId="t2" onBack={() => {}} />);
  await act(async () => answers.t2!(details("t2", "done")));
  await act(async () => answers.t1!(details("t1", "done")));
  expect(screen.getByText("Prompt of t2")).toBeTruthy();
  expect(screen.queryByText("Prompt of t1")).toBeNull();
});

it("offers a decision only on an approval this person can decide", async () => {
  const pending = (id: string) => ({
    approval_id: id,
    task_id: "t1",
    approver: "ana",
    tool: "crm.write",
    status: "pending",
    summary: {},
  });
  vi.spyOn(api, "taskDetails").mockResolvedValue(details("t1", "running", [pending("a1"), pending("a2")]));
  vi.spyOn(api, "approvals").mockResolvedValue([pending("a2")]);
  render(<TaskDetailView taskId="t1" onBack={() => {}} />);
  await wait(10);
  expect(screen.getAllByText("pending")).toHaveLength(2);
  expect(screen.getAllByRole("button", { name: /Approve/ })).toHaveLength(1);
});

it("puts a subagent's steps under the step that started it, and says whose they are", async () => {
  const step = (stepId: string, taskId: string, over = {}) => ({
    stepId,
    taskId,
    rootTaskId: "t1",
    role: "lead",
    tool: "docs.read",
    label: stepId,
    replaySafe: true,
    status: "done",
    ...over,
  });
  const steps = [
    step("Delegate to researcher", "t1", { tool: "delegate.researcher", childTaskId: "one" }),
    step("Delegate to reviewer", "t1", { tool: "delegate.reviewer", childTaskId: "two" }),
    step("One A", "one", { role: "researcher" }),
    step("Two A", "two", { role: "reviewer" }),
    step("One B", "one", { role: "researcher" }),
    step("Wrap up", "t1"),
  ];
  vi.spyOn(api, "taskDetails").mockResolvedValue({
    ...details("t1", "done"),
    workflow: { phase: "done", activations: 1, pendingApprovals: 0, steps },
  } as unknown as TaskDetails);
  const { container } = render(<TaskDetailView taskId="t1" onBack={() => {}} />);
  await wait(10);
  expect([...container.querySelectorAll(".ui-tool__name")].map((n) => n.textContent)).toEqual([
    "Delegate to researcher",
    "One A",
    "One B",
    "Delegate to reviewer",
    "Two A",
    "Wrap up",
  ]);
  const nested = screen.getAllByTestId("conclave-subagent-step");
  expect(nested).toHaveLength(3);
  expect(nested.map((n) => /^(Research|Audit)/.exec(n.textContent!)?.[0])).toEqual([
    "Research",
    undefined,
    "Audit",
  ]);
});

it("names a subagent's work once, above its steps", async () => {
  const title = "Build Q4 Credit Deck";
  const step = (stepId: string, taskId: string, over = {}) => ({
    stepId,
    taskId,
    rootTaskId: "t1",
    role: "subagent",
    tool: "docs.read",
    label: stepId,
    replaySafe: true,
    status: "done",
    ...over,
  });
  const start = step("d1", "t1", {
    role: "lead",
    tool: "delegate.subagent",
    label: title,
    title,
    childTaskId: "one",
  });
  const children = [{ task_id: "one", agent_role: "subagent", status: "done", scope: [], title }];
  const show = async (steps: unknown[]) => {
    const workflow = { phase: "done", activations: 1, pendingApprovals: 0, steps };
    vi.spyOn(api, "taskDetails").mockResolvedValue({
      ...details("t1", "done"),
      children,
      workflow,
    } as unknown as TaskDetails);
    const { container, unmount } = render(<TaskDetailView taskId="t1" onBack={() => {}} />);
    await wait(10);
    container.querySelectorAll(".sr-only").forEach((n) => n.remove());
    const text = container.textContent!;
    unmount();
    return text;
  };
  const both = await show([start, step("One A", "one"), step("One B", "one")]);
  expect(both.split(title)).toHaveLength(2);
  expect(both).not.toMatch(/subagent/i);
  expect((await show([step("One A", "one"), step("One B", "one")])).split(title)).toHaveLength(2);
});

it("shows the run's questions, open and answered", async () => {
  const ask = (id: string, status: string) => ({
    question_id: id,
    status,
    spec: { kind: "yes_no", question: `Question ${id}`, why: "W", yes_label: "Yes", no_label: "No" },
    ...(status === "answered" && { answer_text: "Yes", answered_by_name: "Ben Okafor", via: "card" }),
  });
  vi.spyOn(api, "taskDetails").mockResolvedValue({
    ...details("t1", "running"),
    questions: [ask("a", "answered"), ask("b", "pending")],
  } as unknown as TaskDetails);
  render(<TaskDetailView taskId="t1" onBack={() => {}} />);
  await wait(10);
  expect(screen.getByText(/Ben Okafor answered/, { selector: "p" })).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Yes" })).toHaveLength(1);
});
