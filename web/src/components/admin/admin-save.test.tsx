import { act, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Division, type PlatformConfig } from "@/lib/api";
import { AdminDivisionsTab } from "./AdminDivisionsTab";
import { AdminPlatformTab } from "./AdminPlatformTab";

beforeEach(() => vi.restoreAllMocks());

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
    ...more,
  });
  const tab = (platform: PlatformConfig) => (
    <AdminPlatformTab platform={platform} platformHistory={[]} connectors={[]} divisions={[]} spaces={[]} isPlatform onChanged={() => {}} />
  );
  const lead = () => screen.getByLabelText("Lead model") as HTMLInputElement;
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

  it("saves and clears per-role system prompts sending only the changed role", async () => {
    vi.spyOn(api, "platformConfig").mockResolvedValue(config({ system_prompts: { reviewer: "Check sources." } }));
    const update = vi
      .spyOn(api, "updatePlatformConfig")
      .mockResolvedValue(config({ version: 8, system_prompts: { lead: "Be crisp.", reviewer: "Check sources." } }));
    render(tab(config({ system_prompts: { reviewer: "Check sources." } })));
    const box = screen.getByLabelText(/Lead system prompt/) as HTMLTextAreaElement;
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
    fireEvent.click(screen.getByRole("button", { name: "Clear Lead prompt" }));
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
    render(<AdminDivisionsTab divisions={[division()]} divisionSpaces={[]} isPlatform adminDivisions={[]} onChanged={() => {}} />);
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
