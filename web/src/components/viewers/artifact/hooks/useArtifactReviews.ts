import { type ArtifactDetail, invalidateArtifactDetail, api } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { type ArtifactReview } from "@/lib/review/review-types";
import { typingInField } from "@/lib/format/typing-in-field";
import { type Dispatch, type SetStateAction, useEffect, useRef, useCallback, useState } from "react";

type UseArtifactReviewsOptions = {
  spaceId: string;
  artifactId: string;
  escapeDisabled: boolean;
  setDetail: Dispatch<SetStateAction<ArtifactDetail | undefined>>;
  requestClose: () => void;
};

export function useArtifactReviews({
  spaceId,
  artifactId,
  escapeDisabled,
  setDetail,
  requestClose,
}: UseArtifactReviewsOptions) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (escapeDisabled || e.defaultPrevented) return;
      if (e.key !== "Escape") return;
      if (document.querySelector('[data-testid="conclave-command-palette"]')) return;
      if (e.target instanceof Element && e.target.closest(".office-canvas")) return;
      if (typingInField(e.target)) return;
      e.preventDefault();
      requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [escapeDisabled, requestClose]);
  const loadSeqRef = useRef(0);
  const refreshComments = useCallback(async () => {
    const seq = loadSeqRef.current;
    invalidateArtifactDetail(artifactId);
    try {
      const fresh = await reviewApi.listComments(spaceId, artifactId);
      if (loadSeqRef.current !== seq) return;
      setDetail((d) => (d ? { ...d, comments: fresh } : d));
    } catch {}
  }, [spaceId, artifactId]);
  const [reviews, setReviews] = useState<ArtifactReview[]>([]);
  const reviewsRef = useRef<ArtifactReview[]>([]);
  const refreshReviews = useCallback(async () => {
    const seq = loadSeqRef.current;
    try {
      const fresh = await reviewApi.listReviews(spaceId, artifactId);
      if (loadSeqRef.current !== seq) return;
      setReviews(fresh);
      const done = fresh[0];
      const before = reviewsRef.current.find((r) => r.review_id === done?.review_id);
      if (done && done.status !== before?.status && (done.status === "done" || done.status === "stale")) {
        invalidateArtifactDetail(artifactId);
        const d = await api.artifactDetail(spaceId, artifactId, { fresh: true });
        if (loadSeqRef.current !== seq) return;
        setDetail(d);
      }
      reviewsRef.current = fresh;
    } catch {}
  }, [spaceId, artifactId]);
  return { loadSeqRef, refreshComments, reviews, setReviews, reviewsRef, refreshReviews };
}
