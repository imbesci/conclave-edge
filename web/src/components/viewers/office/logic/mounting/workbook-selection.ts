import type { XlsxViewer } from "@extend-ai/react-xlsx/vanilla";
import { readSelection } from "@/lib/files/sheet-cells";
import type { MountingPlace } from "./mounting-types";

type XlsxController = NonNullable<ReturnType<XlsxViewer["getController"]>>;

export function trackSelection(view: MountingPlace["view"]) {
  let selected = "";
  let exactValue: string | null = null;
  let stopped = false;

  const readExactValue = (ctrl: XlsxController, now: string) => {
    if (!ctrl.selection) return;
    const isWanted = () => !stopped && selected === now;
    void readSelection(ctrl, ctrl.selection, isWanted).then(
      (found) => {
        if (!found || !isWanted()) return;
        view.setSums(found.sums);
        if (found.number === null) return;
        const value = String(found.number);
        exactValue = value;
        view.setCell((cell) => cell && { ...cell, value });
      },
      () => {},
    );
  };

  const showSelection = (ctrl: XlsxController) => {
    const sheet = ctrl.activeSheet?.name;
    const address = ctrl.activeCellAddress;
    const range = ctrl.selectedRangeAddress || address;
    const now = `${sheet}!${range}@${ctrl.revision}`;
    if (now !== selected) {
      selected = now;
      exactValue = null;
      view.setSums(null);
      readExactValue(ctrl, now);
    }
    const next =
      sheet && address
        ? { sheet, address, formula: ctrl.selectedFormula, value: exactValue ?? ctrl.selectedValue }
        : null;
    view.setCell((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    if (!sheet || !range) {
      view.setSelectedAnchor(null);
      return;
    }
    const quote = (ctrl.selectedFormula || ctrl.selectedValue || "").trim();
    view.setSelectedAnchor({
      kind: "cell",
      sheet,
      range,
      ...(quote ? { quote: quote.slice(0, 400) } : {}),
    });
  };

  return {
    showSelection,
    stop: () => {
      stopped = true;
    },
  };
}
