import type { Person, ThreadModelPref, DiffResult, Artifact } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";

export type ArtifactDrawerHandle = {
  ifDiscardable: (proceed: () => void) => void;
};
export type ArtifactDrawerProps = {
  spaceId: string;
  me?: string;
  artifactId: string;
  initialPage?: number | null;
  initialOrd?: number | null;
  initialFocusAnchor?: ReviewAnchor | null;
  initialCommentId?: string | null;
  initialReviewId?: string | null;
  highlight?: string | null;
  jump?: number;
  people?: Person[];
  modelPref?: ThreadModelPref;
  liveRefreshTick?: number;
  escapeDisabled?: boolean;
  layout?: "split" | "panel" | "embedded";
  onClose: () => void;
  onSelectArtifact: (artifactId: string) => void;
  onCompareVersions?: (pair: { leftId: string; rightId: string }) => void;
  onShowDiffResult?: (diff: DiffResult) => void;
  onRevised?: (ev: { task_id: string }) => void;
  onVersionSaved?: (created: Artifact) => void;
  onLineage?: (artifactId: string) => void;
  onFullChange?: (full: boolean) => void;
};
