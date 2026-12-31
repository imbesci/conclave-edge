import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError, type Message } from "@/lib/api";
import { SpaceContext } from "@/lib/rooms/space-context";
import { verificationApi } from "@/lib/verification/verification-api";
import { MemoMessageRow } from "./MessageFeedList";

beforeEach(
  () => void vi.spyOn(verificationApi, "getSendCheck").mockRejectedValue(new ApiError(404, "not found")),
);
afterEach(() => vi.restoreAllMocks());

const run = (n: number, over = {}) => ({
  run_id: `calc_a${n}`,
  source: "library",
  title: "Fund Net IRR",
  version: 3,
  calc_id: "clc_1",
  slug: "fund-net-irr",
  inputs: [
    { name: "gross", label: "Gross IRR", text: "16.2%" },
    { name: "fee", label: "Fee drag", text: "2%", example: true },
  ],
  results: [{ name: "net_irr", label: "Net IRR", text: `14.${n}%` }],
  ...over,
});
const show = (body: Record<string, unknown>) => {
  const message = {
    message_id: "m",
    epoch: 1,
    author: "agent:lead",
    kind: "agent",
    task_id: "t",
    thread_root_id: null,
    created_at: "2026-12-01T10:00:00Z",
    body,
  } as unknown as Message;
  render(
    <SpaceContext value={{ spaceId: "s1", me: "ana" }}>
      <MemoMessageRow
        message={message}
        me="ana"
        people={[]}
        files={[]}
        approvals={[]}
        taskStatuses={{ t: "done" }}
      />
    </SpaceContext>,
  );
};

it("marks the figure, and opens the calculator's version, inputs and results from it", () => {
  show({ text: "Net IRR is 14.1% `calc_a1`.", calculations: [run(1)] });
  expect(document.body.textContent).not.toContain("calc_a1");
  fireEvent.click(screen.getByRole("button", { name: /Calculation 1: Fund Net IRR v3/ }));
  const box = within(screen.getByTestId("calculation-dialog"));
  for (const text of ["Version 3", "Gross IRR", "16.2%", "14.1%", "Example value"])
    expect(box.getByText(text)).toBeTruthy();
});

it("lists the runs under the answer even when the agent pointed at none", () => {
  show({
    text: "Net IRR is 14.1%.",
    calculations: [run(1), run(2, { case: "Down" }), run(3), run(4)],
    calculations_more: 2,
  });
  const strip = within(screen.getByTestId("answer-calculations"));
  expect(strip.getAllByRole("button")).toHaveLength(4);
  expect(strip.getByText("Fund Net IRR v3 · Down")).toBeTruthy();
  fireEvent.click(strip.getByText("+1 calculation"));
  expect(strip.getAllByRole("button")).toHaveLength(4);
  expect(strip.getByText("and 2 more")).toBeTruthy();
  expect(screen.queryByTestId("house-figures")).toBeNull();
});

it("says which required figure the house calculator doesn't back", () => {
  show({
    text: "Net IRR is 14.2%.",
    house_figures: [
      { figure: "Net IRR", status: "not_run", stated: "14.2%", title: "Fund Net IRR" },
      { figure: "DSCR", status: "mismatch", stated: "1.35x" },
    ],
  });
  const text = screen.getByTestId("house-figures").textContent;
  expect(text).toContain("Net IRR (14.2%): Not worked out with the house calculator · Fund Net IRR");
  expect(text).toContain("DSCR (1.35x): Doesn't match the house calculator's result");
});

it("copes with a body that holds something else", () => {
  show({ text: "Hello.", calculations: [null, "x", { run_id: 4 }], house_figures: "no" });
  expect(screen.queryByTestId("answer-calculations")).toBeNull();
  expect(screen.queryByTestId("house-figures")).toBeNull();
});
