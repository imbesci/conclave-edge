import { firstTab, type InitialLocation } from "../logic/initial-location";
import { loadDrawerDocument, prefetchKnownFile } from "../logic/load-drawer-document";
import type { DrawerTab } from "@/components/viewers/artifact/artifact-types";
import { type ArtifactDetail, type Artifact } from "@/lib/api";
import { type DocumentBlock, type ReviewAnchor, type TrackedChange } from "@/lib/review/review-types";
import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { useArtifactReviews } from "./useArtifactReviews";

type UseDrawerContentOptions = InitialLocation & {
  spaceId: string;
  artifactId: string;
  jump: number;
  canDocReview: boolean;
  setDetail: Dispatch<SetStateAction<ArtifactDetail | undefined>>;
  detailRef: RefObject<ArtifactDetail | undefined>;
  setLoadedText: Dispatch<SetStateAction<string | null>>;
  artifactReviews: ReturnType<typeof useArtifactReviews>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
  setTab: Dispatch<SetStateAction<DrawerTab>>;
  setOfficeAlive: Dispatch<SetStateAction<boolean>>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  setTextInexact: Dispatch<SetStateAction<boolean>>;
  setBlobUrl: Dispatch<SetStateAction<string | null>>;
};
type UseContentLoadingOptions = {
  options: UseDrawerContentOptions;
  setBlocks: Dispatch<SetStateAction<DocumentBlock[]>>;
  setTrackedChanges: Dispatch<SetStateAction<TrackedChange[]>>;
  setTrackedLoading: Dispatch<SetStateAction<boolean>>;
  setPendingAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  setSelectedCommentId: Dispatch<SetStateAction<string | null>>;
};

type ClearOldDocumentOptions = {
  options: UseContentLoadingOptions["options"];
  setBlocks: Dispatch<SetStateAction<DocumentBlock[]>>;
  setTrackedChanges: Dispatch<SetStateAction<TrackedChange[]>>;
  setPendingAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  setSelectedCommentId: Dispatch<SetStateAction<string | null>>;
};

function clearOldDocument({
  options,
  setBlocks,
  setTrackedChanges,
  setPendingAnchor,
  setSelectedCommentId,
}: ClearOldDocumentOptions) {
  const {
    spaceId,
    artifactId,
    initialPage,
    initialOrd,
    initialFocusAnchor,
    initialCommentId,
    initialReviewId,
    highlight,
    canDocReview,
    setLoadedText,
    setFocusAnchor,
    setLoading,
    setError,
    setTab,
    setOfficeAlive,
    setDirectEditorAlive,
    setTextInexact,
    setBlobUrl,
  } = options;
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
  const location = {
    initialPage,
    initialOrd,
    initialFocusAnchor,
    initialCommentId,
    initialReviewId,
    highlight,
  };
  const initialTab = firstTab(location, canDocReview);
  setTab(initialTab);
  prefetchKnownFile(spaceId, artifactId, initialTab === "preview");
  return location;
}

function useContentLoading({
  options,
  setBlocks,
  setTrackedChanges,
  setTrackedLoading,
  setPendingAnchor,
  setSelectedCommentId,
}: UseContentLoadingOptions) {
  const {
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
    setFocusAnchor,
    setLoading,
    setError,
    setTab,
    artifactReviews,
  } = options;
  const { loadSeqRef, setReviews, reviewsRef } = artifactReviews;
  useEffect(() => {
    if (!spaceId || !artifactId) return;
    const seq = ++loadSeqRef.current;

    const location = clearOldDocument({
      options,
      setBlocks,
      setTrackedChanges,
      setPendingAnchor,
      setSelectedCommentId,
    });

    void loadDrawerDocument({
      spaceId,
      artifactId,
      location,
      canDocReview,
      isCurrent: () => loadSeqRef.current === seq,
      showWordsInstead: (artifact) => showWordsInsteadRef.current(artifact),
      showReviews: (reviews) => {
        reviewsRef.current = reviews;
        setReviews(reviews);
      },
      setDetail,
      setLoadedText,
      setFocusAnchor,
      setLoading,
      setError,
      setTab,
      setBlocks,
      setTrackedChanges,
      setTrackedLoading,
    });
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
  return showWordsInstead;
}

export function useDrawerContent(options: UseDrawerContentOptions) {
  const { initialCommentId } = options;

  const [blocks, setBlocks] = useState<DocumentBlock[]>([]);
  const [trackedChanges, setTrackedChanges] = useState<TrackedChange[]>([]);
  const [trackedLoading, setTrackedLoading] = useState(false);
  const [pendingAnchor, setPendingAnchor] = useState<ReviewAnchor | null>(null);
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(initialCommentId ?? null);
  const showWordsInstead = useContentLoading({
    options,
    setBlocks,
    setTrackedChanges,
    setTrackedLoading,
    setPendingAnchor,
    setSelectedCommentId,
  });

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
