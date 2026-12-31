import type { PptxViewer } from "@extend-ai/react-pptx/vanilla";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { MountedViewer, MountingPlace } from "./mounting-types";

const TOOLBAR_HEIGHT = 52;

export function mountSlides(
  library: typeof import("@extend-ai/react-pptx/vanilla"),
  { el, bytes, isCurrent, view }: MountingPlace,
): MountedViewer {
  const viewer = library.createPptxViewer(el, {
    source: bytes,
    height: Math.max(420, (el.clientHeight || 660) - TOOLBAR_HEIGHT),
    showToolbar: true,
    showThumbnails: true,
    showNotes: true,
    onSlideChange: (index) => {
      if (isCurrent()) view.setCurrentSlide(index + 1);
    },
  });
  const markReady = () => {
    const ctrl = viewer.getController();
    if (isCurrent() && ctrl && !ctrl.isLoading && ctrl.hasPresentation) view.setViewerReady(true);
  };
  const unsubscribe = viewer.subscribe(markReady);
  markReady();
  return {
    unsubscribe,
    handle: {
      kind: "pptx",
      destroy: () => viewer.destroy(),
      focusAnchor: (anchor) => focusSlide(viewer, anchor),
    },
  };
}

function focusSlide(viewer: PptxViewer, anchor: ReviewAnchor) {
  const ctrl = viewer.getController();
  if (!ctrl || anchor.kind !== "slide" || typeof anchor.slide !== "number") return;
  const index = anchor.slide - 1;
  void ctrl.goToSlide(Math.max(0, index)).then(() => {
    if (!anchor.quote) return;
    try {
      const hits = ctrl.search(String(anchor.quote));
      const hit = hits.find((h) => h.slideIndex === index) ?? hits[0];
      if (hit)
        void ctrl.highlightSearchResult(hit, {
          backgroundColor: "rgba(250, 204, 21, 0.45)",
          borderColor: "transparent",
          boxShadow: "none",
          padding: 2,
          scrollIntoView: { block: "center" },
        });
    } catch {}
  });
}
