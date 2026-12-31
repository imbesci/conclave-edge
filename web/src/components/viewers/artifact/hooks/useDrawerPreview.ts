import type { ArtifactDetail } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import { type Dispatch, type SetStateAction, type RefObject, useState, useEffect } from "react";
import { useArtifactContent } from "./useArtifactContent";
import { useArtifactReviews } from "./useArtifactReviews";
import { useDrawerContent } from "./useDrawerContent";

type UseDrawerPreviewOptions = {
  spaceId: string;
  artifactId: string;
  initialPage: number | null;
  initialOrd: number | null;
  initialFocusAnchor: ReviewAnchor | null;
  initialCommentId: string | null;
  initialReviewId: string | null;
  highlight: string | null;
  jump: number;
  liveRefreshTick: number;
  canDocReview: boolean;
  detail: ArtifactDetail | undefined;
  setDetail: Dispatch<SetStateAction<ArtifactDetail | undefined>>;
  detailRef: RefObject<ArtifactDetail | undefined>;
  loadedText: string | null;
  setLoadedText: Dispatch<SetStateAction<string | null>>;
  artifactReviews: ReturnType<typeof useArtifactReviews>;
  refreshCommentsRef: RefObject<() => Promise<void>>;
  refreshReviewsRef: RefObject<() => Promise<void>>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  setOfficeAlive: Dispatch<SetStateAction<boolean>>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
};

export function useDrawerPreview({
  spaceId,
  artifactId,
  initialPage,
  initialOrd,
  initialFocusAnchor,
  initialCommentId,
  initialReviewId,
  highlight,
  jump,
  liveRefreshTick,
  canDocReview,
  detail,
  setDetail,
  detailRef,
  loadedText,
  setLoadedText,
  artifactReviews,
  refreshCommentsRef,
  refreshReviewsRef,
  setFocusAnchor,
  setLoading,
  setError,
  tab,
  setTab,
  setOfficeAlive,
  setDirectEditorAlive,
}: UseDrawerPreviewOptions) {
  const { loadSeqRef, refreshComments, reviews, refreshReviews } = artifactReviews;

  const [textInexact, setTextInexact] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const {
    blocks,
    trackedChanges,
    trackedLoading,
    pendingAnchor,
    setPendingAnchor,
    selectedCommentId,
    setSelectedCommentId,
    showWordsInstead,
  } = useDrawerContent({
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
  });
  const { failedContentId, setContentTry, contentLoading } = useArtifactContent({
    artifactId,
    detail,
    loadedText,
    setLoadedText,
    loadSeqRef,
    tab,
    setTextInexact,
    blobUrl,
    setBlobUrl,
  });
  useEffect(() => {
    if (liveRefreshTick === 0 || !detailRef.current) return;
    void refreshCommentsRef.current();
    void refreshReviewsRef.current();
  }, [liveRefreshTick]);
  const pollMs = reviews.some((r) => r.status === "running" || r.status === "applying")
    ? 2000
    : reviews.some((r) => r.status === "ready")
      ? 20000
      : 0;
  useEffect(() => {
    if (!pollMs) return;
    return startVisibleInterval(() => {
      void refreshReviews();
      void refreshComments();
    }, pollMs);
  }, [pollMs, refreshReviews, refreshComments]);
  return {
    textInexact,
    blobUrl,
    blocks,
    trackedChanges,
    trackedLoading,
    pendingAnchor,
    setPendingAnchor,
    selectedCommentId,
    setSelectedCommentId,
    showWordsInstead,
    failedContentId,
    setContentTry,
    contentLoading,
  };
}
