import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Person } from "@/lib/api";
import type { CalculatorTestCase, LibraryCalculatorDetail, ScenarioDocument } from "@/lib/scenarios";
import { hasAnyUnsavedChanges } from "@/lib/unsaved-guard";

import { CalculatorBuilderView } from "./CalculatorBuilderView";

const api = vi.hoisted(() => ({
  validate: vi.fn(),
  create: vi.fn(),
  get: vi.fn(),
  saveVersion: vi.fn(),
  targets: vi.fn(async () => ({ agents_enabled: true, user_authoring_enabled: true, divisions: [], groups: [] })),
}));

vi.mock("@/lib/scenarios", async (original) => ({
  ...(await original<typeof import("@/lib/scenarios")>()),
  calculatorLibraryApi: { validate: api.validate, create: api.create, targets: api.targets, get: api.get, saveVersion: api.saveVersion },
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

/** A stored calculator with one input and one step, told apart by its name. */
const storedCalc = (id: string, title: string, version = 1): LibraryCalculatorDetail => ({
  calc_id: id, slug: id, scope: "personal", title, category: "Custom", tags: [], when_to_use: "", agent_discoverable: false,
  active_version: version, test_cases: [],
  document: {
    title,
    inputs: [{ name: "rate", label: "Rate", type: "number", default: 1 }],
    formulas: [{ name: "twice", label: "Twice", formula: "rate", format: "number" }],
    outputs: [{ name: "twice", label: "Twice", format: "number" }],
  },
}) as unknown as LibraryCalculatorDetail;
const later = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};
const at = (calcId: string) => <CalculatorBuilderView me={{ id: "u1" } as Person} spaces={[]} navigate={navigate} calcId={calcId} />;
const title = () => (screen.getByTestId("builder-title") as HTMLInputElement).value;
const saveNow = async () => {
  fireEvent.click(screen.getByTestId("builder-save-btn"));
  const confirm = screen.queryByTestId("builder-save-confirm");
  if (confirm) fireEvent.click(confirm);
};

describe("going from one calculator straight to another", () => {
  let library: Record<string, LibraryCalculatorDetail>;
  beforeEach(() => {
    library = { a: storedCalc("a", "Alpha"), b: storedCalc("b", "Beta") };
    api.get.mockImplementation(async (id: string) => library[id]);
  });

  it("keeps a save that answers late to the calculator it was for", async () => {
    const answer = later<LibraryCalculatorDetail>();
    api.saveVersion.mockReturnValueOnce(answer.promise);
    const view = render(at("a"));
    await settled();
    fireEvent.change(screen.getByTestId("builder-title"), { target: { value: "Alpha two" } });
    await settled();
    await saveNow();
    await waitFor(() => expect(api.saveVersion).toHaveBeenCalledTimes(1));

    view.rerender(at("b"));
    await waitFor(() => expect(title()).toBe("Beta"));
    await settled();
    // The save still running is the other calculator's: typing here is unsaved, and can be saved.
    fireEvent.change(screen.getByTestId("builder-title"), { target: { value: "Beta two" } });
    expect(hasAnyUnsavedChanges()).toBe(true);
    await act(async () => answer.resolve(storedCalc("a", "Alpha two", 2)));
    expect(title()).toBe("Beta two");
    expect(hasAnyUnsavedChanges()).toBe(true);

    api.saveVersion.mockResolvedValueOnce(storedCalc("b", "Beta two", 2));
    await settled();
    await saveNow();
    await waitFor(() => expect(api.saveVersion).toHaveBeenCalledTimes(2));
    expect(api.saveVersion.mock.lastCall![0]).toBe("b");
    expect(api.saveVersion.mock.lastCall![1]).toMatchObject({ slug: "b", document: { title: "Beta two" } });
  });

  it("opens the first one again when the reader turns back before the second has loaded", async () => {
    const view = render(at("a"));
    await settled();
    api.get.mockReturnValueOnce(new Promise(() => undefined));
    view.rerender(at("b"));
    await waitFor(() => expect(screen.queryByTestId("builder-title")).toBeNull());
    view.rerender(at("a"));
    await waitFor(() => expect(title()).toBe("Alpha"));
  });

  it("shows what was saved when the reader comes back while the save is still running", async () => {
    const answer = later<LibraryCalculatorDetail>();
    api.saveVersion.mockReturnValueOnce(answer.promise);
    const view = render(at("a"));
    await settled();
    fireEvent.change(screen.getByTestId("builder-title"), { target: { value: "Alpha two" } });
    await settled();
    await saveNow();
    view.rerender(at("b"));
    await waitFor(() => expect(title()).toBe("Beta"));
    view.rerender(at("a"));
    await act(async () => {
      library.a = storedCalc("a", "Alpha two", 2);
      answer.resolve(library.a);
    });
    await waitFor(() => expect(title()).toBe("Alpha two"));
    expect(hasAnyUnsavedChanges()).toBe(false);
  });

  it("does not pull the reader back when a new calculator is stored after they left it", async () => {
    const answer = later<LibraryCalculatorDetail>();
    api.create.mockReturnValueOnce(answer.promise);
    const view = render(<CalculatorBuilderView me={{ id: "u1" } as Person} spaces={[]} navigate={navigate} />);
    await settled();
    await saveNow();
    view.rerender(at("b"));
    await waitFor(() => expect(title()).toBe("Beta"));
    await act(async () => answer.resolve(storedCalc("new", "New one")));
    expect(title()).toBe("Beta");
    expect(navigate).not.toHaveBeenCalled();
  });
});
