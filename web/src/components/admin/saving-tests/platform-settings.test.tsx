import { act, fireEvent, render, screen } from "@testing-library/react";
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

  const freeze = () => screen.getByLabelText("Stop everything agents send out") as HTMLInputElement;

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
});
