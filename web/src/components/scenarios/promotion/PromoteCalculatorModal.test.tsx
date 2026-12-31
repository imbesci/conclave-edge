import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type LibraryCalculatorSummary } from "@/lib/calculators/library-types";
import { PromoteCalculatorModal } from "./PromoteCalculatorModal";

afterEach(() => vi.restoreAllMocks());

const calc = (over = {}) =>
  ({
    calc_id: "clc_1",
    slug: "net-irr",
    scope: "division",
    scope_label: "Credit",
    division_id: "credit",
    title: "Net IRR",
    description: "",
    when_to_use: "",
    category: "Funds",
    tags: [],
    agent_discoverable: true,
    active_version: 1,
    test_cases_count: 0,
    ...over,
  }) as unknown as LibraryCalculatorSummary;

const open = (calculator: LibraryCalculatorSummary, requestKind: "publish" | "enable_discovery") => {
  const promote = vi
    .spyOn(calculatorLibraryApi, "promote")
    .mockResolvedValue({ applied: false, request: { target_scope_label: "Credit" } } as never);
  render(
    <PromoteCalculatorModal
      calculator={calculator}
      requestKind={requestKind}
      spaces={[]}
      divisions={[{ division_id: "credit", name: "Credit" }]}
      groups={[]}
      agentsEnabled
      onClose={() => {}}
      onSubmitted={() => {}}
    />,
  );
  return promote;
};
const send = () => fireEvent.click(screen.getByRole("button", { name: /Submit for approval/ }));

it("asks for approval of the figures a calculator is required for", async () => {
  const promote = open(calc(), "enable_discovery");
  fireEvent.change(screen.getByLabelText(/Required for these figures/), {
    target: { value: "Net IRR, Covenant headroom, " },
  });
  send();
  await waitFor(() =>
    expect(promote).toHaveBeenCalledWith(
      "clc_1",
      expect.objectContaining({ desired_required_for: ["Net IRR", "Covenant headroom"] }),
    ),
  );
});

it("says nothing about them when nobody touched the field, and has none without discovery", async () => {
  const promote = open(calc({ scope: "personal" }), "publish");
  send();
  await waitFor(() => expect(promote).toHaveBeenCalled());
  expect(promote.mock.calls[0]![1]).not.toHaveProperty("desired_required_for");
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.queryByLabelText(/Required for these figures/)).toBeNull();
});
