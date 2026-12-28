import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, type ConnectorConfig, type Division, type PlatformConfig } from "@/lib/api";
import { sourcesApi } from "@/lib/file-sources";
import { AdminConnectorsTab } from "./AdminConnectorsTab";
import { AdminDivisionsTab } from "./AdminDivisionsTab";
import { AdminPlatformTab } from "./AdminPlatformTab";

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "models").mockResolvedValue({ provider: "openrouter", default_model: "", specialist_model: "", models: [] });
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
    <AdminPlatformTab platform={platform} platformHistory={[]} connectors={[]} may={{ models: true, safety: true, relax: true, keys: true }} onChanged={() => {}} />
  );
  const lead = () => screen.getByLabelText(/^Lead model/) as HTMLInputElement;
  const freeze = () => screen.getByRole("checkbox", { name: /Freeze all/ }) as HTMLInputElement;
  const save = () => act(async () => void fireEvent.submit(lead().closest("form")!));

  it("sends only what this person changed", async () => {
    vi.spyOn(api, "platformConfig").mockResolvedValue(config());
    const update = vi.spyOn(api, "updatePlatformConfig").mockResolvedValue(config({ version: 8, lead_model: "vendor/two" }));
    render(tab(config()));
    await save();
    expect(update).not.toHaveBeenCalled();
    fireEvent.change(lead(), { target: { value: "vendor/two" } });
    await save();
    expect(update.mock.calls).toEqual([[{ lead_model: "vendor/two", base_version: 7, reason: "Updated via Admin & Policy Console" }]]);
  });

  it("never undoes another admin's freeze: it is shown first, with this person's edit kept", async () => {
    vi.spyOn(api, "platformConfig").mockResolvedValue(config({ version: 8, actions_frozen: true }));
    const update = vi.spyOn(api, "updatePlatformConfig").mockResolvedValue(config({ version: 9, actions_frozen: true, lead_model: "vendor/two" }));
    render(tab(config()));
    fireEvent.change(lead(), { target: { value: "vendor/two" } });
    await save();
    expect(update).not.toHaveBeenCalled();
    expect(freeze().checked).toBe(true);
    expect(lead().value).toBe("vendor/two");
    expect(screen.getByRole("status").textContent).toContain("Someone else changed these settings");
    await save();
    expect(update.mock.calls[0]![0]).toEqual({ lead_model: "vendor/two", base_version: 8, reason: "Updated via Admin & Policy Console" });
  });

  it("keeps unsaved edits when the page loads the settings again", () => {
    const { rerender } = render(tab(config()));
    fireEvent.change(lead(), { target: { value: "vendor/two" } });
    rerender(tab(config()));
    expect(lead().value).toBe("vendor/two");
    rerender(tab(config({ version: 8, export_deny_regex: "SSN" })));
    expect(lead().value).toBe("vendor/two");
    expect((screen.getByLabelText(/Export DLP deny regex/) as HTMLInputElement).value).toBe("SSN");
  });

  it("refuses an empty number instead of saving a default", async () => {
    const update = vi.spyOn(api, "updatePlatformConfig");
    const bad = vi.spyOn(toast, "error");
    render(tab(config()));
    const runtime = screen.getByLabelText("Max task runtime (seconds)") as HTMLInputElement;
    fireEvent.change(runtime, { target: { value: "" } });
    expect(runtime.value).toBe("");
    await save();
    expect(bad).toHaveBeenCalledWith("Max task runtime must be a whole number from 30 to 14400.");
    expect(update).not.toHaveBeenCalled();
  });

  const saved = async (from: PlatformConfig = config()) => {
    vi.spyOn(api, "platformConfig").mockResolvedValue(from);
    const update = vi.spyOn(api, "updatePlatformConfig").mockResolvedValue({ ...from, version: 8 });
    await save();
    return update.mock.calls[0]?.[0];
  };
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const fill = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const fillNew = (label: string, value: string) =>
    fireEvent.change(within(screen.getByRole("group", { name: "Add a model" })).getByLabelText(label), { target: { value } });
  const options = (label: string | RegExp) =>
    [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.value);

  it("edits, adds, reorders and removes models, and sends only the list that changed", async () => {
    render(tab(config()));
    fill("Friendly name of vendor/one", "Uno");
    fill("Description of vendor/two", "Fast and cheap.");
    fillNew("Model ID", "vendor/three");
    fillNew("Friendly name", "Three");
    click("Add model");
    click("Move Three up");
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
    click("Move Two up");
    expect((await saved()).model_pools.openrouter.map((m: { id: string }) => m.id)).toEqual(["vendor/two", "vendor/one"]);
  });

  it("picks defaults only from the provider's list, and keeps a default in it", async () => {
    render(tab(config()));
    expect(options(/^Lead model/)).toEqual(["vendor/one", "vendor/two"]);
    expect(options("Specialist model")).toEqual(["", "vendor/one", "vendor/two"]);
    const remove = (name: string) => screen.getByRole("button", { name: `Remove ${name}` }) as HTMLButtonElement;
    expect([remove("One").disabled, remove("Two").disabled]).toEqual([true, false]);
    fill(/^Lead model/, "vendor/two");
    click("Remove One");
    expect(options(/^Lead model/)).toEqual(["vendor/two"]);
    expect(await saved()).toMatchObject({ lead_model: "vendor/two", model_pools: { openrouter: [{ id: "vendor/two" }] } });
  });

  it("marks an enabled model that can't run here, and asks again after a save", async () => {
    const models = (unavailable: string[]) =>
      vi.spyOn(api, "models").mockResolvedValue({ provider: "bedrock", default_model: "", specialist_model: "", models: [], unavailable });
    const bedrock = { model_provider: "bedrock", lead_model: "bed.rock-v1:0" } as const;
    models(["bed.rock-v1:0"]);
    const { rerender } = render(tab(config(bedrock)));
    expect(await screen.findByText("Can't run here")).toBeTruthy();
    models([]);
    await act(async () => rerender(tab(config({ ...bedrock, version: 8 }))));
    expect(screen.queryByText("Can't run here")).toBeNull();
  });

  it("says when it has no price for an enabled model", async () => {
    vi.spyOn(api, "models").mockResolvedValue({
      provider: "bedrock", default_model: "", specialist_model: "", models: [], unavailable: [], unpriced: ["bed.rock-v1:0"],
    });
    render(tab(config({ model_provider: "bedrock", lead_model: "bed.rock-v1:0" })));
    expect(await screen.findByText("Price unknown")).toBeTruthy();
    expect(screen.getByText(/spend is counted at a high rate/)).toBeTruthy();
    expect(screen.queryByText("Can't run here")).toBeNull();
  });

  it("takes Bedrock ARNs, says what is wrong with one, and asks for what an ARN doesn't tell", async () => {
    const arn = "arn:aws:bedrock:us-east-1:123456789012:";
    const app = `${arn}application-inference-profile/a1b2c3d4e5f6`;
    const gov = "arn:aws-us-gov:bedrock:us-gov-west-1::foundation-model/anthropic.claude-sonnet-4-5-20250929-v1:0";
    render(tab(config({ model_provider: "bedrock", lead_model: "bed.rock-v1:0" })));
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
    expect((await saved(config({ model_provider: "bedrock", lead_model: "bed.rock-v1:0" }))).model_pools).toEqual({
      bedrock: [
        { id: "bed.rock-v1:0", name: "Rock", note: "" },
        { id: gov, name: "Gov Sonnet", note: "" },
        { id: app, name: "Team Sonnet", note: "All-rounder.", base_model: "anthropic.claude-sonnet-4-6" },
      ],
    });
  });

  it("moves the defaults over when the provider changes", async () => {
    render(tab(config({ specialist_model: "vendor/two" })));
    fill("Model provider", "bedrock");
    expect(lead().value).toBe("bed.rock-v1:0");
    expect(options(/^Lead model/)).toEqual(["bed.rock-v1:0"]);
    fill("Model provider", "openrouter");
    expect(lead().value).toBe("vendor/one");
    expect((screen.getByLabelText("Specialist model") as HTMLSelectElement).value).toBe("vendor/two");
  });

  it("stops at 10 models and refuses a bad or repeated ID", () => {
    render(tab(config()));
    fillNew("Model ID", "vendor/one");
    click("Add model");
    expect(screen.getByRole("alert").textContent).toContain("already in the list");
    fillNew("Model ID", "no-slash");
    click("Add model");
    expect(screen.getByRole("alert").textContent).toContain("provider/model-name");
    for (let i = 3; i <= 10; i++) {
      fillNew("Model ID", `vendor/m${i}`);
      click("Add model");
    }
    expect(screen.getByText("10 of 10")).toBeTruthy();
    expect(screen.queryByLabelText("Model ID")).toBeNull();
  });

  it("saves the helper limits and thinking levels", async () => {
    render(tab(config()));
    fill("Max turns per helper", "81");
    const bad = vi.spyOn(toast, "error");
    const update = vi.spyOn(api, "updatePlatformConfig");
    await save();
    expect(bad).toHaveBeenCalledWith("Max turns per helper must be a whole number from 5 to 80.");
    expect(update).not.toHaveBeenCalled();
    fill("Max turns per helper", "20");
    fill("Helpers at once in one run", "5");
    fireEvent.change(screen.getByLabelText(/Agent thinking level/), { target: { value: "high" } });
    fireEvent.change(screen.getByLabelText(/Helper thinking level/), { target: { value: "low" } });
    expect(await saved()).toMatchObject({
      max_subagent_turns: 20, max_concurrent_subagents: 5, lead_thinking_level: "high", subagent_thinking_level: "low",
    });
  });

  it("saves and clears per-role system prompts sending only the changed role", async () => {
    vi.spyOn(api, "platformConfig").mockResolvedValue(config({ system_prompts: { reviewer: "Check sources." } }));
    const update = vi
      .spyOn(api, "updatePlatformConfig")
      .mockResolvedValue(config({ version: 8, system_prompts: { lead: "Be crisp.", reviewer: "Check sources." } }));
    render(tab(config({ system_prompts: { reviewer: "Check sources." } })));
    const box = screen.getByLabelText(/Agent system prompt/) as HTMLTextAreaElement;
    expect(box.value).toBe("");
    fireEvent.change(box, { target: { value: "Be crisp." } });
    await save();
    expect(update.mock.calls).toEqual([
      [{ system_prompts: { lead: "Be crisp." }, base_version: 7, reason: "Updated via Admin & Policy Console" }],
    ]);

    vi.spyOn(api, "platformConfig").mockResolvedValue(
      config({ version: 8, system_prompts: { lead: "Be crisp.", reviewer: "Check sources." } }),
    );
    update.mockResolvedValueOnce(config({ version: 9, system_prompts: { reviewer: "Check sources." } }));
    fireEvent.click(screen.getByRole("button", { name: "Clear Agent prompt" }));
    await save();
    expect(update.mock.calls[1]).toEqual([
      { system_prompts: { lead: "" }, base_version: 8, reason: "Updated via Admin & Policy Console" },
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

  it("sends only the changes, and shows another admin's change first", async () => {
    const list = vi.spyOn(api, "divisions").mockResolvedValue([division({ label_mode: "strict" })]);
    const patch = vi.spyOn(api, "patchDivision").mockResolvedValue(division());
    render(<AdminDivisionsTab divisions={[division()]} divisionSpaces={[]} settingsIn={["credit"]} spacesIn={[]} onChanged={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Edit division/ }));
    const budget = screen.getByLabelText("Token budget / task") as HTMLInputElement;
    const save = () => act(async () => void fireEvent.submit(budget.closest("form")!));
    fireEvent.change(budget, { target: { value: "0" } });
    await save();
    expect(list).not.toHaveBeenCalled();
    fireEvent.change(budget, { target: { value: "500000" } });
    await save();
    expect(patch).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Label mode") as HTMLSelectElement).value).toBe("strict");
    expect(budget.value).toBe("500000");
    await save();
    expect(patch).toHaveBeenCalledWith("credit", { token_budget_per_task: 500000 });
  });
});

describe("dynamic MCP connectors", () => {
  beforeEach(() => {
    vi.spyOn(sourcesApi, "admin").mockResolvedValue({ sources: [], groups: [], redirect_uri: "", folders_allowed: false });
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
    render(
      <AdminConnectorsTab
        connectors={[]}
        divisions={[]}
        spaces={[]}
        mayEdit
        onChanged={onChanged}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Add connector/ }));
    fireEvent.change(screen.getByLabelText("Server ID *"), { target: { value: "NetSuite" } });
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "NetSuite ERP" } });
    fireEvent.change(screen.getByLabelText(/Endpoint URL/), {
      target: { value: "https://mcp.netsuite.example/mcp" },
    });
    fireEvent.change(screen.getByLabelText(/Description/), {
      target: { value: "Vendor invoices and GL balances" },
    });
    fireEvent.change(screen.getByLabelText(/Agent instructions/), {
      target: { value: "Verify PO match before posting." },
    });
    fireEvent.change(screen.getByLabelText("Access mode"), { target: { value: "read_write" } });
    fireEvent.change(screen.getByLabelText("Connector bearer secret"), {
      target: { value: "ns_1234567899" },
    });

    await act(async () => {
      fireEvent.submit(document.getElementById("conn-editor-form")!);
    });

    expect(saveConn).toHaveBeenCalledWith(
      expect.objectContaining({
        server_id: "netsuite",
        display_name: "NetSuite ERP",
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
    const del = vi
      .spyOn(api, "deleteConnector")
      .mockResolvedValue({ deleted: true, server_id: "netsuite" });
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

    expect(screen.getByText("Read / Write")).toBeTruthy();
    expect(screen.getByText("2 tools")).toBeTruthy();
    expect(screen.getByText(/netsuite\.list_invoices/)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Refresh tools/ }));
    });
    expect(refresh).toHaveBeenCalledWith("netsuite");

    fireEvent.click(screen.getByRole("button", { name: /Edit/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Delete connector/ }));
    });
    expect(del).toHaveBeenCalledWith("netsuite");
    expect(onChanged).toHaveBeenCalledTimes(2);
  });
});
