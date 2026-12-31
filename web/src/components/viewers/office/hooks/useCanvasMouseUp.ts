import type { ArtifactComment } from "@/lib/api";
import { findQuote } from "@/lib/citations/quote";
import type { ReviewAnchor, DocumentBlock } from "@/lib/review/review-types";
import { type RefObject, type Dispatch, type SetStateAction, useEffect } from "react";
import { sheetQualifiedRef } from "../office-viewer-helpers";
import type { OfficeKind, MountedHandle } from "../office-viewer-types";

type UseCanvasMouseUpOptions = {
  kind: OfficeKind;
  focusAnchor: ReviewAnchor | null;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  isDark: boolean;
  blocksRef: RefObject<DocumentBlock[]>;
  openComments: ArtifactComment[];
  mountRef: RefObject<HTMLDivElement | null>;
  handleRef: RefObject<MountedHandle | undefined>;
  loading: boolean;
  viewerReady: boolean;
  setSelectedAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  currentSlide: number;
};
export function useCanvasMouseUp({
  kind,
  focusAnchor,
  onRequestComment,
  isDark,
  blocksRef,
  openComments,
  mountRef,
  handleRef,
  loading,
  viewerReady,
  setSelectedAnchor,
  currentSlide,
}: UseCanvasMouseUpOptions) {
  useEffect(() => {
    handleRef.current?.setDark?.(isDark);
  }, [isDark]);
  useEffect(() => {
    if (kind !== "xlsx" || loading || !viewerReady) return;
    if (focusAnchor?.kind === "cell" && (focusAnchor.range || focusAnchor.sheet)) return;
    const refs = openComments
      .filter((c) => c.anchor?.kind === "cell" && c.anchor.range)
      .map((c) => sheetQualifiedRef(c.anchor.sheet, String(c.anchor.range)));
    handleRef.current?.highlightCells?.(refs, false);
  }, [kind, loading, viewerReady, openComments, focusAnchor]);
  useEffect(() => {
    if (!focusAnchor || loading || !viewerReady) return;
    handleRef.current?.focusAnchor?.(focusAnchor);
  }, [focusAnchor, loading, viewerReady]);
  const handleCanvasMouseUp = () => {
    if (!onRequestComment || loading) return;
    const sel = window.getSelection();
    const text = sel?.toString()?.trim() || "";
    if (!text || !mountRef.current || !sel?.anchorNode || !mountRef.current.contains(sel.anchorNode)) {
      return;
    }
    if (kind === "docx") {
      const matched = blocksRef.current.find((b) => findQuote(b.text, text));
      if (matched) {
        const hit = findQuote(matched.text, text);
        setSelectedAnchor({
          kind: "paragraph",
          ref: matched.ref,
          quote: text.slice(0, 400),
          ...(hit ? { start: hit[0], end: hit[1] } : {}),
        });
      }
    } else if (kind === "pptx") {
      setSelectedAnchor({
        kind: "slide",
        slide: currentSlide,
        quote: text.slice(0, 400),
      });
    }
  };
  return handleCanvasMouseUp;
}
