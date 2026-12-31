import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { api, clearClientCaches, getCachedCompliance, type Person } from "@/lib/api";
import { ComplianceView } from "./ComplianceView";

beforeEach(() => {
  vi.restoreAllMocks();
  clearClientCaches();
});

it("says that requests could not be loaded instead of showing an empty queue", async () => {
  const crossings = vi.spyOn(api, "wallCrossings").mockRejectedValue(new Error("down"));
  vi.spyOn(api, "releases").mockResolvedValue([]);
  vi.spyOn(api, "auditExports").mockResolvedValue([]);
  vi.spyOn(api, "barrierConflicts").mockResolvedValue([]);
  await act(
    async () =>
      void render(
        <ComplianceView
          me={{ principal_id: "chloe", display_name: "Chloe", is_compliance: true } as Person}
        />,
      ),
  );
  expect(screen.getByRole("alert").textContent).toContain("Could not load wall-crossings.");
  expect(screen.queryByText("No wall-crossing requests")).toBeNull();
  expect(getCachedCompliance()).toBeUndefined();

  crossings.mockResolvedValue([]);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: /Retry/ })));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("No wall-crossing requests")).toBeTruthy();
});
