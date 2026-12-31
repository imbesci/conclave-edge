import type { DocxVanillaViewerController } from "@extend-ai/react-docx/vanilla";
import { goToWords, paintWords } from "@/lib/citations/mark-in-page";
import { rowTexts } from "@/lib/files/doc-blocks";
import type { DocumentBlock, ReviewAnchor } from "@/lib/review/review-types";
import { readTextSelection } from "../read-text-selection";
import type { MountedViewer, MountingPlace } from "./mounting-types";

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function mountDocument(
  library: typeof import("@extend-ai/react-docx/vanilla"),
  { el, bytes, fileName, isCurrent, blocksRef, view, updateDirty }: MountingPlace,
): MountedViewer {
  const viewer = library.createDocxViewer(el, {
    file: bytes,
    fileName,
    mode: "read-only",
    height: "100%",
    defaultZoom: "automatic",
    loadingState: "",
    showTrackedChanges: true,
    showComments: true,
  });
  let firstRevision: number | null = null;
  let editing = false;
  let hasMargin = true;
  let latestJump = 0;

  const fitMargin = () => {
    const ctrl = viewer.getController();
    if (!ctrl || ctrl.isLoading) return;
    const needsMargin = editing || ctrl.trackedChanges.length > 0 || ctrl.comments.length > 0;
    if (needsMargin === hasMargin) return;
    hasMargin = needsMargin;
    viewer.setOptions({ showTrackedChanges: needsMargin, showComments: needsMargin });
  };

  const unsubscribe = viewer.subscribe(() => {
    if (!isCurrent()) return;
    const ctrl = viewer.getController();
    if (ctrl?.error) view.setInitError(ctrl.error.message);
    if (!ctrl || ctrl.isLoading) return;
    fitMargin();
    if (firstRevision === null) {
      firstRevision = ctrl.historyRevision;
      view.setViewerReady(true);
    } else {
      updateDirty(ctrl.canUndo || ctrl.historyRevision !== firstRevision);
    }
    readTextSelection(blocksRef, view.setSelectedAnchor, ctrl);
  });

  return {
    unsubscribe,
    handle: {
      kind: "docx",
      destroy: () => {
        latestJump++;
        paintWords(null);
        viewer.destroy();
      },
      setEditable: (on) => {
        editing = on;
        if (on) paintWords(null);
        fitMargin();
        viewer.setOptions({ mode: on ? "edit" : "read-only" });
      },
      exportBytes: async () => {
        const ctrl = viewer.getController();
        return ctrl ? new Blob([await ctrl.getDocxBytes()], { type: DOCX_TYPE }) : null;
      },
      focusAnchor: (anchor) => {
        const ctrl = viewer.getController();
        if (!ctrl || anchor.kind !== "paragraph" || !anchor.ref) return;
        const jump = () => {
          const mine = ++latestJump;
          return () => mine !== latestJump;
        };
        goToBlock(el, blocksRef.current, anchor, jump);
        selectBlock(ctrl, String(anchor.ref));
      },
    },
  };
}

function goToBlock(
  el: HTMLDivElement,
  blocks: DocumentBlock[],
  anchor: Extract<ReviewAnchor, { kind: "paragraph" }>,
  startJump: () => () => boolean,
) {
  const index = blocks.findIndex((block) => block.ref === anchor.ref);
  const block = blocks[index];
  if (!block) return;
  const paragraph = blocks.slice(0, index + 1).findLast((b) => /^p\d+$/.test(b.ref));
  void goToWords(
    el,
    {
      node: paragraph ? Number(paragraph.ref.slice(1)) : 0,
      share: index / blocks.length,
      block: block.text,
      words: String(anchor.quote || block.text),
      exact: paragraph?.ref === anchor.ref,
      row: rowTexts(blocks, block),
    },
    startJump(),
  );
}

function selectBlock(ctrl: DocxVanillaViewerController, ref: string) {
  const paragraph = /^p(\d+)$/.exec(ref);
  const cell = /^t(\d+)r(\d+)c(\d+)p(\d+)$/.exec(ref);
  try {
    if (paragraph) ctrl.selectParagraph(Number(paragraph[1]));
    else if (cell) ctrl.selectTableCell(Number(cell[1]), Number(cell[2]), Number(cell[3]));
  } catch {}
}
