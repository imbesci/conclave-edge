import type {
  Artifact,
  ArtifactVersion,
  ArtifactComment,
  Person,
  ChartSpec,
  ThreadModelPref,
} from "@/lib/api";
import type { ArtifactReview, DocumentBlock, ReviewAnchor } from "@/lib/review/review-types";

export type CommentsPanelProps = {
  spaceId: string;
  me: string;
  artifact: Artifact;
  mode: string;
  versions: ArtifactVersion[];
  comments: ArtifactComment[];
  reviews: ArtifactReview[];
  people: Person[];
  textContent?: string;
  blocks?: DocumentBlock[];
  chartSpec?: ChartSpec;
  modelPref?: ThreadModelPref;
  pendingAnchor: ReviewAnchor | null;
  selectedCommentId: string | null;
  onClearPendingAnchor: () => void;
  onSelectComment: (comment: ArtifactComment) => void;
  onCommentsChanged: () => void;
  onReviewsChanged: () => void;
  onOpenVersion: (artifactId: string) => void;
  onCompareVersions?: (pair: { leftId: string; rightId: string }) => void;
};
