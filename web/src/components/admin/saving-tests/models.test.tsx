import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type PlatformConfig } from "@/lib/api";
import { AdminPlatformTab } from "../platform/AdminPlatformTab";
import "./setup";

vi.mock("@/lib/interface/confirm", () => ({ confirmDialog: vi.fn() }));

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

  const saveButton = () => screen.queryByRole("button", { name: "Save changes" });

  const save = () => act(async () => void fireEvent.click(saveButton()!));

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
