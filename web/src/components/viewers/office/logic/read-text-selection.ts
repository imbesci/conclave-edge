import type { DocumentBlock, ReviewAnchor } from "@/lib/review/review-types";
import type { DocxVanillaViewerController } from "@extend-ai/react-docx/vanilla";
import type { RefObject, Dispatch, SetStateAction } from "react";

export function readTextSelection(
  blocksRef: RefObject<DocumentBlock[]>,
  setSelectedAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>,
  ctrl: DocxVanillaViewerController,
) {
  const range = ctrl.activeTextRange;
  const sel = ctrl.selection;
  let refStr = "";
  let startOff: number | undefined;
  let endOff: number | undefined;
  if (range?.start?.location) {
    const loc = range.start.location;
    refStr =
      loc.kind === "paragraph"
        ? `p${loc.nodeIndex}`
        : `t${loc.tableIndex}r${loc.rowIndex}c${loc.cellIndex}p${loc.paragraphIndex}`;
    if (
      range.end?.location &&
      range.end.location.kind === loc.kind &&
      range.end.offset !== range.start.offset
    ) {
      startOff = Math.min(range.start.offset, range.end.offset);
      endOff = Math.max(range.start.offset, range.end.offset);
    }
  } else if (sel) {
    refStr =
      sel.kind === "paragraph"
        ? `p${sel.nodeIndex}`
        : `t${sel.tableIndex}r${sel.rowIndex}c${sel.cellIndex}p0`;
  }
  if (refStr) {
    const block = blocksRef.current.find((b) => b.ref === refStr);
    const domSel = window.getSelection()?.toString()?.trim() || "";
    const quote =
      domSel ||
      (block && startOff !== undefined && endOff !== undefined
        ? block.text.slice(startOff, endOff)
        : block?.text.slice(0, 220)) ||
      "";
    setSelectedAnchor({
      kind: "paragraph",
      ref: refStr,
      ...(startOff !== undefined && endOff !== undefined && endOff > startOff
        ? { start: startOff, end: endOff }
        : {}),
      ...(quote ? { quote: quote.slice(0, 400) } : {}),
    });
  }
}
