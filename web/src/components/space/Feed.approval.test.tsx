import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";

import { api, ApiError, type Approval, type Message } from "@/lib/api";
import { verificationApi } from "@/lib/verification";
import { MessageRow } from "./Feed";

/** What core writes when an approval is asked for. It never says what became of it. */
const message: Message = {
  message_id: "msg_1",
  epoch: 1,
  author: "system",
  kind: "approval",
  task_id: "tsk_1",
  created_at: "2026-12-24T10:00:00Z",
  body: {
    approval_id: "apr_1",
    approver: "ana",
    action: "Send email",
    tool: "actions.email_send",
    stages: [{ role: "requester", status: "pending" }],
  },
};
const approval = (status: string, more: Partial<Approval> = {}): Approval => ({
  approval_id: "apr_1",
  task_id: "tsk_1",
  approver: "ana",
  tool: "actions.email_send",
  status,
  summary: {},
  stages: [{ role: "requester", status, decided_by: status === "pending" ? null : "ben" }],
  current_stage: 0,
  ...more,
});
const row = (approvals: Approval[]) => (
  <MessageRow message={message} me="ana" people={[]} files={[]} approvals={approvals} />
);
const noButtons = () => {
  expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Decline/ })).toBeNull();
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(verificationApi, "getSendCheck").mockRejectedValue(new ApiError(404, "not found"));
});

it("shows what became of a decided approval, without buttons", async () => {
  let answer: (a: Approval) => void = () => undefined;
  vi.spyOn(api, "approval").mockReturnValue(new Promise((done) => (answer = done)));
  render(row([]));
  expect(screen.queryByText("pending")).toBeNull();
  noButtons();
  await act(async () => answer(approval("approved")));
  expect(screen.getByText("approved")).toBeTruthy();
  noButtons();
});

it("shows neither a status nor buttons to someone who may not see the approval", async () => {
  const get = vi.spyOn(api, "approval").mockRejectedValue(new ApiError(403, "no"));
  render(row([]));
  await waitFor(() => expect(get).toHaveBeenCalled());
  expect(screen.queryByText("pending")).toBeNull();
  noButtons();
});

it("offers the decision only while this person can make it", async () => {
  const get = vi.spyOn(api, "approval").mockResolvedValue(approval("pending"));
  const { rerender } = render(row([approval("pending")]));
  expect(screen.getByRole("button", { name: /Approve/ })).toBeTruthy();
  expect(get).not.toHaveBeenCalled();
  rerender(row([]));
  await waitFor(() => expect(get).toHaveBeenCalled());
  await screen.findByText("pending");
  noButtons();
});

it("does not report success when someone else decided first", async () => {
  vi.spyOn(api, "decide").mockResolvedValue(approval("approved"));
  const ok = vi.spyOn(toast, "success");
  const bad = vi.spyOn(toast, "error");
  render(row([approval("pending")]));
  fireEvent.click(screen.getByRole("button", { name: /Decline/ }));
  await waitFor(() => expect(bad).toHaveBeenCalledWith("This was already approved by ben. Your decision was not recorded."));
  expect(ok).not.toHaveBeenCalled();
  await screen.findByText("approved");
});

it("shows the current state when core refuses a late decision", async () => {
  vi.spyOn(api, "decide").mockRejectedValue(new ApiError(409, "already decided"));
  vi.spyOn(api, "approval").mockResolvedValue(approval("declined"));
  render(row([approval("pending")]));
  fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
  await screen.findByText("declined");
  noButtons();
});

it("counts a first approval of two as recorded", async () => {
  vi.spyOn(api, "decide").mockResolvedValue(approval("pending", { current_stage: 1 }));
  const ok = vi.spyOn(toast, "success");
  render(row([approval("pending")]));
  fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
  await waitFor(() => expect(ok).toHaveBeenCalledWith("Approval recorded"));
});
