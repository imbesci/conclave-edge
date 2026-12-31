import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  adminParts,
  can,
  canSomewhere,
  divisionsFrom,
  rolesApi,
  seesAdmin,
  spendApi,
  type AccessRoles,
  type Spend,
} from "@/lib/account/access";
import { api, type Person, type PlatformConfig } from "@/lib/api";
import { AdminRolesTab } from "./AdminRolesTab";
import { AdminSpendTab } from "../spend/AdminSpendTab";
import { AdminView } from "../home/AdminView";

beforeEach(() => vi.restoreAllMocks());

const settle = () => act(async () => void (await Promise.resolve()));

it("tells the whole firm from one division", () => {
  const me = {
    permissions: [
      { permission: "spend.view", scopes: ["credit"] },
      { permission: "skills.manage", scopes: ["*"] },
    ],
  } as unknown as Person;
  const all = [{ division_id: "credit" }, { division_id: "equities" }];
  expect(can(me, "spend.view")).toBe(false);
  expect(canSomewhere(me, "spend.view")).toBe(true);
  expect(divisionsFrom(all, me, "spend.view")).toEqual(["credit"]);
  expect(divisionsFrom(all, me, "skills.manage")).toEqual(["credit", "equities"]);
  expect(canSomewhere(null, "spend.view")).toBe(false);
});

it("lets people tick only what they hold, and saves the role", async () => {
  const roles: AccessRoles = {
    catalog: [
      { id: "spend.view", group: "Spend", name: "See spend", detail: "", per_division: true },
      { id: "keys.manage", group: "Platform", name: "Manage model keys", detail: "", per_division: false },
    ],
    held: ["spend.view"],
    can_create: true,
    roles: [
      {
        role_id: "platform_admin",
        name: "Platform admin",
        description: "",
        permissions: ["keys.manage"],
        built_in: true,
        members: [],
        can_give: false,
        can_edit: false,
        firm_only: true,
      },
    ],
  };
  vi.spyOn(rolesApi, "all").mockResolvedValue(roles);
  const create = vi.spyOn(rolesApi, "create").mockResolvedValue({ role_id: "r1" });
  render(<AdminRolesTab me="ana" divisions={[]} />);
  await settle();
  const box = (name: string) => screen.getByRole("checkbox", { name: new RegExp(name) }) as HTMLInputElement;
  expect(box("Manage model keys").checked).toBe(true);
  expect(box("Manage model keys").disabled).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "New role" }));
  await settle();
  expect(box("Manage model keys").disabled).toBe(true);
  const save = screen.getByRole("button", { name: "Make role" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Role name"), { target: { value: " Cost watcher " } });
  fireEvent.click(box("See spend"));
  await act(async () => void fireEvent.click(save));
  expect(create).toHaveBeenCalledWith({ name: "Cost watcher", description: "", permissions: ["spend.view"] });
});

it("shows how much of a cap is used, and removes it when it is emptied", async () => {
  const spend: Spend = {
    month: new Date().toISOString().slice(0, 7),
    whole_firm: true,
    usd: 90,
    runs: 1,
    last_month_usd: 0,
    days: [],
    divisions: [{ id: null, name: "Chats and private rooms", usd: 90, runs: 1 }],
    people: [],
    models: [],
    caps: { "*": 100 },
    all_divisions: [{ id: "credit", name: "Credit" }],
    can_set_caps: true,
  };
  vi.spyOn(spendApi, "month").mockResolvedValue(spend);
  const setCap = vi.spyOn(spendApi, "setCap").mockResolvedValue({});
  render(<AdminSpendTab />);
  await settle();
  expect(screen.getByText(/90% of a cap of \$100 a month/)).toBeTruthy();
  expect(
    within(screen.getByText("Credit").closest(".list-row") as HTMLElement).getByText("$0.00"),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Change the cap for the firm" }));
  const box = screen.getByLabelText(/Monthly cap for the firm/);
  fireEvent.change(box, { target: { value: "" } });
  await act(async () => void fireEvent.submit(box.closest("form")!));
  expect(setCap).toHaveBeenCalledWith("*", null);
});

it("offers Admin only to people it has something for", () => {
  const holding = (permission: string, ...scopes: string[]) =>
    ({ permissions: [{ permission, scopes }] }) as unknown as Person;
  const open = (me: Person) =>
    Object.entries(adminParts(me))
      .filter(([, on]) => on)
      .map(([part]) => part);
  expect(seesAdmin(null)).toBe(false);
  expect(seesAdmin(holding("skills.manage", "*"))).toBe(false);
  expect(open(holding("spend.manage", "*"))).toEqual(["spend"]);
  expect(open(holding("spend.view", "credit"))).toEqual(["spend"]);
  expect(open(holding("spaces.manage", "credit"))).toEqual(["divisions"]);
  expect(open(holding("roles.manage", "*"))).toEqual(["roles"]);
  expect(open(holding("models.manage", "*"))).toEqual(expect.arrayContaining(["platform", "quality"]));
});

it("opens the platform settings for a role that may only manage models, with the lists editable", async () => {
  const me = {
    principal_id: "ben",
    permissions: [{ permission: "models.manage", scopes: ["*"] }],
  } as unknown as Person;
  for (const list of [
    "approvalPolicies",
    "playbooks",
    "schedules",
    "divisions",
    "platformConfigHistory",
    "connectors",
    "channelBindings",
    "adminDivisionSpaces",
    "agentModes",
  ] as const)
    vi.spyOn(api, list).mockResolvedValue([] as never);
  vi.spyOn(api, "models").mockResolvedValue({
    provider: "openrouter",
    default_model: "lab/one",
    specialist_model: "lab/one",
    models: [],
  });
  vi.spyOn(api, "platformConfig").mockResolvedValue({
    version: 3,
    model_provider: "openrouter",
    lead_model: "lab/one",
    specialist_model: "",
    model_pools: { openrouter: [{ id: "lab/one", name: "One", note: "" }], bedrock: [] },
  } as unknown as PlatformConfig);
  render(<AdminView me={me} spaces={[]} initialTab="platform" onSpacesChanged={() => {}} />);
  const change = await screen.findByRole("button", { name: "Change models people can pick" });
  expect((screen.getByLabelText("Provider") as HTMLSelectElement).disabled).toBe(false);
  expect((screen.getByLabelText("Stop everything agents send out") as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(change);
  fireEvent.click(screen.getByRole("button", { name: /^Edit / }));
  expect((screen.getByLabelText("Friendly name of lab/one") as HTMLInputElement).disabled).toBe(false);
});
