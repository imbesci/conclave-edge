import type { Artifact, ArtifactComment } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { type ArtifactReview, type SourceDocumentCandidate } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

export const APPLYABLE_MODES = new Set([
  "docx",
  "xlsx",
  "pptx",
  "markdown",
  "html",
  "svg",
  "mermaid",
  "chart",
  "text",
  "csv",
  "json",
]);
type UseApplyTargetOptions = {
  spaceId: string;
  artifact: Artifact;
  mode: string;
  reviews: ArtifactReview[];
  selectedCommentId: string | null;
  openComments: ArtifactComment[];
  setCheckedIds: Dispatch<SetStateAction<Set<string>>>;
};
export function useApplyTarget({
  spaceId,
  artifact,
  mode,
  reviews,
  selectedCommentId,
  openComments,
  setCheckedIds,
}: UseApplyTargetOptions) {
  useEffect(() => {
    const valid = new Set(openComments.map((c) => c.comment_id));
    setCheckedIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [openComments]);
  const [sourceDocs, setSourceDocs] = useState<SourceDocumentCandidate[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");
  useEffect(() => {
    if (mode !== "pdf") {
      setSourceDocs([]);
      setSelectedSourceId("");
      return;
    }
    let alive = true;
    void reviewApi
      .sourceDocuments(spaceId, artifact.artifact_id)
      .then((docs) => {
        if (!alive) return;
        setSourceDocs(docs);
        setSelectedSourceId((prev) =>
          docs.some((d) => d.artifact_id === prev) ? prev : (docs[0]?.artifact_id ?? ""),
        );
      })
      .catch(() => alive && setSourceDocs([]));
    return () => {
      alive = false;
    };
  }, [spaceId, artifact.artifact_id, mode]);
  const latestReview = reviews[0] ?? null;
  const activeReview = reviews.find((r) => ["running", "ready", "applying"].includes(r.status)) ?? null;
  const canApplyDirectly = APPLYABLE_MODES.has(mode);
  const canApplyToSource = mode === "pdf" && sourceDocs.length > 0;
  const canApply = canApplyDirectly || canApplyToSource;
  useEffect(() => {
    if (selectedCommentId) {
      document
        .getElementById(`review-cmt-${selectedCommentId}`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [selectedCommentId]);
  return {
    sourceDocs,
    selectedSourceId,
    setSelectedSourceId,
    latestReview,
    activeReview,
    canApplyToSource,
    canApply,
  };
}
