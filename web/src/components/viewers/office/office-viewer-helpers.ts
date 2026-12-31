import type { RefObject } from "react";
import type { MountedHandle } from "./office-viewer-types";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { PptxViewer } from "@extend-ai/react-pptx/vanilla";
import { XlsxViewer } from "@extend-ai/react-xlsx/vanilla";

export function normalizeSheetName(sheet?: string): string | undefined {
  const raw = (sheet ?? "").trim();
  if (!raw) return undefined;
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    return raw.slice(1, -1).replace(/''/g, "'");
  }
  return raw;
}
export function sheetQualifiedRef(sheet: string | undefined, range: string): string {
  const clean = normalizeSheetName(sheet);
  if (!clean) return range;
  const escaped = clean.replace(/'/g, "''");
  return `'${escaped}'!${range}`;
}
export function buildCleanup(
  handleRef: RefObject<MountedHandle | undefined>,
  unsubRef: RefObject<(() => void) | undefined>,
  el: HTMLDivElement,
) {
  const cleanup = () => {
    if (unsubRef.current) {
      try {
        unsubRef.current();
      } catch {}
      unsubRef.current = undefined;
    }
    if (handleRef.current) {
      try {
        handleRef.current.destroy();
      } catch {}
      handleRef.current = undefined;
    }
    if (el) el.innerHTML = "";
  };

  cleanup();
  return cleanup;
}
export function focusSpreadsheetCell(
  handleRef: RefObject<MountedHandle | undefined>,
  viewer: XlsxViewer,
): (anchor: ReviewAnchor) => void {
  return (anc) => {
    const ctrl = viewer.getController();
    if (!ctrl || ctrl.isLoading || anc.kind !== "cell") return;
    const cleanSheet = normalizeSheetName(anc.sheet);
    const cleanRange = anc.range ? String(anc.range).trim() : "";
    if (!cleanSheet && !cleanRange) return;
    try {
      let targetSheetName = cleanSheet;
      if (cleanSheet && Array.isArray(ctrl.sheets)) {
        const idx = ctrl.sheets.findIndex((s) => s.name.toLowerCase() === cleanSheet.toLowerCase());
        if (idx >= 0) {
          targetSheetName = ctrl.sheets[idx]!.name;
          ctrl.setActiveSheetIndex(idx);
        }
      }
      if (cleanRange) {
        ctrl.highlightRanges([sheetQualifiedRef(targetSheetName, cleanRange)], {
          autoScroll: true,
        });
        handleRef.current?.goTo?.(targetSheetName, cleanRange);
      }
    } catch {}
  };
}
export function attachViewerHandle(
  kind: "pptx",
  handleRef: RefObject<MountedHandle | undefined>,
  viewer: PptxViewer,
) {
  handleRef.current = {
    kind,
    destroy: () => viewer.destroy(),
    focusAnchor: (anc) => {
      const ctrl = viewer.getController();
      if (!ctrl || anc.kind !== "slide" || typeof anc.slide !== "number") return;
      void ctrl.goToSlide(Math.max(0, anc.slide - 1)).then(() => {
        if (anc.quote) {
          try {
            const hits = ctrl.search(String(anc.quote));
            const hit = hits.find((h) => h.slideIndex === anc.slide! - 1) ?? hits[0];
            if (hit)
              void ctrl.highlightSearchResult(hit, {
                backgroundColor: "rgba(250, 204, 21, 0.45)",
                borderColor: "transparent",
                boxShadow: "none",
                padding: 2,
                scrollIntoView: { block: "center" },
              });
          } catch {}
        }
      });
    },
  };
}
