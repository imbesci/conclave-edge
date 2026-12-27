import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { Person } from "@/lib/api";
import type { CalculatorTestCase, ScenarioDocument } from "@/lib/scenarios";
import { hasAnyUnsavedChanges } from "@/lib/unsaved-guard";

import { CalculatorBuilderView } from "./CalculatorBuilderView";

const api = vi.hoisted(() => ({
  validate: vi.fn(),
  create: vi.fn(),
  targets: vi.fn(async () => ({ agents_enabled: true, user_authoring_enabled: true, divisions: [], groups: [] })),
}));

vi.mock("@/lib/scenarios", async (original) => ({
  ...(await original<typeof import("@/lib/scenarios")>()),
  calculatorLibraryApi: { validate: api.validate, create: api.create, targets: api.targets, get: vi.fn(), saveVersion: vi.fn() },
}));

/** Stands in for the server: a formula that names something undefined is a problem, and steps run in the order given. */
function check(document: ScenarioDocument, tests: CalculatorTestCase[]) {
  const known = new Set([...document.inputs, ...document.formulas].map((x) => x.name));
  const problems = document.formulas.flatMap((f) =>
    (f.formula.match(/[a-z_][a-z0-9_]*/g) ?? []).filter((w) => !known.has(w) && w !== "max").map((w) => `formulas.${f.name}: there is no \`${w}\``),
  );
  if (problems.length) return { valid: false, problems, warnings: [] };
  return {
    valid: true, problems: [], warnings: [], document,
    order: document.formulas.map((f) => [f.name]),
    working: document.formulas.map((f) => ({ name: f.name, label: f.label, formula: f.formula, per_period: false, plain: `in words: ${f.formula}`, format: f.format })),
    test_results: { total: tests.length, passed: tests.length, failed: 0, all_passed: true, cases: [] },
  };
}

const navigate = vi.fn();
const open = () => render(<CalculatorBuilderView me={{ id: "u1" } as Person} spaces={[]} navigate={navigate} />);
const settled = () => waitFor(() => expect(screen.getByTestId("builder-checks").dataset.valid).toBe("true"));
const steps = () => screen.getAllByTestId("builder-row-step");

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  api.validate.mockImplementation(async (doc: ScenarioDocument, tests: CalculatorTestCase[] = []) => check(doc, tests));
});

it("opens a new calculator as a worksheet with what each step comes to", async () => {
  open();
  await settled();
  expect(screen.getAllByTestId("builder-row-input")).toHaveLength(4);
  expect(within(steps()[0]!).getByText("12.50%")).toBeTruthy();
  expect(within(steps()[1]!).getByText("0.90%")).toBeTruthy();
  // The formula is read with labels, not with formula names.
  expect(within(steps()[2]!).getByText("Carry drag")).toBeTruthy();
  expect(within(screen.getByTestId("builder-rail")).getByText("11.60%")).toBeTruthy();
  expect(hasAnyUnsavedChanges()).toBe(false);
});

it("renames a new step's formula name with its label, everywhere it is read", async () => {
  open();
  await settled();
  fireEvent.click(within(steps()[1]!).getByRole("button", { expanded: false }));
  const editor = screen.getByTestId("builder-step-editor");
  fireEvent.change(within(editor).getByLabelText("Name"), { target: { value: "Carry cost" } });
  // The formula name waits for the label to be finished, so half a word never renames anything.
  expect((within(editor).getByLabelText("Name in formulas") as HTMLInputElement).value).toBe("carry_drag");
  fireEvent.blur(within(editor).getByLabelText("Name"));
  expect((within(editor).getByLabelText("Name in formulas") as HTMLInputElement).value).toBe("carry_cost");
  expect(within(steps()[2]!).getByText("Carry cost")).toBeTruthy();
  await waitFor(() => expect(api.validate.mock.lastCall![0].formulas[2].formula).toBe("return_after_fee - carry_cost"));
  expect(api.validate.mock.lastCall![0].outputs[1]).toMatchObject({ name: "carry_cost", label: "Carry cost" });
  expect(screen.getByTestId("builder-unsaved")).toBeTruthy();
  expect(hasAnyUnsavedChanges()).toBe(true);
});

it("shows a problem on the row it is about and blocks saving", async () => {
  open();
  await settled();
  fireEvent.click(within(steps()[0]!).getByRole("button", { expanded: false }));
  fireEvent.change(screen.getByTestId("builder-formula"), { target: { value: "gross_return - fee" } });
  await waitFor(() => expect(screen.getByTestId("builder-checks").dataset.valid).toBe("false"));
  expect(within(screen.getByTestId("builder-step-editor")).getByRole("alert").textContent).toBe("there is no fee");
  expect((screen.getByTestId("builder-save-btn") as HTMLButtonElement).disabled).toBe(true);
  // The last good numbers stay on screen while the formula is wrong.
  expect(within(screen.getByTestId("builder-rail")).getByText("11.60%")).toBeTruthy();
});

it("offers names while a formula is typed and puts the chosen one in", async () => {
  open();
  await settled();
  fireEvent.click(within(steps()[0]!).getByRole("button", { expanded: false }));
  const box = screen.getByTestId("builder-formula") as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: "gross_return - car", selectionStart: 18 } });
  const list = screen.getByRole("listbox");
  expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["Carry rateinput · 20%", "Carry dragstep · 0.90%"]);
  fireEvent.keyDown(box, { key: "Enter" });
  expect(box.value).toBe("gross_return - carry_rate");
});

it("asks before removing something that takes a test with it, and names what goes", async () => {
  open();
  await settled();
  fireEvent.click(screen.getByRole("tab", { name: /Tests/ }));
  fireEvent.click(screen.getByTestId("builder-add-test"));
  fireEvent.click(screen.getByRole("tab", { name: "Build" }));
  fireEvent.click(within(steps()[2]!).getByRole("button", { expanded: false }));
  fireEvent.click(screen.getByTestId("builder-remove-item"));
  const dialog = await screen.findByRole("alertdialog").catch(() => screen.findByRole("dialog"));
  expect(dialog.textContent).toContain("This also removes 1 test check.");
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(steps()).toHaveLength(2));
  expect(screen.getByRole("tab", { name: /Tests/ }).textContent).toBe("Tests1");
});

it("turns a step into a result and adds a step", async () => {
  open();
  await settled();
  fireEvent.click(within(steps()[0]!).getByRole("button", { expanded: false }));
  fireEvent.click(screen.getByTestId("builder-result-switch"));
  fireEvent.click(screen.getByTestId("builder-add-step"));
  expect(steps()).toHaveLength(4);
  await waitFor(() => expect(api.validate.mock.lastCall![0].outputs.map((o: { name: string }) => o.name)).toContain("return_after_fee"));
});

it("switches to the map, keeps the same item open, and remembers the choice", async () => {
  open();
  await settled();
  fireEvent.click(within(steps()[1]!).getByRole("button", { expanded: false }));
  fireEvent.click(screen.getByRole("radio", { name: "Map" }));
  expect(screen.getByTestId("builder-map")).toBeTruthy();
  expect(screen.queryByTestId("builder-worksheet")).toBeNull();
  expect((within(screen.getByTestId("builder-step-editor")).getByLabelText("Name") as HTMLInputElement).value).toBe("Carry drag");
  expect(window.localStorage.getItem("conclave.calculator-builder.layout")).toBe("map");
});

it("saves a new calculator and moves to its own page without asking about unsaved changes", async () => {
  api.create.mockImplementation(async (body: { document: ScenarioDocument; title: string; slug: string }) => ({
    calc_id: "calc_1", slug: body.slug, scope: "personal", title: body.title, category: "Custom", tags: [], when_to_use: "",
    agent_discoverable: false, active_version: 1, document: body.document, test_cases: [],
  }));
  open();
  await settled();
  fireEvent.change(screen.getByTestId("builder-title"), { target: { value: "Fund IV net" } });
  await settled();
  fireEvent.click(screen.getByTestId("builder-save-btn"));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ view: "calculator-builder", calcId: "calc_1" }, true));
  expect(api.create.mock.lastCall![0]).toMatchObject({ title: "Fund IV net", slug: "fund-iv-net", change_note: "Initial version" });
  expect(hasAnyUnsavedChanges()).toBe(false);
  expect(screen.getByTestId("builder-save-btn").textContent).toContain("Save version 2");
});
