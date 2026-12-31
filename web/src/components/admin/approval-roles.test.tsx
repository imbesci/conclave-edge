import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { api, type Division } from "@/lib/api";
import { AdminApprovalsTab } from "./AdminApprovalsTab";

beforeEach(() => vi.restoreAllMocks());

it("lets an admin send an approval on to a role, and says when nobody holds it", async () => {
  vi.spyOn(api, "approvalRoles").mockResolvedValue([
    { role_id: "r1", name: "Desk head", holders: { credit: 2 } },
    { role_id: "r2", name: "Partner", holders: { equities: 1 } },
  ]);
  const save = vi.spyOn(api, "saveApprovalPolicy").mockResolvedValue({} as never);
  render(
    <AdminApprovalsTab
      policies={[]}
      divisions={[{ division_id: "credit", display_name: "Credit" } as Division]}
      spaces={[]}
      isPlatform={false}
      isCompliance={false}
      adminDivisions={["credit"]}
      onChanged={() => undefined}
    />,
  );
  fireEvent.click(screen.getAllByRole("button", { name: /New|Add|Create/ })[0]!);
  fireEvent.change(await screen.findByDisplayValue("A division admin"), { target: { value: "access_role" } });
  fireEvent.change(screen.getByLabelText("Role that approves"), { target: { value: "r2" } });
  expect(screen.getByText(/Nobody holds this role there yet/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Role that approves"), { target: { value: "r1" } });
  expect(screen.queryByText(/Nobody holds this role there yet/)).toBeNull();
  expect(screen.getByText(/always confirms first/)).toBeTruthy();
  const form = document.querySelector("form")!;
  fireEvent.change(form.querySelector("input[required]")!, { target: { value: "Senior sign-off" } });
  fireEvent.submit(form);
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0]![0]).toMatchObject({
    division_id: "credit",
    stages: [{ role: "access_role", role_id: "r1" }],
  });
});

it("forgets where a role was to be held when the rule becomes a division's, which doesn't show it", async () => {
  vi.spyOn(api, "approvalRoles").mockResolvedValue([
    { role_id: "r1", name: "Desk head", holders: { credit: 2, equities: 1 } },
  ]);
  const save = vi.spyOn(api, "saveApprovalPolicy").mockResolvedValue({} as never);
  const divisions = [
    { division_id: "credit", display_name: "Credit" },
    { division_id: "equities", display_name: "Equities" },
  ] as Division[];
  render(
    <AdminApprovalsTab
      policies={[]}
      divisions={divisions}
      spaces={[]}
      isPlatform
      isCompliance={false}
      adminDivisions={["credit"]}
      onChanged={() => undefined}
    />,
  );
  fireEvent.click(screen.getAllByRole("button", { name: /New|Add|Create/ })[0]!);
  await waitFor(() => expect(document.querySelector("form")).toBeTruthy());
  const form = document.querySelector("form")!;
  const pick = (value: string) =>
    [...form.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === value))!;
  fireEvent.change(pick("platform"), { target: { value: "platform" } });
  fireEvent.change(pick("access_role"), { target: { value: "access_role" } });
  fireEvent.change(screen.getByLabelText("Role that approves"), { target: { value: "r1" } });
  fireEvent.change(screen.getByLabelText("Division of the role"), { target: { value: "equities" } });
  fireEvent.change(pick("platform"), { target: { value: "division" } });
  expect(screen.queryByLabelText("Division of the role")).toBeNull();
  fireEvent.change(form.querySelector("input[required]")!, { target: { value: "Senior sign-off" } });
  fireEvent.submit(form);
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0]![0].stages).toEqual([{ role: "access_role", role_id: "r1" }]);
});
