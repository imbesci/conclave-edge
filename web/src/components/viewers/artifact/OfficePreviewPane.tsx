import { type Artifact, type ArtifactComment, invalidateArtifactDetail } from "@/lib/api";
import type { DocumentBlock, ReviewAnchor } from "@/lib/review/review-types";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { toast } from "sonner";
import { OfficeViewer } from "../office/OfficeViewer";
import { type OfficeViewerHandle, type OfficeKind } from "../office/office-viewer-types";

type OfficePreviewPaneProps = {
  spaceId: string;
  onSelectArtifact: (artifactId: string) => void;
  onVersionSaved: ((created: Artifact) => void) | undefined;
  officeRef: RefObject<OfficeViewerHandle | null>;
  tab: "preview" | "comments";
  setOfficeAlive: Dispatch<SetStateAction<boolean>>;
  blocks: DocumentBlock[];
  focusAnchor: ReviewAnchor | null;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  comments: ArtifactComment[];
  mode: "docx" | "xlsx" | "pptx";
  handleSwitchVersion: (nextId: string) => void;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  handleClickCommentMark: (commentId: string) => void;
};
export function OfficePreviewPane({
  spaceId,
  onSelectArtifact,
  onVersionSaved,
  officeRef,
  tab,
  setOfficeAlive,
  blocks,
  focusAnchor,
  artifact,
  comments,
  mode,
  handleSwitchVersion,
  onRequestComment,
  handleClickCommentMark,
}: OfficePreviewPaneProps) {
  return (
    <div
      style={
        tab === "preview"
          ? { display: "flex", flexDirection: "column", flex: 1, minHeight: 0, height: "100%" }
          : { display: "none" }
      }
    >
      <OfficeViewer
        ref={officeRef}
        spaceId={spaceId}
        artifactId={artifact.artifact_id}
        fileName={artifact.name}
        kind={mode as OfficeKind}
        version={artifact.version ?? 1}
        comments={comments}
        blocks={blocks}
        focusAnchor={focusAnchor}
        onSaved={(created) => {
          invalidateArtifactDetail(artifact.artifact_id);
          invalidateArtifactDetail(created.artifact_id);
          setOfficeAlive(false);
          toast.success(`Saved ${created.name} as v${created.version ?? ""}`);
          onVersionSaved?.(created);
          onSelectArtifact(created.artifact_id);
        }}
        onOpenVersion={handleSwitchVersion}
        onRequestComment={onRequestComment}
        onClickCommentMark={handleClickCommentMark}
      />
    </div>
  );
}
