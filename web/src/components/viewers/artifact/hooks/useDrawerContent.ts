import { type ArtifactDetail, getCachedSpace, api, type Artifact } from "@/lib/api";
import { blockWithQuote, findable } from "@/lib/files/doc-blocks";
import { reviewApi } from "@/lib/review/review-api";
import { type DocumentBlock, type ReviewAnchor, type TrackedChange } from "@/lib/review/review-types";
import { prefetchDocument, preloadViewerForMode } from "@/lib/files/viewer-preload";
import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { useArtifactReviews } from "./useArtifactReviews";
import { effectiveRenderMode } from "../artifact-helpers";

export const MARKS_QUOTES = new Set(["markdown", "text", "json"]);
type FocusInitialLocationOptions = {
  initialPage: number | null;
  initialOrd: number | null;
  initialFocusAnchor: ReviewAnchor | null;
  highlight: string | null;
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  m: string;
  hasExtracted: boolean;
};
export function focusInitialLocation({
  initialPage,
  initialOrd,
  initialFocusAnchor,
  highlight,
  setTab,
  setFocusAnchor,
  m,
  hasExtracted,
}: FocusInitialLocationOptions) {
  if (m === "pdf" && !initialFocusAnchor && ((initialPage && initialPage >= 1) || highlight)) {
    setTab("preview");
  } else if (m === "pptx" && !initialFocusAnchor && initialPage && initialPage >= 1) {
    setFocusAnchor({
      kind: "slide",
      slide: initialPage,
      ...(highlight ? { quote: findable(highlight) } : {}),
    });
    setTab("preview");
  } else if (highlight && !initialFocusAnchor && (m === "docx" || MARKS_QUOTES.has(m))) {
    setTab("preview");
  } else if (initialFocusAnchor) {
    if (m === "xlsx" || m === "csv" || m === "docx" || m === "pptx") {
      setFocusAnchor({ ...initialFocusAnchor });
      setTab("preview");
    } else if (hasExtracted) {
      setTab("extracted");
    } else {
      setTab("preview");
    }
  } else if (
    ((initialPage && initialPage >= 1) || (initialOrd != null && initialOrd >= 0) || highlight) &&
    !hasExtracted
  ) {
    setTab("preview");
  }
}
type UseDrawerContentOptions = {
  spaceId: string;
  artifactId: string;
  initialPage: number | null;
  initialOrd: number | null;
  initialFocusAnchor: ReviewAnchor | null;
  initialCommentId: string | null;
  initialReviewId: string | null;
  highlight: string | null;
  jump: number;
  canDocReview: boolean;
  setDetail: Dispatch<SetStateAction<ArtifactDetail | undefined>>;
  detailRef: RefObject<ArtifactDetail | undefined>;
  setLoadedText: Dispatch<SetStateAction<string | null>>;
  artifactReviews: ReturnType<typeof useArtifactReviews>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  setOfficeAlive: Dispatch<SetStateAction<boolean>>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  setTextInexact: Dispatch<SetStateAction<boolean>>;
  setBlobUrl: Dispatch<SetStateAction<string | null>>;
};
export function useDrawerContent({
  spaceId,
  artifactId,
  initialPage,
  initialOrd,
  initialFocusAnchor,
  initialCommentId,
  initialReviewId,
  highlight,
  jump,
  canDocReview,
  setDetail,
  detailRef,
  setLoadedText,
  artifactReviews,
  setFocusAnchor,
  setLoading,
  setError,
  setTab,
  setOfficeAlive,
  setDirectEditorAlive,
  setTextInexact,
  setBlobUrl,
}: UseDrawerContentOptions) {
  const { loadSeqRef, setReviews, reviewsRef } = artifactReviews;

  const [blocks, setBlocks] = useState<DocumentBlock[]>([]);
  const [trackedChanges, setTrackedChanges] = useState<TrackedChange[]>([]);
  const [trackedLoading, setTrackedLoading] = useState(false);
  const [pendingAnchor, setPendingAnchor] = useState<ReviewAnchor | null>(null);
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(initialCommentId ?? null);
  useEffect(() => {
    if (!spaceId || !artifactId) return;
    const seq = ++loadSeqRef.current;

    setLoading(true);
    setError(undefined);
    setLoadedText(null);
    setTextInexact(false);
    setBlocks([]);
    setTrackedChanges([]);
    setPendingAnchor(null);
    setOfficeAlive(false);
    setDirectEditorAlive(false);
    setFocusAnchor(initialFocusAnchor ? { ...initialFocusAnchor } : null);
    setSelectedCommentId(initialCommentId ?? null);
    setBlobUrl(null);
    const initialTab =
      (initialCommentId || initialReviewId) && canDocReview
        ? "comments"
        : initialFocusAnchor
          ? "preview"
          : !highlight && ((initialPage && initialPage >= 1) || (initialOrd != null && initialOrd >= 0))
            ? "extracted"
            : "preview";
    setTab(initialTab);

    const knownFile = getCachedSpace(spaceId)?.files?.find((f) => f.artifact_id === artifactId);
    if (knownFile) {
      prefetchDocument(spaceId, artifactId, {
        kind: knownFile.render_mode || knownFile.kind,
        name: knownFile.name,
        sizeBytes: knownFile.size_bytes,
        prefetchBytes: initialTab === "preview",
      });
    }

    void (async () => {
      try {
        const d = await api.artifactDetail(spaceId, artifactId);
        if (loadSeqRef.current !== seq) return;
        setDetail(d);
        setLoading(false);

        const m = effectiveRenderMode(d.artifact);
        preloadViewerForMode(m);
        const hasExtracted = d.chunks.length > 0 || Boolean(d.artifact.uploaded_by);
        if (!initialCommentId && !initialReviewId) {
          focusInitialLocation({
            initialPage,
            initialOrd,
            initialFocusAnchor,
            highlight,
            setTab,
            setFocusAnchor,
            m,
            hasExtracted,
          });
        }
        if (canDocReview) {
          void reviewApi
            .listReviews(spaceId, artifactId)
            .then((rv) => {
              if (loadSeqRef.current !== seq) return;
              reviewsRef.current = rv;
              setReviews(rv);
            })
            .catch(() => undefined);
        }

        if (m === "docx" || m === "xlsx" || m === "pptx") {
          if (canDocReview) {
            void reviewApi
              .blocks(spaceId, artifactId)
              .then((res) => {
                if (loadSeqRef.current !== seq) return;
                setBlocks(res.blocks);
                if (m !== "docx" || !highlight || initialFocusAnchor || initialCommentId || initialReviewId)
                  return;
                const block = blockWithQuote(res.blocks, highlight);
                if (block) setFocusAnchor({ kind: "paragraph", ref: block.ref, quote: findable(highlight) });
                else showWordsInsteadRef.current(d.artifact);
              })
              .catch(() => {
                if (loadSeqRef.current === seq && m === "docx" && highlight)
                  showWordsInsteadRef.current(d.artifact);
              });
            if (m === "docx") {
              setTrackedLoading(true);
              void reviewApi
                .trackedChanges(spaceId, artifactId)
                .then((res) => {
                  if (loadSeqRef.current === seq) setTrackedChanges(res.changes);
                })
                .catch(() => undefined)
                .finally(() => {
                  if (loadSeqRef.current === seq) setTrackedLoading(false);
                });
            }
          } else if (m === "docx" && highlight) {
            showWordsInsteadRef.current(d.artifact);
          }
          return;
        }

        if (
          d.artifact.inline_content != null &&
          ["chart", "diagram", "mermaid", "html", "svg", "markdown", "csv", "json", "text"].includes(m)
        ) {
          setLoadedText(d.artifact.inline_content);
        }
      } catch (err) {
        if (loadSeqRef.current === seq) {
          setLoading(false);
          setError((err as Error).message || "You can't open this document.");
        }
      }
    })();
  }, [
    spaceId,
    artifactId,
    initialPage,
    initialOrd,
    initialFocusAnchor,
    initialCommentId,
    initialReviewId,
    highlight,
    jump,
  ]);
  const quoteMissedRef = useRef(-1);
  const showWordsInstead = (art: Artifact) => {
    if (quoteMissedRef.current === loadSeqRef.current) return;
    quoteMissedRef.current = loadSeqRef.current;
    if ((detailRef.current?.chunks.length ?? 0) > 0 || art.uploaded_by) setTab("extracted");
  };
  const showWordsInsteadRef = useRef(showWordsInstead);
  showWordsInsteadRef.current = showWordsInstead;
  return {
    blocks,
    trackedChanges,
    trackedLoading,
    pendingAnchor,
    setPendingAnchor,
    selectedCommentId,
    setSelectedCommentId,
    showWordsInstead,
  };
}
