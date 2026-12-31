import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, clearClientCaches, type InboxData, type TaskDetails } from "@/lib/api";
import type { AgentQuestion } from "@/lib/questions/question-types";
import { InboxView } from "./InboxView";

const ask = (id: string, more: Partial<AgentQuestion> = {}): AgentQuestion => ({
  question_id: id,
  task_id: `t_${id}`,
  space_id: "s1",
  space_name: "Deal",
  status: "pending",
  spec: { kind: "text", question: `Question ${id}`, why: "W", max_length: 200 },
  ...more,
});
const inbox = (...questions: AgentQuestion[]): InboxData => ({
  approvals: [],
  questions,
  alerts: [],
  finished: [],
  mentions: [],
});
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const settled = (id: string) =>
  ask(id, { status: "answered", answer_text: "The board", answered_by_name: "Ben Okafor", via: "card" });

beforeEach(() => {
  sessionStorage.clear();
  clearClientCaches();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("keeps what is typed while the inbox refreshes, and shows who answered first", async () => {
  const get = vi.spyOn(api, "inbox").mockResolvedValue(inbox(ask("a")));
  render(<InboxView onOpenSpace={() => {}} />);
  await wait(10);
  const field = screen.getByLabelText("Question a") as HTMLInputElement;
  fireEvent.change(field, { target: { value: "half" } });
  get.mockResolvedValue(inbox(ask("b"), ask("a")));
  await wait(4000);
  expect(field.isConnected && field.value).toBe("half");
  expect(screen.getAllByTestId("conclave-question-card")[0]!.contains(field)).toBe(true);

  const details = vi
    .spyOn(api, "taskDetails")
    .mockResolvedValue({ questions: [settled("a")] } as unknown as TaskDetails);
  get.mockResolvedValue(inbox(ask("b")));
  await wait(4000);
  expect(details).toHaveBeenCalledWith("t_a");
  expect(screen.getByText(/Ben Okafor answered/, { selector: "p" })).toBeTruthy();
  expect(screen.getByText("Your answer was not sent.")).toBeTruthy();
  expect(screen.getByRole("button", { name: /^Questions ?1$/ })).toBeTruthy();
});

it("shows the answer after sending it from here", async () => {
  const get = vi.spyOn(api, "inbox").mockResolvedValue(inbox(ask("a")));
  vi.spyOn(api, "answerQuestion").mockResolvedValue(settled("a"));
  render(<InboxView onOpenSpace={() => {}} />);
  await wait(10);
  fireEvent.change(screen.getByLabelText("Question a"), { target: { value: "The board" } });
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Send answer" })));
  get.mockResolvedValue(inbox());
  await wait(4000);
  expect(screen.getByText("The board")).toBeTruthy();
  expect(screen.queryByText("Your answer was not sent.")).toBeNull();
});
