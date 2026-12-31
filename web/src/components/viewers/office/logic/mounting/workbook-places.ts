import type { XlsxViewer } from "@extend-ai/react-xlsx/vanilla";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { normalizeSheetName, sheetQualifiedRef } from "../sheet-names";

type XlsxLibrary = typeof import("@extend-ai/react-xlsx/vanilla");

const MAX_TRIES = 5;

export function trackWantedRange(library: XlsxLibrary, viewer: XlsxViewer) {
  let wanted: { index: number; range: string; tries: number } | null = null;

  const arrive = () => {
    const ctrl = viewer.getController();
    if (!wanted || !ctrl || ctrl.activeSheetIndex !== wanted.index) return;
    const range = library.parseXlsxRange(wanted.range)?.range;
    const now = ctrl.selection?.start;
    const isThere = range && now?.row === range.start.row && now.col === range.start.col;
    if (!range || wanted.tries++ > MAX_TRIES || isThere) {
      wanted = null;
      return;
    }
    ctrl.selectRange(range);
    ctrl.revealRange(range);
  };

  const goTo = (sheet: string | undefined, range: string) => {
    const ctrl = viewer.getController();
    if (!ctrl) return;
    const index = sheet
      ? ctrl.sheets.findIndex((s) => s.name.toLowerCase() === sheet.toLowerCase())
      : ctrl.activeSheetIndex;
    if (index < 0) return;
    wanted = { index, range, tries: 0 };
    if (index === ctrl.activeSheetIndex) arrive();
    else ctrl.setActiveSheetIndex(index);
  };

  return { arrive, goTo };
}

export function focusCell(
  viewer: XlsxViewer,
  anchor: ReviewAnchor,
  goTo: (sheet: string | undefined, range: string) => void,
) {
  const ctrl = viewer.getController();
  if (!ctrl || ctrl.isLoading || anchor.kind !== "cell") return;
  const range = anchor.range ? String(anchor.range).trim() : "";
  let sheet = normalizeSheetName(anchor.sheet);
  if (!sheet && !range) return;
  try {
    if (sheet && Array.isArray(ctrl.sheets)) {
      const wanted = sheet.toLowerCase();
      const index = ctrl.sheets.findIndex((s) => s.name.toLowerCase() === wanted);
      if (index >= 0) {
        sheet = ctrl.sheets[index]!.name;
        ctrl.setActiveSheetIndex(index);
      }
    }
    if (range) {
      ctrl.highlightRanges([sheetQualifiedRef(sheet, range)], { autoScroll: true });
      goTo(sheet, range);
    }
  } catch {}
}
