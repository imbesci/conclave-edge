import { effectiveRenderMode } from "@/components/viewers/artifact/artifact-helpers";
import type { DrawerTab } from "@/components/viewers/artifact/artifact-types";
import { api, type Artifact, type ArtifactDetail, getCachedSpace } from "@/lib/api";
import { blockWithQuote, findable } from "@/lib/files/doc-blocks";
import { prefetchDocument, preloadViewerForMode } from "@/lib/files/viewer-preload";
import { reviewApi } from "@/lib/review/review-api";
import type { ArtifactReview, DocumentBlock, ReviewAnchor, TrackedChange } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction } from "react";
import { focusInitialLocation, type InitialLocation } from "./initial-location";

const SHOWN_INLINE = new Set([
  "chart",
  "diagram",
  "mermaid",
  "html",
  "svg",
  "markdown",
  "csv",
  "json",
  "text",
]);
const OFFICE_MODES = new Set(["docx", "xlsx", "pptx"]);

export type DrawerLoading = {
  spaceId: string;
  artifactId: string;
  location: InitialLocation;
  canDocReview: boolean;
  isCurrent: () => boolean;
  showWordsInstead: (artifact: Artifact) => void;
  showReviews: (reviews: ArtifactReview[]) => void;
  setDetail: Dispatch<SetStateAction<ArtifactDetail | undefined>>;
  setLoadedText: Dispatch<SetStateAction<string | null>>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
  setTab: Dispatch<SetStateAction<DrawerTab>>;
  setBlocks: Dispatch<SetStateAction<DocumentBlock[]>>;
  setTrackedChanges: Dispatch<SetStateAction<TrackedChange[]>>;
  setTrackedLoading: Dispatch<SetStateAction<boolean>>;
};

export function prefetchKnownFile(spaceId: string, artifactId: string, prefetchBytes: boolean) {
  const known = getCachedSpace(spaceId)?.files?.find((f) => f.artifact_id === artifactId);
  if (!known) return;
  prefetchDocument(spaceId, artifactId, {
    kind: known.render_mode || known.kind,
    name: known.name,
    sizeBytes: known.size_bytes,
    prefetchBytes,
  });
}

export async function loadDrawerDocument(loading: DrawerLoading) {
  const { spaceId, artifactId, isCurrent, setLoading, setError } = loading;
  try {
    const detail = await api.artifactDetail(spaceId, artifactId);
    if (isCurrent()) showDocument(loading, detail);
  } catch (err) {
    if (!isCurrent()) return;
    setLoading(false);
    setError((err as Error).message || "You can't open this document.");
  }
}

function showDocument(loading: DrawerLoading, detail: ArtifactDetail) {
  const { location, canDocReview, setDetail, setLoading, setLoadedText } = loading;
  const { artifact } = detail;
  setDetail(detail);
  setLoading(false);

  const mode = effectiveRenderMode(artifact);
  preloadViewerForMode(mode);
  if (!location.initialCommentId && !location.initialReviewId) {
    const hasExtracted = detail.chunks.length > 0 || Boolean(artifact.uploaded_by);
    focusInitialLocation(location, { mode, hasExtracted }, loading);
  }
  if (canDocReview) loadReviews(loading);
  if (OFFICE_MODES.has(mode)) {
    showOfficeDocument(loading, artifact, mode);
  } else if (artifact.inline_content != null && SHOWN_INLINE.has(mode)) {
    setLoadedText(artifact.inline_content);
  }
}

function showOfficeDocument(loading: DrawerLoading, artifact: Artifact, mode: string) {
  if (loading.canDocReview) {
    loadBlocks(loading, artifact, mode);
    if (mode === "docx") loadTrackedChanges(loading);
  } else if (mode === "docx" && loading.location.highlight) {
    loading.showWordsInstead(artifact);
  }
}

function loadReviews({ spaceId, artifactId, isCurrent, showReviews }: DrawerLoading) {
  void reviewApi
    .listReviews(spaceId, artifactId)
    .then((reviews) => {
      if (isCurrent()) showReviews(reviews);
    })
    .catch(() => undefined);
}

function loadBlocks(loading: DrawerLoading, artifact: Artifact, mode: string) {
  const { spaceId, artifactId, isCurrent, location, setBlocks, setFocusAnchor, showWordsInstead } = loading;
  const { highlight, initialFocusAnchor, initialCommentId, initialReviewId } = location;
  void reviewApi
    .blocks(spaceId, artifactId)
    .then(({ blocks }) => {
      if (!isCurrent()) return;
      setBlocks(blocks);
      if (mode !== "docx" || !highlight || initialFocusAnchor || initialCommentId || initialReviewId) return;
      const block = blockWithQuote(blocks, highlight);
      if (block) setFocusAnchor({ kind: "paragraph", ref: block.ref, quote: findable(highlight) });
      else showWordsInstead(artifact);
    })
    .catch(() => {
      if (isCurrent() && mode === "docx" && highlight) showWordsInstead(artifact);
    });
}

function loadTrackedChanges(loading: DrawerLoading) {
  const { spaceId, artifactId, isCurrent, setTrackedChanges, setTrackedLoading } = loading;
  setTrackedLoading(true);
  void reviewApi
    .trackedChanges(spaceId, artifactId)
    .then(({ changes }) => {
      if (isCurrent()) setTrackedChanges(changes);
    })
    .catch(() => undefined)
    .finally(() => {
      if (isCurrent()) setTrackedLoading(false);
    });
}
