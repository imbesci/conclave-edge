import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { formatModelShortName, type ModelsCatalog } from "@/lib/api";
import { ModelPickerPopover } from "./ModelPickerPopover";

it("offers only the enabled models, with no way to type another", async () => {
  localStorage.setItem("conclave.customModels.ana", JSON.stringify(["lab/typed-before"]));
  const catalog: ModelsCatalog = {
    provider: "openrouter",
    default_model: "lab/one",
    specialist_model: "lab/one",
    models: [
      {
        id: "lab/one",
        name: "One",
        group: "Lab",
        note: "All-rounder.",
        reasoning: false,
        thinking_levels: ["off"],
      },
      { id: "lab/two", name: "Two", group: "Lab", note: "", reasoning: false, thinking_levels: ["off"] },
    ],
  };
  const onChange = vi.fn();
  render(
    <ModelPickerPopover
      catalog={catalog}
      pref={{ provider: "openrouter", modelId: null, thinkingLevel: null }}
      onChange={onChange}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Choose model for this thread" }));
  const pop = await screen.findByTestId("conclave-model-popover");
  expect([...pop.querySelectorAll("button.model-opt")].map((b) => b.textContent)).toEqual([
    "DefaultOne",
    "OneDefaultAll-rounder.",
    "Two",
  ]);
  expect(pop.querySelector("input")).toBeNull();
  fireEvent.click(screen.getByText("Two"));
  expect(onChange).toHaveBeenCalledWith({ provider: "openrouter", modelId: "lab/two", thinkingLevel: null });
});

it("shows an ARN by its friendly name, and never as it is", async () => {
  const arn = "arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/a1b2c3d4e5f6";
  const catalog: ModelsCatalog = {
    provider: "bedrock",
    default_model: arn,
    specialist_model: arn,
    models: [
      {
        id: arn,
        name: "Team Sonnet",
        group: "Anthropic",
        note: "",
        reasoning: false,
        thinking_levels: ["off"],
      },
    ],
  };
  render(
    <ModelPickerPopover
      catalog={catalog}
      pref={{ provider: "bedrock", modelId: null, thinkingLevel: null }}
      onChange={vi.fn()}
    />,
  );
  const button = screen.getByRole("button", { name: "Choose model for this thread" });
  expect(button.textContent).toBe("Team Sonnet");
  fireEvent.click(button);
  await screen.findByTestId("conclave-model-popover");
  expect(document.body.innerHTML).not.toContain("arn:");
  expect(formatModelShortName(`amazon-bedrock/${arn}`, catalog)).toBe("Team Sonnet");
  expect(formatModelShortName(arn)).toBe("Bedrock model");
  expect(formatModelShortName("amazon-bedrock/amazon.nova-pro-v1:0")).toBe("amazon.nova-pro-v1:0");
});
