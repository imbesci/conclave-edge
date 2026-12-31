import type { DrawerTab } from "@/components/viewers/artifact/artifact-types";
import { findable } from "@/lib/files/doc-blocks";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction } from "react";

const MARKS_QUOTES = new Set(["markdown", "text", "json"]);
const OPENS_AT_ANCHOR = new Set(["xlsx", "csv", "docx", "pptx"]);

export type InitialLocation = {
  initialPage: number | null;
  initialOrd: number | null;
  initialFocusAnchor: ReviewAnchor | null;
  initialCommentId: string | null;
  initialReviewId: string | null;
  highlight: string | null;
};
type LocationSetters = {
  setTab: Dispatch<SetStateAction<DrawerTab>>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
};

function hasPage({ initialPage }: InitialLocation): boolean {
  return Boolean(initialPage && initialPage >= 1);
}

function hasPlace(location: InitialLocation): boolean {
  return hasPage(location) || (location.initialOrd != null && location.initialOrd >= 0);
}

export function firstTab(location: InitialLocation, canDocReview: boolean): DrawerTab {
  const { initialCommentId, initialReviewId, initialFocusAnchor, highlight } = location;
  if ((initialCommentId || initialReviewId) && canDocReview) return "comments";
  if (initialFocusAnchor || highlight) return "preview";
  return hasPlace(location) ? "extracted" : "preview";
}

export function focusInitialLocation(
  location: InitialLocation,
  { mode, hasExtracted }: { mode: string; hasExtracted: boolean },
  { setTab, setFocusAnchor }: LocationSetters,
) {
  const { initialPage, initialFocusAnchor, highlight } = location;
  if (initialFocusAnchor) {
    if (OPENS_AT_ANCHOR.has(mode)) setFocusAnchor({ ...initialFocusAnchor });
    setTab(OPENS_AT_ANCHOR.has(mode) || !hasExtracted ? "preview" : "extracted");
    return;
  }
  if (mode === "pptx" && hasPage(location)) {
    const quote = highlight ? { quote: findable(highlight) } : {};
    setFocusAnchor({ kind: "slide", slide: initialPage!, ...quote });
    setTab("preview");
    return;
  }
  const marksThePlace =
    mode === "pdf"
      ? hasPage(location) || Boolean(highlight)
      : Boolean(highlight) && (mode === "docx" || MARKS_QUOTES.has(mode));
  const nothingExtracted = (hasPlace(location) || Boolean(highlight)) && !hasExtracted;
  if (marksThePlace || nothingExtracted) setTab("preview");
}
