import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { FormulaBar, SheetFoot, type SheetCell } from "./SheetBar";

const B20: SheetCell = {
  sheet: "Summary",
  address: "B20",
  formula: "=SUM(B18:B19)+'Debt 2027'!C4",
  value: "$182.0",
};
const B18: SheetCell = { sheet: "Summary", address: "B18", formula: "", value: "150" };

const bar = (cell: SheetCell | null, more: Partial<Parameters<typeof FormulaBar>[0]> = {}) => (
  <FormulaBar
    cell={cell}
    editable={false}
    onEnter={vi.fn()}
    onGoTo={vi.fn()}
    cameFrom={null}
    onBack={vi.fn()}
    {...more}
  />
);

it("shows a formula whose references lead to their cells", () => {
  const onGoTo = vi.fn();
  render(bar(B20, { onGoTo }));
  expect(screen.getByTestId("conclave-formula-bar").textContent).toContain("=SUM(B18:B19)+'Debt 2027'!C4");
  fireEvent.click(screen.getByRole("button", { name: "B18:B19" }));
  expect(onGoTo).toHaveBeenLastCalledWith(undefined, "B18:B19");
  fireEvent.click(screen.getByRole("button", { name: "'Debt 2027'!C4" }));
  expect(onGoTo).toHaveBeenLastCalledWith("Debt 2027", "C4");
});

it("enters what was typed into the cell it was typed for, even after another cell is clicked", () => {
  const onEnter = vi.fn();
  const { rerender } = render(bar(B18, { editable: true, onEnter }));
  fireEvent.change(screen.getByLabelText("Content of B18"), { target: { value: "200" } });
  rerender(bar(B20, { editable: true, onEnter }));
  expect(onEnter.mock.calls).toEqual([["B18", "200"]]);
  expect(screen.getByLabelText<HTMLInputElement>("Content of B20").value).toBe(B20.formula);
});

it("leaves a cell alone when nothing was changed, on Escape, and on another sheet", () => {
  const onEnter = vi.fn();
  const { rerender } = render(bar(B18, { editable: true, onEnter }));
  const field = screen.getByLabelText<HTMLInputElement>("Content of B18");
  fireEvent.keyDown(field, { key: "Enter" });
  fireEvent.change(field, { target: { value: "9" } });
  fireEvent.keyDown(field, { key: "Escape" });
  expect(field.value).toBe("150");
  fireEvent.change(field, { target: { value: "9" } });
  rerender(bar({ ...B18, sheet: "Debt" }, { editable: true, onEnter }));
  expect(onEnter).not.toHaveBeenCalled();
});

it("lists the sheets and what the selection comes to", () => {
  const onTab = vi.fn();
  render(
    <SheetFoot
      tabs={[
        { index: 0, name: "Summary" },
        { index: 2, name: "Debt" },
      ]}
      active={0}
      onTab={onTab}
      sums={{ count: 3, numbers: 2, sum: 182, average: 91 }}
    />,
  );
  expect(screen.getByRole("button", { name: "Summary" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Debt" }));
  expect(onTab).toHaveBeenCalledWith(2);
  expect(screen.getByRole("group", { name: "Selected cells" }).textContent).toBe("Average 91Sum 182Count 3");
});
