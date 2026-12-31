import type { DrawerTab } from "@/components/viewers/artifact/artifact-types";
import { ArtifactActionSlots } from "@/components/slots/artifact-slots";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { Button } from "@/components/ui/Button";
import { type Artifact, type ArtifactComment, type ArtifactVersion, type ChunkRow, api } from "@/lib/api";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { TrackedChange } from "@/lib/review/review-types";
import { Download, GitCompare, GitFork, Sparkles } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ArtifactTabs } from "./ArtifactTabs";
import { useVersionSwitching } from "./hooks/useVersionSwitching";

type ArtifactActionsProps = {
  onCompareVersions: ((pair: { leftId: string; rightId: string }) => void) | undefined;
  onLineage: ((artifactId: string) => void) | undefined;
  closed: boolean;
  canDiagrams: boolean;
  canDocReview: boolean;
  selectedDiagramElements: SelectedDiagramElement[];
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  mode: string;
  prevVersion: ArtifactVersion | undefined;
  reviseOpen: boolean;
  setReviseOpen: Dispatch<SetStateAction<boolean>>;
  handleDownloadVisual: (fmt: "png" | "jpeg") => Promise<void>;
};
export function ArtifactActions({
  onCompareVersions,
  onLineage,
  closed,
  canDiagrams,
  canDocReview,
  selectedDiagramElements,
  artifact,
  mode,
  prevVersion,
  reviseOpen,
  setReviseOpen,
  handleDownloadVisual,
}: ArtifactActionsProps) {
  return (
    <div className="flex flex-none items-center gap-1 sm:flex-wrap sm:gap-1.5">
      {!closed && (
        <>
          {(mode === "diagram" ? canDiagrams : canDocReview) && (
            <Button
              size="sm"
              variant={
                reviseOpen || (mode === "diagram" && selectedDiagramElements.length > 0)
                  ? "accent"
                  : "outline"
              }
              className="max-sm:h-7 max-sm:w-7 max-sm:px-0"
              aria-label={
                mode === "diagram" && selectedDiagramElements.length > 0
                  ? `Revise with agent (${selectedDiagramElements.length} selected)`
                  : "Revise with agent"
              }
              title="Revise with agent"
              onClick={() => setReviseOpen((o) => !o)}
            >
              <Sparkles size={13} className="hidden max-sm:inline" />
              <span className="max-sm:hidden">
                {mode === "diagram" && selectedDiagramElements.length > 0
                  ? `Revise with agent (${selectedDiagramElements.length} selected)`
                  : "Revise with agent"}
              </span>
            </Button>
          )}
          <ArtifactActionSlots artifact={artifact} />
        </>
      )}
      <Menu label="More for this file" align="end" triggerClassName="head-icon-btn">
        {mode === "diagram" || mode === "mermaid" ? (
          <>
            <MenuItem icon={<Download size={14} />} onClick={() => void handleDownloadVisual("png")}>
              Download PNG (.png)
            </MenuItem>
            <MenuItem icon={<Download size={14} />} onClick={() => void handleDownloadVisual("jpeg")}>
              Download JPEG (.jpg)
            </MenuItem>
            <MenuItem icon={<Download size={14} />} onClick={() => void api.download(artifact)}>
              Download raw ({mode === "diagram" ? ".excalidraw" : ".mmd"})
            </MenuItem>
          </>
        ) : (
          <MenuItem icon={<Download size={14} />} onClick={() => void api.download(artifact)}>
            Download
          </MenuItem>
        )}
        {prevVersion && onCompareVersions && (
          <MenuItem
            icon={<GitCompare size={14} />}
            onClick={() =>
              onCompareVersions({
                leftId: prevVersion.artifact_id,
                rightId: artifact.artifact_id,
              })
            }
          >
            Compare with v{prevVersion.version}
          </MenuItem>
        )}
        {onLineage && (
          <MenuItem icon={<GitFork size={14} />} onClick={() => onLineage(artifact.artifact_id)}>
            See how it was made
          </MenuItem>
        )}
      </Menu>
    </div>
  );
}
type ArtifactToolbarProps = {
  onCompareVersions: ((pair: { leftId: string; rightId: string }) => void) | undefined;
  onLineage: ((artifactId: string) => void) | undefined;
  closed: boolean;
  canDiagrams: boolean;
  canDocReview: boolean;
  canVerification: boolean;
  selectedDiagramElements: SelectedDiagramElement[];
  tab: DrawerTab;
  trackedChanges: TrackedChange[];
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  chunks: ChunkRow[];
  openComments: ArtifactComment[];
  mode: string;
  canDirectEdit: boolean;
  versionSwitching: ReturnType<typeof useVersionSwitching>;
  reviseOpen: boolean;
  setReviseOpen: Dispatch<SetStateAction<boolean>>;
  handleDownloadVisual: (fmt: "png" | "jpeg") => Promise<void>;
};
export function ArtifactToolbar({
  onCompareVersions,
  onLineage,
  closed,
  canDiagrams,
  canDocReview,
  canVerification,
  selectedDiagramElements,
  tab,
  trackedChanges,
  artifact,
  versions,
  chunks,
  openComments,
  mode,
  canDirectEdit,
  versionSwitching,
  reviseOpen,
  setReviseOpen,
  handleDownloadVisual,
}: ArtifactToolbarProps) {
  const { prevVersion, handleSwitchTab, handleSwitchVersion } = versionSwitching;

  return (
    <div className="artifact-toolbar max-sm:!flex-nowrap max-sm:!gap-1.5 max-sm:!px-2.5 max-sm:!py-1.5">
      <ArtifactTabs
        canDocReview={canDocReview}
        canVerification={canVerification}
        tab={tab}
        trackedChanges={trackedChanges}
        artifact={artifact}
        versions={versions}
        chunks={chunks}
        openComments={openComments}
        mode={mode}
        canDirectEdit={canDirectEdit}
        handleSwitchTab={handleSwitchTab}
        handleSwitchVersion={handleSwitchVersion}
      />

      <ArtifactActions
        onCompareVersions={onCompareVersions}
        onLineage={onLineage}
        closed={closed}
        canDiagrams={canDiagrams}
        canDocReview={canDocReview}
        selectedDiagramElements={selectedDiagramElements}
        artifact={artifact}
        mode={mode}
        prevVersion={prevVersion}
        reviseOpen={reviseOpen}
        setReviseOpen={setReviseOpen}
        handleDownloadVisual={handleDownloadVisual}
      />
    </div>
  );
}
