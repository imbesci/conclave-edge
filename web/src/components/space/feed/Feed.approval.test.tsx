import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";

import { api, ApiError, type Approval, type Message } from "@/lib/api";
import { verificationApi } from "@/lib/verification/verification-api";
import { MessageRow } from "./Feed";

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
  await waitFor(() =>
    expect(bad).toHaveBeenCalledWith("This was already approved by ben. Your decision was not recorded."),
  );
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

const scoped: Message = { ...message, body: { approval_id: "apr_1", scoped: true, waiting_for: "Ana Diaz" } };
const start = (more: Partial<Approval> = {}): Approval =>
  approval("pending", {
    tool: "conclave.start_session",
    summary: {
      action: "Start a private session",
      confirm: {
        fields: [
          ["Title", "Covenant review"],
          ["Who can see it", "Only you"],
        ],
        text: "Check the reset dates.\nThen list them.",
      },
    },
    ...more,
  });
const scopedRow = (approvals: Approval[], status?: string) => (
  <MessageRow
    message={scoped}
    me="ben"
    people={[]}
    files={[]}
    approvals={approvals}
    taskStatuses={status ? { tsk_1: status } : {}}
  />
);

it("tells others in the room only whom it waits for", async () => {
  const get = vi.spyOn(api, "approval").mockRejectedValue(new ApiError(403, "no"));
  const { rerender } = render(scopedRow([]));
  await waitFor(() => expect(get).toHaveBeenCalled());
  expect(screen.getByTestId("conclave-approval-waiting").textContent).toBe("Waiting for Ana Diaz to answer");
  noButtons();
  expect(screen.queryByRole("button")).toBeNull();
  rerender(scopedRow([], "done"));
  expect(screen.getByText("No longer waiting for an answer")).toBeTruthy();
});

it("shows the person the whole text before they confirm", async () => {
  render(scopedRow([start()]));
  expect(screen.getByRole("group", { name: "Full text" }).textContent).toBe(
    "Check the reset dates.\nThen list them.",
  );
  expect(screen.getByText("Only you")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Confirm/ })).toBeTruthy();
});

it("names the role that decides after them", async () => {
  const stages = [
    { role: "requester", status: "approved", decided_by: "ana" },
    { role: "access_role", role_id: "r1", role_name: "Desk head", division_id: "credit", status: "pending" },
  ];
  vi.spyOn(api, "approval").mockResolvedValue(start({ stages, current_stage: 1 }));
  render(scopedRow([]));
  expect(await screen.findByText(/Stage 2: Desk head \(credit\)/)).toBeTruthy();
  expect(screen.getByText(/Stage 1: The person who asked/)).toBeTruthy();
  noButtons();
});

it("links to what would be copied, and only within the app", () => {
  const copy = (href: string) =>
    start({
      tool: "conclave.copy_to_room",
      summary: {
        action: "Copy to another room",
        confirm: { fields: [["Room", "Falcon"]], text: "", link: { label: "Open this calculator", href } },
      },
    });
  const { unmount } = render(scopedRow([copy("/scenarios/art_1")]));
  expect(screen.getByRole("link", { name: "Open this calculator" }).getAttribute("href")).toBe(
    "/scenarios/art_1",
  );
  unmount();
  render(scopedRow([copy("https://elsewhere.test")]));
  expect(screen.queryByRole("link")).toBeNull();
});

it("shows everybody in the room a request that is about this room", () => {
  const body = {
    approval_id: "apr_1",
    tool: "conclave.create_grid",
    action: "Set up a review grid",
    confirm: { fields: [["Title", "Lease terms"]], text: "1. Law" },
  };
  vi.spyOn(api, "approval").mockRejectedValue(new ApiError(403, "no"));
  render(
    <MessageRow
      message={{ ...message, body }}
      me="ben"
      people={[]}
      files={[]}
      approvals={[]}
      taskStatuses={{}}
    />,
  );
  expect(screen.getByText("Lease terms")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Confirm|Decline/ })).toBeNull();
});

it("says who shared an answer, and that an agent did it for them", () => {
  const shared = {
    ...message,
    kind: "agent" as const,
    author: "agent:lead",
    body: { text: "4.4x", shared_by_name: "Ana Diaz", shared_from: "their workspace", by_agent: true },
  };
  render(<MessageRow message={shared} me="ben" people={[]} files={[]} />);
  expect(screen.getByText(/Shared by Ana Diaz from their workspace, through an agent/)).toBeTruthy();
});

it("renders a removed agent-created calculator in body.artifacts without dead buttons", () => {
  const answer = {
    ...message,
    kind: "agent" as const,
    author: "agent:lead",
    body: {
      text: "Built the model.",
      artifacts: [
        {
          artifact_id: "art_removed_1",
          title: "Covenant Headroom",
          name: "covenant.scenario.json",
          kind: "scenario",
          render_mode: "scenario",
          version: 1,
          removed: true,
        },
      ],
    },
  };
  render(<MessageRow message={answer} me="ana" people={[]} files={[]} onOpenArtifact={vi.fn()} />);
  expect(screen.getByText("Covenant Headroom")).toBeTruthy();
  expect(screen.getByText("Removed from this room")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Open calculator/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /Details/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /Download/i })).toBeNull();
});
