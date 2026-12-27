import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { ModelsCatalog } from "@/lib/api";
import { ModelPickerPopover } from "./ModelPickerPopover";

it("offers only the enabled models, with no way to type another", async () => {
  localStorage.setItem("conclave.customModels.ana", JSON.stringify(["lab/typed-before"]));
  const catalog: ModelsCatalog = {
    provider: "openrouter",
    default_model: "lab/one",
    specialist_model: "lab/one",
    models: [
      { id: "lab/one", name: "One", group: "Lab", note: "All-rounder.", reasoning: false, thinking_levels: ["off"] },
      { id: "lab/two", name: "Two", group: "Lab", note: "", reasoning: false, thinking_levels: ["off"] },
    ],
  };
  const onChange = vi.fn();
  render(
    <ModelPickerPopover catalog={catalog} pref={{ provider: "openrouter", modelId: null, thinkingLevel: null }} onChange={onChange} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Choose model for this thread" }));
  const pop = await screen.findByTestId("conclave-model-popover");
  expect([...pop.querySelectorAll("button.model-opt")].map((b) => b.textContent)).toEqual(["DefaultOne", "OneAll-rounder.", "Twolab/two"]);
  expect(pop.querySelector("input")).toBeNull();
  fireEvent.click(screen.getByText("Two"));
  expect(onChange).toHaveBeenCalledWith({ provider: "openrouter", modelId: "lab/two", thinkingLevel: null });
});
