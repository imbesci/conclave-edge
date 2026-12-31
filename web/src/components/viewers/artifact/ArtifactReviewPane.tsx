import type {
  Artifact,
  ArtifactComment,
  ArtifactDetail,
  ChartSpec,
  Person,
  ThreadModelPref,
} from "@/lib/api";
import type { ReviewAnchor, TrackedChange } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction } from "react";
import { ExtractedTextTab } from "../../grids/extracted-text/ExtractedTextTab";
import { CommentsPanel } from "../../review/comments/CommentsPanel";
import { TrackedChangesPanel } from "../../review/tracked-changes/TrackedChangesPanel";
import { WorkbookCheckPanel } from "../../verification/artifact/WorkbookCheckPanel";
import type { effectiveRenderMode } from "./artifact-helpers";
import type { DrawerTab } from "./artifact-types";
import type { useArtifactReviews } from "./hooks/useArtifactReviews";
import type { useCommentMarks } from "./hooks/useCommentMarks";
import type { useDrawerPreview } from "./hooks/useDrawerPreview";
import type { useVersionSwitching } from "./hooks/useVersionSwitching";

type ArtifactReviewPaneProps = {
  spaceId: string;
  me: string;
  artifact: Artifact;
  mode: ReturnType<typeof effectiveRenderMode>;
  tab: DrawerTab;
  setTab: Dispatch<SetStateAction<DrawerTab>>;
  canDocReview: boolean;
  canVerification: boolean;
  initialPage: number | null;
  initialOrd: number | null;
  highlight: string | null;
  chunks: NonNullable<ArtifactDetail["chunks"]>;
  versions: NonNullable<ArtifactDetail["versions"]>;
  comments: ArtifactComment[];
  people: Person[];
  textContent: string;
  chartSpec: ChartSpec | undefined;
  modelPref: ThreadModelPref | undefined;
  drawerPreview: ReturnType<typeof useDrawerPreview>;
  artifactReviews: ReturnType<typeof useArtifactReviews>;
  versionSwitching: ReturnType<typeof useVersionSwitching>;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  onSelectComment: ReturnType<typeof useCommentMarks>["handleSelectComment"];
  onVersionSaved: ((created: Artifact) => void) | undefined;
  onSelectArtifact: (artifactId: string) => void;
  onCompareVersions: ((pair: { leftId: string; rightId: string }) => void) | undefined;
};

type ReviewTrackedChangesProps = {
  spaceId: string;
  artifact: Artifact;
  setTab: Dispatch<SetStateAction<DrawerTab>>;
  onVersionSaved: ((created: Artifact) => void) | undefined;
  onSelectArtifact: (artifactId: string) => void;
  trackedChanges: TrackedChange[];
  trackedLoading: boolean;
  handleSwitchVersion: (nextId: string) => void;
};

function ReviewTrackedChanges({
  spaceId,
  artifact,
  setTab,
  onVersionSaved,
  onSelectArtifact,
  trackedChanges,
  trackedLoading,
  handleSwitchVersion,
}: ReviewTrackedChangesProps) {
  return (
    <TrackedChangesPanel
      spaceId={spaceId}
      artifactId={artifact.artifact_id}
      version={artifact.version ?? 1}
      changes={trackedChanges}
      loading={trackedLoading}
      onSettled={(created) => {
        onVersionSaved?.(created);
        onSelectArtifact(created.artifact_id);
        setTab("preview");
      }}
      onOpenVersion={handleSwitchVersion}
    />
  );
}

type ReviewWorkbookCheckProps = {
  artifact: Artifact;
  setFocusAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  handleSwitchTab: (next: DrawerTab, then?: () => void) => void;
};

function ReviewWorkbookCheck({ artifact, setFocusAnchor, handleSwitchTab }: ReviewWorkbookCheckProps) {
  return (
    <WorkbookCheckPanel
      artifactId={artifact.artifact_id}
      onJumpToCell={(sheet, cell) => {
        handleSwitchTab("preview", () =>
          setFocusAnchor({
            kind: "cell",
            ...(sheet ? { sheet } : {}),
            range: cell || "",
          }),
        );
      }}
    />
  );
}

export function ArtifactReviewPane({
  spaceId,
  me,
  artifact,
  mode,
  tab,
  setTab,
  canDocReview,
  canVerification,
  initialPage,
  initialOrd,
  highlight,
  chunks,
  versions,
  comments,
  people,
  textContent,
  chartSpec,
  modelPref,
  drawerPreview,
  artifactReviews,
  versionSwitching,
  setFocusAnchor,
  onRequestComment,
  onSelectComment,
  onVersionSaved,
  onSelectArtifact,
  onCompareVersions,
}: ArtifactReviewPaneProps) {
  const { trackedChanges, trackedLoading, blocks, pendingAnchor, setPendingAnchor, selectedCommentId } =
    drawerPreview;
  const { reviews, refreshComments, refreshReviews } = artifactReviews;
  const { handleSwitchTab, handleSwitchVersion } = versionSwitching;

  return (
    <>
      {canDocReview && tab === "changes" && mode === "docx" && (
        <ReviewTrackedChanges
          spaceId={spaceId}
          artifact={artifact}
          setTab={setTab}
          onVersionSaved={onVersionSaved}
          onSelectArtifact={onSelectArtifact}
          trackedChanges={trackedChanges}
          trackedLoading={trackedLoading}
          handleSwitchVersion={handleSwitchVersion}
        />
      )}

      {tab === "extracted" && (
        <ExtractedTextTab
          spaceId={spaceId}
          artifactId={artifact.artifact_id}
          mode={mode}
          initialPage={initialPage}
          initialOrd={initialOrd}
          highlight={highlight}
          fallbackChunks={chunks}
          onRequestComment={onRequestComment}
        />
      )}

      {canVerification && tab === "formulas" && mode === "xlsx" && (
        <ReviewWorkbookCheck
          artifact={artifact}
          setFocusAnchor={setFocusAnchor}
          handleSwitchTab={handleSwitchTab}
        />
      )}

      {canDocReview && tab === "comments" && (
        <CommentsPanel
          spaceId={spaceId}
          me={me}
          artifact={artifact}
          mode={mode}
          versions={versions}
          comments={comments}
          reviews={reviews}
          people={people}
          textContent={textContent}
          blocks={blocks}
          chartSpec={chartSpec}
          modelPref={modelPref}
          pendingAnchor={pendingAnchor}
          selectedCommentId={selectedCommentId}
          onClearPendingAnchor={() => setPendingAnchor(null)}
          onSelectComment={onSelectComment}
          onCommentsChanged={() => void refreshComments()}
          onReviewsChanged={() => void refreshReviews()}
          onOpenVersion={handleSwitchVersion}
          onCompareVersions={onCompareVersions}
        />
      )}
    </>
  );
}
