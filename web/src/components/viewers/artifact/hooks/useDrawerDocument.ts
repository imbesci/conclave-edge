import type { ChartSpec } from "@/lib/api";
import { parseChartSpec } from "@/lib/files/chart-spec";
import { useMemo } from "react";
import type { ArtifactDrawerProps } from "../artifact-drawer-props";
import { effectiveRenderMode } from "../artifact-helpers";
import { useDrawerState } from "./useDrawerState";
import { useDrawerPreview } from "./useDrawerPreview";

export const DIRECT_EDIT_MODES = new Set([
  "markdown",
  "chart",
  "html",
  "svg",
  "mermaid",
  "text",
  "csv",
  "json",
]);

function useChartSpec(
  mode: ReturnType<typeof effectiveRenderMode>,
  textContent: string | undefined,
): ChartSpec | undefined {
  return useMemo(() => {
    if (mode !== "chart" || !textContent) return undefined;
    return parseChartSpec(textContent) ?? undefined;
  }, [mode, textContent]);
}

export function useDrawerDocument(
  props: ArtifactDrawerProps,
  drawerState: ReturnType<typeof useDrawerState>,
) {
  const {
    closed,
    canInBrowserEditing,
    canDocReview,
    detail,
    setDetail,
    detailRef,
    loadedText,
    setLoadedText,
    textContent,
    artifactReviews,
    refreshCommentsRef,
    refreshReviewsRef,
    setFocusAnchor,
    loading,
    setLoading,
    error,
    setError,
    tab,
    setTab,
    setOfficeAlive,
    setDirectEditorAlive,
  } = drawerState;
  const {
    spaceId,
    artifactId,
    initialPage = null,
    initialOrd = null,
    initialFocusAnchor = null,
    initialCommentId = null,
    initialReviewId = null,
    highlight = null,
    jump = 0,
    liveRefreshTick = 0,
  } = props;
  const drawerPreview = useDrawerPreview({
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
  });
  const { failedContentId, contentLoading } = drawerPreview;
  const artifact = detail?.artifact;
  const versions = detail?.versions ?? [];
  const chunks = detail?.chunks ?? [];
  const comments = detail?.comments ?? [];
  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );
  const openArtifact = loading || error ? undefined : artifact;
  const mode = effectiveRenderMode(artifact);
  const isOffice = mode === "docx" || mode === "xlsx" || mode === "pptx";
  const textFailed = mode !== "image" && failedContentId === artifactId;
  const canDirectEdit = canInBrowserEditing && DIRECT_EDIT_MODES.has(mode) && !contentLoading && !closed;
  const chartSpec = useChartSpec(mode, textContent);
  return {
    drawerPreview,
    artifact,
    versions,
    chunks,
    comments,
    openComments,
    openArtifact,
    mode,
    isOffice,
    textFailed,
    canDirectEdit,
    chartSpec,
  };
}
