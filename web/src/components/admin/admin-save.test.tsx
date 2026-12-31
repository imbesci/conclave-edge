import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { rebaseForm } from "@/lib/interface/form-merge";
import { notificationsApi } from "@/lib/notifications/notifications-api";
import {
  api,
  type ApprovalPolicy,
  type ChannelBinding,
  type Space,
  type ConnectorConfig,
  type Division,
  type DivisionChoices,
  type PlatformConfig,
} from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { sourcesApi } from "@/lib/files/file-sources";
import type { CatalogServer } from "@/lib/agents/tool-choice";
import { AdminApprovalsTab } from "./approvals/AdminApprovalsTab";
import { AdminBridgesTab } from "./bridges/AdminBridgesTab";
import { channelIdFrom } from "./bridges/BridgeEditorModal";
import { AdminConnectorsTab } from "./connectors/AdminConnectorsTab";
import { AdminDivisionsTab } from "./divisions/AdminDivisionsTab";
import { AdminPlatformTab } from "./platform/AdminPlatformTab";

vi.mock("@/lib/interface/confirm", () => ({ confirmDialog: vi.fn() }));

const CATALOG: CatalogServer[] = [
  {
    server_id: "docs",
    label: "Research library",
    about: "Reports",
    built_in: true,
    tools: [
      { name: "docs.search", label: "Search documents" },
      { name: "docs.read", label: "Read a document" },
    ],
  },
  {
    server_id: "crm",
    label: "Client notes",
    about: "",
    built_in: true,
    tools: [{ name: "crm.search", label: "Search notes" }],
  },
  {
    server_id: "artifacts",
    label: "Documents agents make",
    about: "",
    built_in: true,
    tools: [{ name: "artifacts.read", label: "Read" }],
  },
];

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "toolCatalog").mockResolvedValue(CATALOG);
  vi.mocked(confirmDialog).mockResolvedValue(true);
  vi.spyOn(api, "models").mockResolvedValue({
    provider: "openrouter",
    default_model: "",
    specialist_model: "",
    models: [],
  });
});

describe("saving platform settings", () => {
  const config = (more: Partial<PlatformConfig> = {}): PlatformConfig => ({
    version: 7,
    model_provider: "openrouter",
    lead_model: "vendor/one",
    specialist_model: "",
    default_label_mode: "per_person",
    max_task_runtime_seconds: 300,
    max_concurrent_tasks_per_room: 3,
    actions_frozen: false,
    disabled_servers: [],
    disabled_tools: [],
    export_deny_regex: "",
    verification_floor: "off",
    model_pools: {
      openrouter: [
        { id: "vendor/one", name: "One", note: "Steady." },
        { id: "vendor/two", name: "Two", note: "Quick." },
      ],
      bedrock: [{ id: "bed.rock-v1:0", name: "Rock", note: "" }],
    },
    ...more,
  });
  const tab = (platform: PlatformConfig) => (
    <AdminPlatformTab
      platform={platform}
      platformHistory={[]}
      connectors={[]}
      may={{ models: true, safety: true, relax: true, keys: true }}
      onChanged={() => {}}
    />
  );
  const lead = () => screen.getByLabelText("Main model") as HTMLSelectElement;
  const freeze = () => screen.getByLabelText("Stop everything agents send out") as HTMLInputElement;
  const saveButton = () => screen.queryByRole("button", { name: "Save changes" });
  const save = () => act(async () => void fireEvent.click(saveButton()!));

  it("sends only what this person changed", async () => {
    vi.spyOn(api, "platformConfig").mockResolvedValue(config());
    const update = vi
      .spyOn(api, "updatePlatformConfig")
      .mockResolvedValue(config({ version: 8, lead_model: "vendor/two" }));
    render(tab(config()));
    expect(saveButton()).toBeNull();
    fireEvent.change(lead(), { target: { value: "vendor/two" } });
    expect(screen.getByRole("region", { name: "Unsaved changes" }).textContent).toContain("main model");
    await save();
    expect(update.mock.calls).toEqual([
      [{ lead_model: "vendor/two", base_version: 7, reason: "Changed main model" }],
    ]);
    expect(saveButton()).toBeNull();
  });

  it("never undoes another admin's freeze: it is shown first, with this person's edit kept", async () => {
    vi.spyOn(api, "platformConfig").mockResolvedValue(config({ version: 8, actions_frozen: true }));
    const update = vi
      .spyOn(api, "updatePlatformConfig")
      .mockResolvedValue(config({ version: 9, actions_frozen: true, lead_model: "vendor/two" }));
    render(tab(config()));
    fireEvent.change(lead(), { target: { value: "vendor/two" } });
    await save();
    expect(update).not.toHaveBeenCalled();
    expect(freeze().checked).toBe(true);
    expect(lead().value).toBe("vendor/two");
    expect(screen.getByRole("status").textContent).toContain("Someone else changed these settings");
    await save();
    expect(update.mock.calls[0]![0]).toEqual({
      lead_model: "vendor/two",
      base_version: 8,
      reason: "Changed main model",
    });
  });

  it("keeps unsaved edits when the page loads the settings again", () => {
    const { rerender } = render(tab(config()));
    fireEvent.change(lead(), { target: { value: "vendor/two" } });
    rerender(tab(config()));
    expect(lead().value).toBe("vendor/two");
    rerender(tab(config({ version: 8, export_deny_regex: "SSN" })));
    expect(lead().value).toBe("vendor/two");
    expect(screen.getByText("your own pattern")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(lead().value).toBe("vendor/one");
  });

  it("offers numbers from a list and keeps one that was set another way", async () => {
    render(tab(config({ max_task_runtime_seconds: 450 })));
    const runtime = screen.getByLabelText("Longest run") as HTMLSelectElement;
    expect(runtime.selectedOptions[0]!.textContent).toBe("450 seconds");
    fireEvent.change(runtime, { target: { value: "900" } });
    expect(await saved(config({ max_task_runtime_seconds: 450 }))).toMatchObject({
      max_task_runtime_seconds: 900,
    });
  });

  it("turns off a whole tool source, one tool, and a part of Conclave itself", async () => {
    render(tab(config()));
    await act(async () => {});
    click("Change tools agents can use");
    fireEvent.click(screen.getByRole("checkbox", { name: "Client notes" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Documents agents make" }));
    fireEvent.click(screen.getByRole("button", { name: /Research library/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Read a document" }));
    click("Done");
    expect(
      screen.getByText("Everything except Research library (1 of 2), Client notes, Documents agents make"),
    ).toBeTruthy();
    expect(await saved()).toMatchObject({
      disabled_servers: ["crm"],
      disabled_tools: ["artifacts.*", "docs.read"],
    });
  });

  it("builds the export check from things to tick, and tries it out", async () => {
    render(tab(config({ export_deny_regex: "Project Orion" })));
    click("Change text that stops an export");
    fireEvent.click(screen.getByRole("checkbox", { name: /Social Security/ }));
    fill("Try it", "my number is 123-45-6789");
    expect(screen.getByRole("status").textContent).toBe("This would be stopped.");
    fill("Try it", "nothing here");
    expect(screen.getByRole("status").textContent).toBe("This would go through.");
    click("Done");
    expect((await saved(config({ export_deny_regex: "Project Orion" }))).export_deny_regex).toBe(
      String.raw`\b\d{3}-\d{2}-\d{4}\b|Project Orion`,
    );
  });

  const saved = async (from: PlatformConfig = config()) => {
    vi.spyOn(api, "platformConfig").mockResolvedValue(from);
    const update = vi.spyOn(api, "updatePlatformConfig").mockResolvedValue({ ...from, version: 8 });
    await save();
    return update.mock.calls[0]?.[0];
  };
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const fill = (label: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const openModels = () => click("Change models people can pick");
  const startAdding = () => click("Add a model");
  const fillNew = (label: string, value: string) =>
    fireEvent.change(within(screen.getByRole("group", { name: "Add a model" })).getByLabelText(label), {
      target: { value },
    });
  const options = (label: string | RegExp) =>
    [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.value);

  it("edits, adds, reorders and removes models, and sends only the list that changed", async () => {
    render(tab(config()));
    openModels();
    click("Edit One");
    fill("Friendly name of vendor/one", "Uno");
    click("Edit Two");
    fill("Description of vendor/two", "Fast and cheap.");
    startAdding();
    fillNew("Model ID", "vendor/three");
    fillNew("Friendly name", "Three");
    click("Add model");
    click("Move Three up");
    click("Done");
    expect((await saved()).model_pools).toEqual({
      openrouter: [
        { id: "vendor/one", name: "Uno", note: "Steady." },
        { id: "vendor/three", name: "Three", note: "" },
        { id: "vendor/two", name: "Two", note: "Fast and cheap." },
      ],
    });
  });

  it("counts a new order alone as a change", async () => {
    render(tab(config()));
    openModels();
    click("Move Two up");
    click("Done");
    expect((await saved()).model_pools.openrouter.map((m: { id: string }) => m.id)).toEqual([
      "vendor/two",
      "vendor/one",
    ]);
  });

  it("picks defaults only from the provider's list, and keeps a default in it", async () => {
    render(tab(config()));
    expect(options("Main model")).toEqual(["vendor/one", "vendor/two"]);
    expect(options("Helper model")).toEqual(["", "vendor/one", "vendor/two"]);
    openModels();
    const remove = (name: string) =>
      screen.getByRole("button", { name: `Remove ${name}` }) as HTMLButtonElement;
    expect([remove("One").disabled, remove("Two").disabled]).toEqual([true, false]);
    click("Done");
    fill("Main model", "vendor/two");
    openModels();
    click("Remove One");
    click("Done");
    expect(options("Main model")).toEqual(["vendor/two"]);
    expect(await saved()).toMatchObject({
      lead_model: "vendor/two",
      model_pools: { openrouter: [{ id: "vendor/two" }] },
    });
  });

  it("marks an enabled model that can't run here, and asks again after a save", async () => {
    const models = (unavailable: string[]) =>
      vi.spyOn(api, "models").mockResolvedValue({
        provider: "bedrock",
        default_model: "",
        specialist_model: "",
        models: [],
        unavailable,
      });
    const bedrock = { model_provider: "bedrock", lead_model: "bed.rock-v1:0" } as const;
    models(["bed.rock-v1:0"]);
    const { rerender } = render(tab(config(bedrock)));
    openModels();
    expect(await screen.findByText("Can't run here")).toBeTruthy();
    models([]);
    await act(async () => rerender(tab(config({ ...bedrock, version: 8 }))));
    expect(screen.queryByText("Can't run here")).toBeNull();
  });

  it("says when it has no price for an enabled model", async () => {
    vi.spyOn(api, "models").mockResolvedValue({
      provider: "bedrock",
      default_model: "",
      specialist_model: "",
      models: [],
      unavailable: [],
      unpriced: ["bed.rock-v1:0"],
    });
    render(tab(config({ model_provider: "bedrock", lead_model: "bed.rock-v1:0" })));
    openModels();
    expect(await screen.findByText("Price unknown")).toBeTruthy();
    expect(screen.getByText(/spend is counted at a high rate/)).toBeTruthy();
    expect(screen.queryByText("Can't run here")).toBeNull();
  });

  it("takes Bedrock ARNs, says what is wrong with one, and asks for what an ARN doesn't tell", async () => {
    const arn = "arn:aws:bedrock:us-east-1:123456789012:";
    const app = `${arn}application-inference-profile/a1b2c3d4e5f6`;
    const gov =
      "arn:aws-us-gov:bedrock:us-gov-west-1::foundation-model/anthropic.claude-sonnet-4-5-20250929-v1:0";
    render(tab(config({ model_provider: "bedrock", lead_model: "bed.rock-v1:0" })));
    openModels();
    startAdding();
    const refused = (id: string) => {
      fillNew("Model ID or ARN", id);
      click("Add model");
      return screen.getByRole("alert").textContent;
    };
    expect(refused("vendor/one")).toContain("Bedrock model ID");
    expect(refused(`${arn}application-inference-profile/`)).toContain("isn't complete");
    expect(refused(`${arn}imported-model/a1b2c3d4e5f6`)).toContain("can't call this kind");
    expect(refused(gov)).toContain("friendly name");
    expect(screen.queryByLabelText("Base model ID")).toBeNull();
    fillNew("Friendly name", "Gov Sonnet");
    click("Add model");
    startAdding();
    fillNew("Model ID or ARN", app);
    fillNew("Friendly name", "Team Sonnet");
    fillNew("Description", "All-rounder.");
    click("Add model");
    expect(screen.getByRole("alert").textContent).toContain("doesn't say which model it runs");
    fillNew("Base model ID", "claude");
    click("Add model");
    expect(screen.getByRole("alert").textContent).toContain("base model as a model ID");
    fillNew("Base model ID", "anthropic.claude-sonnet-4-6");
    click("Add model");
    click("Done");
    expect(
      (await saved(config({ model_provider: "bedrock", lead_model: "bed.rock-v1:0" }))).model_pools,
    ).toEqual({
      bedrock: [
        { id: "bed.rock-v1:0", name: "Rock", note: "" },
        { id: gov, name: "Gov Sonnet", note: "" },
        { id: app, name: "Team Sonnet", note: "All-rounder.", base_model: "anthropic.claude-sonnet-4-6" },
      ],
    });
  });

  it("moves the defaults over when the provider changes", async () => {
    render(tab(config({ specialist_model: "vendor/two" })));
    fill("Provider", "bedrock");
    expect(lead().value).toBe("bed.rock-v1:0");
    expect(options("Main model")).toEqual(["bed.rock-v1:0"]);
    fill("Provider", "openrouter");
    expect(lead().value).toBe("vendor/one");
    expect((screen.getByLabelText("Helper model") as HTMLSelectElement).value).toBe("vendor/two");
  });

  it("stops at 10 models and refuses a bad or repeated ID", () => {
    render(tab(config()));
    openModels();
    startAdding();
    fillNew("Model ID", "vendor/one");
    click("Add model");
    expect(screen.getByRole("alert").textContent).toContain("already in the list");
    fillNew("Model ID", "no-slash");
    click("Add model");
    expect(screen.getByRole("alert").textContent).toContain("provider/model-name");
    for (let i = 3; i <= 10; i++) {
      if (i > 3) startAdding();
      fillNew("Model ID", `vendor/m${i}`);
      click("Add model");
    }
    expect(screen.getByText("10 of 10")).toBeTruthy();
    expect(screen.queryByLabelText("Model ID")).toBeNull();
  });

  it("saves the helper limits and thinking levels", async () => {
    render(tab(config()));
    fill("Steps a helper may take", "20");
    fill("Helpers at once in a run", "5");
    fill("Main model’s thinking", "high");
    fill("Helper model’s thinking", "low");
    expect(await saved()).toMatchObject({
      max_subagent_turns: 20,
      max_concurrent_subagents: 5,
      lead_thinking_level: "high",
      subagent_thinking_level: "low",
    });
  });

  it("saves and clears per-role system prompts sending only the changed role", async () => {
    vi.spyOn(api, "platformConfig").mockResolvedValue(
      config({ system_prompts: { reviewer: "Check sources." } }),
    );
    const update = vi
      .spyOn(api, "updatePlatformConfig")
      .mockResolvedValue(
        config({ version: 8, system_prompts: { lead: "Be crisp.", reviewer: "Check sources." } }),
      );
    render(tab(config({ system_prompts: { reviewer: "Check sources." } })));
    const openOwn = () => {
      click("Change instructions for every chat");
      return screen.getByLabelText(/Your own instructions/) as HTMLTextAreaElement;
    };
    const box = openOwn();
    expect(box.value).toBe("");
    fireEvent.change(box, { target: { value: "Be crisp." } });
    click("Done");
    await save();
    expect(update.mock.calls).toEqual([
      [
        {
          system_prompts: { lead: "Be crisp." },
          base_version: 7,
          reason: "Changed instructions for every chat",
        },
      ],
    ]);

    vi.spyOn(api, "platformConfig").mockResolvedValue(
      config({ version: 8, system_prompts: { lead: "Be crisp.", reviewer: "Check sources." } }),
    );
    update.mockResolvedValueOnce(config({ version: 9, system_prompts: { reviewer: "Check sources." } }));
    openOwn();
    click("Clear");
    click("Done");
    await save();
    expect(update.mock.calls[1]).toEqual([
      { system_prompts: { lead: "" }, base_version: 8, reason: "Changed instructions for every chat" },
    ]);
  });
});

describe("saving a division", () => {
  const division = (more: Partial<Division> = {}): Division => ({
    division_id: "credit",
    display_name: "Credit",
    group_ids: ["g-credit"],
    enabled_tools: [],
    label_mode: "per_person",
    token_budget_per_task: 1000000,
    max_concurrent_tasks_per_room: 3,
    allow_cross_division_rooms: true,
    ...more,
  });

  const choices: DivisionChoices = {
    groups: [
      {
        group_id: "g-credit",
        display_name: "Credit",
        people: 12,
        also_in: [],
        known: true,
        rooms: ["Credit desk"],
      },
      {
        group_id: "g-md",
        display_name: "Credit MDs",
        people: 1,
        also_in: ["Equities"],
        known: true,
        rooms: [],
      },
    ],
    barriers: [],
  };
  const open = async (d: Division, more: Partial<React.ComponentProps<typeof AdminDivisionsTab>> = {}) => {
    vi.spyOn(api, "divisions").mockResolvedValue([d]);
    vi.spyOn(api, "divisionChoices").mockResolvedValue(choices);
    const patch = vi.spyOn(api, "patchDivision").mockResolvedValue(d);
    render(
      <AdminDivisionsTab
        divisions={[d]}
        divisionSpaces={[]}
        settingsIn={["credit"]}
        spacesIn={["credit"]}
        manageIn={["credit"]}
        mayRelax={false}
        onChanged={() => {}}
        {...more}
      />,
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /Edit division/ })));
    return patch;
  };
  const save = () => act(async () => void fireEvent.submit(document.getElementById("div-edit-form")!));
  const box = (name: string | RegExp) => screen.getByRole("checkbox", { name }) as HTMLInputElement;

  it("sends only the changes, and shows another admin's change first", async () => {
    const patch = await open(division());
    const list = vi.spyOn(api, "divisions").mockResolvedValue([division({ label_mode: "strict" })]);
    await save();
    expect(list).not.toHaveBeenCalled();
    const budget = screen.getByLabelText("Most one run may use") as HTMLSelectElement;
    fireEvent.change(budget, { target: { value: "500000" } });
    await save();
    expect(patch).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/What agents may read/) as HTMLSelectElement).value).toBe("strict");
    expect(budget.value).toBe("500000");
    await save();
    expect(patch).toHaveBeenCalledWith("credit", { token_budget_per_task: 500000 });
  });

  it("picks groups from the directory, and keeps one a room relies on", async () => {
    const patch = await open(division());
    expect(box(/^Credit12 people · lets people into Credit desk/).disabled).toBe(true);
    fireEvent.click(box(/^Credit MDs/));
    await save();
    expect(patch).toHaveBeenCalledWith("credit", { group_ids: ["g-credit", "g-md"] });
  });

  it("picks tools by ticking them, and never saves an empty list as every tool", async () => {
    const patch = await open(division());
    const bad = vi.spyOn(toast, "error");
    expect(screen.queryByTestId("tool-picker")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Only the ones I tick" }));
    expect(["Client notes", "Research library", "Documents agents make"].map((n) => box(n).checked)).toEqual([
      true,
      true,
      true,
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Untick all" }));
    await save();
    expect(bad).toHaveBeenCalledWith("Tick at least one tool, or allow all of them.");
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(box("Client notes"));
    fireEvent.click(screen.getByRole("button", { name: /Research library/ }));
    fireEvent.click(box("Search documents"));
    await save();
    expect(patch).toHaveBeenCalledWith("credit", { enabled_tools: ["crm.*", "docs.search"] });
  });

  it("lets somebody who may only tighten take tools away, not add them", async () => {
    const patch = await open(division({ enabled_tools: ["docs.*"] }), { manageIn: [] });
    expect((screen.getByRole("radio", { name: /All tools/ }) as HTMLInputElement).disabled).toBe(true);
    expect(box("Client notes").disabled).toBe(true);
    expect(box(/^Credit MDs/).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Research library/ }));
    fireEvent.click(box("Read a document"));
    await save();
    expect(patch).toHaveBeenCalledWith("credit", { enabled_tools: ["docs.search"] });
  });

  it("makes a room for groups picked from a list, and says nothing about barriers", async () => {
    vi.spyOn(api, "divisionChoices").mockResolvedValue(choices);
    const create = vi.spyOn(api, "createDivisionSpace").mockResolvedValue({} as never);
    render(
      <AdminDivisionsTab
        divisions={[division({ group_ids: ["g-credit", "g-md"] })]}
        divisionSpaces={[]}
        settingsIn={[]}
        spacesIn={["credit"]}
        manageIn={[]}
        mayRelax={false}
        onChanged={() => {}}
      />,
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /New room/ })));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Special situations" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Credit MDs" }));
    expect(screen.getByText("Anybody in both Credit and Credit MDs.")).toBeTruthy();
    await act(async () => void fireEvent.submit(document.getElementById("create-div-space-form")!));
    expect(create).toHaveBeenCalledWith("credit", {
      name: "Special situations",
      admission: [["g-credit", "g-md"]],
      label_mode: "per_person",
    });
  });
});

describe("saving an approval rule", () => {
  const rule = (more: Partial<ApprovalPolicy> = {}): ApprovalPolicy => ({
    policy_id: "p1",
    name: "Emails",
    description: "",
    owner_tier: "platform",
    division_id: null,
    space_kind: null,
    space_id: null,
    tool_pattern: "docs.read",
    require_when_untrusted_only: false,
    label_groups: ["g-gone"],
    arg_rules: { min_recipients: 7, external_domain: true, subject_regex: "^Deal", other: 1 },
    stages: [{ role: "requester" }],
    ttl_minutes: 90,
    enabled: true,
    version: 1,
    ...more,
  });
  const edit = async (p: ApprovalPolicy) => {
    vi.spyOn(api, "approvalRoles").mockResolvedValue([]);
    vi.spyOn(api, "groupNames").mockResolvedValue([{ group_id: "g-credit", display_name: "Credit" }]);
    const save = vi.spyOn(api, "saveApprovalPolicy").mockResolvedValue({} as never);
    render(
      <AdminApprovalsTab
        policies={[p]}
        divisions={[]}
        spaces={[]}
        isPlatform
        isCompliance={false}
        adminDivisions={[]}
        onChanged={() => {}}
      />,
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Edit" })));
    return {
      save,
      submit: () => act(async () => void fireEvent.submit(document.getElementById("policy-editor-form")!)),
    };
  };

  it("keeps everything it was opened with", async () => {
    const { save, submit } = await edit(rule());
    expect(screen.getByText(/Now the pattern \^Deal/)).toBeTruthy();
    await submit();
    expect(save.mock.calls[0]![0]).toMatchObject({
      tool_pattern: "docs.read",
      label_groups: ["g-gone"],
      arg_rules: rule().arg_rules,
      ttl_minutes: 90,
    });
  });

  it("writes conditions picked in the form", async () => {
    const { save, submit } = await edit(rule({ arg_rules: {}, label_groups: [] }));
    const pick = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    pick("Tool", "crm.*");
    pick("It goes to", "10");
    pick("Where it goes", "one");
    pick("Email domain", "rival.example");
    pick("The subject has the words", "Q4 (draft)");
    fireEvent.click(screen.getByRole("checkbox", { name: "Credit" }));
    await submit();
    expect(save.mock.calls[0]![0]).toMatchObject({
      tool_pattern: "crm.*",
      label_groups: ["g-credit"],
      arg_rules: {
        min_recipients: 10,
        external_domain: "rival.example",
        subject_regex: String.raw`Q4 \(draft\)`,
      },
    });
  });
});

describe("saving a Teams channel", () => {
  it("shows who is really on each line after one is removed, and saves that", async () => {
    vi.spyOn(notificationsApi, "adminChannels").mockResolvedValue({
      channels: [],
      policies: [],
      can_edit: true,
    } as never);
    vi.spyOn(api, "peopleById").mockImplementation(
      async ([id]) =>
        [{ principal_id: id, display_name: { ana: "Ana Reyes", ben: "Ben Okafor" }[id!] }] as never,
    );
    const patch = vi.spyOn(api, "patchChannelBinding").mockResolvedValue({} as never);
    const binding = {
      binding_id: "b1",
      space_id: "s1",
      provider: "teams",
      external_channel_id: "19:x",
      external_channel_name: "Desk",
      webhook_url: "",
      allowed_external_users: { U1: "ana", U2: "ben" },
      post_agent_answers: true,
      post_approvals: true,
      enabled: true,
      created_by: "ana",
      created_at: "",
    } as ChannelBinding;
    render(
      <AdminBridgesTab
        bindings={[binding]}
        spaces={[{ space_id: "s1", name: "Desk", kind: "division" } as Space]}
        onChanged={() => {}}
      />,
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Edit" })));
    expect(screen.getByText("Ana Reyes")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove line 1" }));
    expect(screen.queryByText("Ana Reyes")).toBeNull();
    expect(screen.getByText("Ben Okafor")).toBeTruthy();
    await act(async () => void fireEvent.submit(document.getElementById("bridge-editor-form")!));
    expect(patch).toHaveBeenCalledWith(
      "b1",
      expect.objectContaining({ allowed_external_users: { U2: "ben" } }),
    );
  });

  it("takes the channel's ID out of its link", () => {
    expect(
      channelIdFrom("https://teams.microsoft.com/l/channel/19%3Aabc%40thread.tacv2/General?groupId=1"),
    ).toBe("19:abc@thread.tacv2");
    expect(channelIdFrom("19:abc@thread.tacv2")).toBe("19:abc@thread.tacv2");
  });
});

it("puts two admins' edits of one list together", () => {
  expect(rebaseForm({ off: ["a", "b"] }, { off: ["a", "mine"] }, { off: ["a", "b", "theirs"] })).toEqual({
    off: ["a", "theirs", "mine"],
  });
});

describe("dynamic MCP connectors", () => {
  beforeEach(() => {
    vi.spyOn(sourcesApi, "admin").mockResolvedValue({
      sources: [],
      groups: [],
      redirect_uri: "",
      folders_allowed: false,
    });
  });
  const sampleConnector = (more: Partial<ConnectorConfig> = {}): ConnectorConfig => ({
    server_id: "netsuite",
    display_name: "NetSuite ERP",
    url: "https://mcp.netsuite.example/mcp",
    description: "Vendor invoices and GL balances",
    instructions: "Verify PO match before posting.",
    access_mode: "read_write",
    auth_type: "bearer_secret",
    has_secret: true,
    secret_hint: "ns_1…99",
    catalog_tools: [
      { name: "list_invoices", description: "List open vendor invoices" },
      { name: "post_bill", description: "Post an approved bill" },
    ],
    catalog_version: 2,
    catalog_error: "",
    enabled: true,
    rollout_scope: "global",
    allowed_divisions: [],
    allowed_spaces: [],
    replay_safe_tools: ["netsuite.list_invoices"],
    timeout_seconds: 30,
    ...more,
  });

  it("creates a dynamic connector with access_mode, auth_type, and write-only bearer secret", async () => {
    const saveConn = vi.spyOn(api, "saveConnector").mockResolvedValue(sampleConnector());
    const setSec = vi.spyOn(api, "setConnectorSecret").mockResolvedValue({
      server_id: "netsuite",
      has_secret: true,
      secret_hint: "ns_1…99",
    });
    const onChanged = vi.fn();
    render(<AdminConnectorsTab connectors={[]} divisions={[]} spaces={[]} mayEdit onChanged={onChanged} />);

    fireEvent.click(screen.getByRole("button", { name: /Add connector/ }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "NetSuite" } });
    expect((screen.getByLabelText(/Short name/) as HTMLInputElement).value).toBe("netsuite");
    fireEvent.change(screen.getByLabelText(/Address/), {
      target: { value: "https://mcp.netsuite.example/mcp" },
    });
    fireEvent.change(screen.getByLabelText(/What it is for/), {
      target: { value: "Vendor invoices and GL balances" },
    });
    fireEvent.change(screen.getByLabelText(/Advice for agents/), {
      target: { value: "Verify PO match before posting." },
    });
    fireEvent.change(screen.getByLabelText(/What agents may do/), { target: { value: "read_write" } });
    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "ns_1234567899" } });

    await act(async () => {
      fireEvent.submit(document.getElementById("conn-editor-form")!);
    });

    expect(saveConn).toHaveBeenCalledWith(
      expect.objectContaining({
        server_id: "netsuite",
        display_name: "NetSuite",
        url: "https://mcp.netsuite.example/mcp",
        description: "Vendor invoices and GL balances",
        instructions: "Verify PO match before posting.",
        access_mode: "read_write",
        auth_type: "bearer_secret",
      }),
    );
    expect(setSec).toHaveBeenCalledWith("netsuite", "ns_1234567899");
    expect(onChanged).toHaveBeenCalled();
  });

  it("renders catalog metadata, refreshes tools, and deletes custom connectors", async () => {
    const refresh = vi.spyOn(api, "refreshConnector").mockResolvedValue({
      ok: true,
      server_id: "netsuite",
      catalog_version: 3,
      tools: [
        { name: "list_invoices", description: "List open vendor invoices" },
        { name: "post_bill", description: "Post an approved bill" },
      ],
      catalog_synced_at: "2026-12-25T00:00:00Z",
      error: "",
    });
    const del = vi.spyOn(api, "deleteConnector").mockResolvedValue({ deleted: true, server_id: "netsuite" });
    const onChanged = vi.fn();

    render(
      <AdminConnectorsTab
        connectors={[sampleConnector()]}
        divisions={[]}
        spaces={[]}
        mayEdit
        onChanged={onChanged}
      />,
    );

    expect(screen.getByText("Reads and changes · Everybody · Shared key (ns_1…99) · 2 tools")).toBeTruthy();
    expect(screen.getByText(/netsuite\.list_invoices/)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Refresh tools/ }));
    });
    expect(refresh).toHaveBeenCalledWith("netsuite");

    fireEvent.click(screen.getByRole("button", { name: /Edit/ }));
    expect((screen.getByRole("checkbox", { name: /list_invoices/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText(/deletes the saved key/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Each person’s own key/ }));
    expect(screen.getByText(/deletes the saved key/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Delete connector/ }));
    });
    expect(del).toHaveBeenCalledWith("netsuite");
    expect(onChanged).toHaveBeenCalledTimes(2);
  });
});
