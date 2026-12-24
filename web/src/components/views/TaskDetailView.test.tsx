import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, ApiError, type TaskDetails } from "@/lib/api";
import { verificationApi } from "@/lib/verification";
import { TaskDetailView } from "./TaskDetailView";

const details = (id: string, status: string, approvals: unknown[] = []) =>
  ({
    task: { task_id: id, space_id: "s1", epoch: 1, requested_by: "ana", agent_role: "lead", scope: [], status },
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
  const pending = (id: string) => ({ approval_id: id, task_id: "t1", approver: "ana", tool: "crm.write", status: "pending", summary: {} });
  vi.spyOn(api, "taskDetails").mockResolvedValue(details("t1", "running", [pending("a1"), pending("a2")]));
  vi.spyOn(api, "approvals").mockResolvedValue([pending("a2")]);
  render(<TaskDetailView taskId="t1" onBack={() => {}} />);
  await wait(10);
  expect(screen.getAllByText("pending")).toHaveLength(2);
  expect(screen.getAllByRole("button", { name: /Approve/ })).toHaveLength(1);
});
