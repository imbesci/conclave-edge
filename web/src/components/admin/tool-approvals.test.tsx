import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { api, type ToolApprovalEntry } from "@/lib/api";
import { AdminApprovalsTab } from "./AdminApprovalsTab";

beforeEach(() => vi.restoreAllMocks());

const SAMPLE_ROWS: ToolApprovalEntry[] = [
  {
    tool: "conclave.list_rooms",
    server_id: "conclave",
    server_label: "Across rooms",
    label: "List accessible rooms",
    default_mode: "none",
    effective_mode: "none",
    overridden: false,
    override_mode: null,
    updated_by: null,
    reason: "",
    updated_at: null,
    can_toggle: true,
  },
  {
    tool: "monitors.delete",
    server_id: "monitors",
    server_label: "Monitors",
    label: "Delete",
    default_mode: "required",
    effective_mode: "required",
    overridden: false,
    override_mode: null,
    updated_by: null,
    reason: "",
    updated_at: null,
    can_toggle: true,
  },
];

it("lets an admin promote a no-approval tool, unpromote an approval tool, and reset back to default", async () => {
  vi.spyOn(api, "approvalRoles").mockResolvedValue([]);
  vi.spyOn(api, "groupNames").mockResolvedValue([]);
  vi.spyOn(api, "toolCatalog").mockResolvedValue([]);
  vi.spyOn(api, "toolApprovals").mockResolvedValue(SAMPLE_ROWS);

  const setSpy = vi.spyOn(api, "setToolApproval").mockImplementation(async (tool, mode, reason = "") => {
    const base = SAMPLE_ROWS.find((r) => r.tool === tool)!;
    return {
      ...base,
      effective_mode: mode,
      overridden: mode !== base.default_mode,
      override_mode: mode,
      updated_by: "admin_1",
      reason,
      updated_at: "2026-12-30T10:00:00Z",
    };
  });
  const resetSpy = vi.spyOn(api, "resetToolApproval").mockImplementation(async (tool) => {
    const base = SAMPLE_ROWS.find((r) => r.tool === tool)!;
    return { ...base, effective_mode: base.default_mode, overridden: false, override_mode: null };
  });

  render(
    <AdminApprovalsTab
      policies={[]}
      divisions={[]}
      spaces={[]}
      isPlatform
      isCompliance={false}
      adminDivisions={[]}
      onChanged={() => undefined}
    />,
  );

  // Switch to the Tool Approval Modes view
  fireEvent.click(screen.getByTestId("tab-tool-approval-modes"));
  await screen.findByTestId("tool-approval-row-conclave.list_rooms");
  expect(screen.getByTestId("tool-approval-row-monitors.delete")).toBeTruthy();

  // Promote conclave.list_rooms from "none" -> "required" (Temporal approval)
  fireEvent.click(screen.getByTestId("tool-approval-toggle-conclave.list_rooms"));
  await waitFor(() => expect(setSpy).toHaveBeenCalledWith("conclave.list_rooms", "required", expect.any(String)));
  expect(await screen.findByTestId("tool-approval-reset-conclave.list_rooms")).toBeTruthy();

  // Unpromote monitors.delete from "required" -> "none" (auto-run)
  fireEvent.click(screen.getByTestId("tool-approval-toggle-monitors.delete"));
  await waitFor(() => expect(setSpy).toHaveBeenCalledWith("monitors.delete", "none", expect.any(String)));
  expect(await screen.findByTestId("tool-approval-reset-monitors.delete")).toBeTruthy();

  // Reset monitors.delete back to built-in default ("required")
  fireEvent.click(screen.getByTestId("tool-approval-reset-monitors.delete"));
  await waitFor(() => expect(resetSpy).toHaveBeenCalledWith("monitors.delete"));
  await waitFor(() => expect(screen.queryByTestId("tool-approval-reset-monitors.delete")).toBeNull());
});
