import type { Artifact, ArtifactVersion, ChunkRow, ArtifactComment } from "@/lib/api";
import type { TrackedChange } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { FileDiff, Pencil } from "lucide-react";

type ArtifactTabsProps = {
  canDocReview: boolean;
  canVerification: boolean;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  trackedChanges: TrackedChange[];
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  chunks: ChunkRow[];
  openComments: ArtifactComment[];
  mode: string;
  canDirectEdit: boolean;
  handleSwitchTab: (
    next: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments",
    then?: () => void,
  ) => void;
  handleSwitchVersion: (nextId: string) => void;
};
export function ArtifactTabs({
  canDocReview,
  canVerification,
  tab,
  trackedChanges,
  artifact,
  versions,
  chunks,
  openComments,
  mode,
  canDirectEdit,
  handleSwitchTab,
  handleSwitchVersion,
}: ArtifactTabsProps) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-initial sm:flex-wrap">
      <div className="tab-strip compact max-sm:flex-initial max-sm:shrink max-sm:min-w-0">
        <button
          type="button"
          className={cn(tab === "preview" && "on")}
          onClick={() => handleSwitchTab("preview")}
        >
          Preview
        </button>
        {canDirectEdit && (
          <button
            type="button"
            className={cn(tab === "edit" && "on")}
            onClick={() => handleSwitchTab("edit")}
            data-testid="artifact-edit-tab"
          >
            <Pencil size={12} />
            Edit
          </button>
        )}
        {canDocReview && mode === "docx" && trackedChanges.length > 0 && (
          <button
            type="button"
            className={cn(tab === "changes" && "on")}
            onClick={() => handleSwitchTab("changes")}
            data-testid="artifact-tracked-tab"
          >
            <FileDiff size={12} />
            Tracked ({trackedChanges.length})
          </button>
        )}
        {(chunks.length > 0 || Boolean(artifact.uploaded_by)) && (
          <button
            type="button"
            className={cn(tab === "extracted" && "on")}
            aria-label="Extracted text"
            onClick={() => handleSwitchTab("extracted")}
          >
            <span>
              Extracted<span className="max-sm:hidden"> text</span>
            </span>
          </button>
        )}
        {canVerification && mode === "xlsx" && (
          <button
            type="button"
            className={cn(tab === "formulas" && "on")}
            onClick={() => handleSwitchTab("formulas")}
          >
            Formula check
          </button>
        )}
        {canDocReview && (
          <button
            type="button"
            className={cn(tab === "comments" && "on")}
            onClick={() => handleSwitchTab("comments")}
            data-testid="artifact-comments-tab"
          >
            Comments
            {openComments.length > 0 && <span className="seg-count">{openComments.length}</span>}
          </button>
        )}
      </div>

      {versions.length > 1 && (
        <select
          aria-label="Select document version"
          className="version-select shrink-0 max-sm:w-[68px]"
          value={artifact.artifact_id}
          onChange={(e) => handleSwitchVersion(e.target.value)}
        >
          {[...versions]
            .sort((a, b) => b.version - a.version)
            .map((v) => (
              <option key={v.artifact_id} value={v.artifact_id}>
                v{v.version} · {dateTime(v.created_at)}
              </option>
            ))}
        </select>
      )}
    </div>
  );
}
