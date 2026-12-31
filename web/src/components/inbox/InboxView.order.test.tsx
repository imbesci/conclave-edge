import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, ApiError, clearClientCaches, type InboxData } from "@/lib/api";
import { verificationApi } from "@/lib/verification/verification-api";
import { InboxView } from "./InboxView";

const inbox = (...ids: string[]): InboxData => ({
  approvals: ids.map((id) => ({
    approval_id: id,
    task_id: "t",
    approver: "ana",
    tool: "crm.write",
    status: "pending",
    summary: { action: id },
  })),
  alerts: [],
  finished: [],
  mentions: [],
});
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const shown = () =>
  screen.getAllByTestId("conclave-approval-card").map((c) => c.querySelector("strong")!.textContent);
const approve = () => screen.getAllByRole("button", { name: /Approve$/ }) as HTMLButtonElement[];

beforeEach(() => {
  vi.restoreAllMocks();
  clearClientCaches();
  vi.useFakeTimers();
  vi.spyOn(verificationApi, "getSendCheck").mockRejectedValue(new ApiError(404, "none"));
});
afterEach(() => vi.useRealTimers());

it("adds new requests at the end, and rests the buttons while the list moves", async () => {
  const get = vi.spyOn(api, "inbox").mockResolvedValue(inbox("First", "Second"));
  render(<InboxView onOpenSpace={() => {}} onOpenTask={() => {}} />);
  await wait(10);
  expect(shown()).toEqual(["First", "Second"]);
  expect(approve().every((b) => !b.disabled)).toBe(true);
  get.mockResolvedValue(inbox("Newest", "First", "Second"));
  await wait(4000);
  expect(shown()).toEqual(["First", "Second", "Newest"]);
  expect(screen.getByRole("status").textContent).toContain("1 new request, added at the end of the list.");
  expect(approve().every((b) => b.disabled)).toBe(true);
  await wait(1000);
  expect(approve().every((b) => !b.disabled)).toBe(true);
  get.mockResolvedValue(inbox("Newest", "Second"));
  await wait(3000);
  expect(shown()).toEqual(["Second", "Newest"]);
  expect(approve().every((b) => b.disabled)).toBe(true);
});

it("says when the inbox could not be loaded or refreshed", async () => {
  const get = vi.spyOn(api, "inbox").mockRejectedValue(new Error("down"));
  render(<InboxView onOpenSpace={() => {}} onOpenTask={() => {}} />);
  await wait(10);
  expect(screen.getByRole("alert").textContent).toContain("Could not load the inbox.");
  expect(screen.queryByText("All caught up")).toBeNull();
  get.mockResolvedValue(inbox("First"));
  await wait(4000);
  expect(screen.queryByRole("alert")).toBeNull();
  get.mockRejectedValue(new Error("down"));
  await wait(4000);
  expect(screen.getByRole("alert").textContent).toContain("This list may be out of date.");
  expect(shown()).toEqual(["First"]);
});

it("offers the room only to somebody who is in it", async () => {
  const [mine, outside] = inbox("Mine", "Outside").approvals;
  vi.spyOn(api, "inbox").mockResolvedValue({
    ...inbox(),
    approvals: [
      { ...mine!, space_id: "s1", space_name: "Harbor" },
      { ...outside!, space_id: "s2", space_name: null },
    ],
  });
  render(<InboxView onOpenSpace={() => {}} onOpenTask={() => {}} />);
  await wait(10);
  expect(shown()).toEqual(["Mine", "Outside"]);
  expect(screen.getAllByRole("button", { name: /^Open / }).map((b) => b.textContent!.trim())).toEqual([
    "Open Harbor",
  ]);
});
