import type { DrawerTab } from "@/components/viewers/artifact/artifact-types";
import { type DirectEditorHandle, DirectEditor } from "@/components/review/editor/DirectEditor";
import { type DiffResult, type Artifact, invalidateArtifactDetail } from "@/lib/api";
import type { RefObject, Dispatch, SetStateAction } from "react";

type DirectEditPaneProps = {
  spaceId: string;
  onSelectArtifact: (artifactId: string) => void;
  onShowDiffResult: ((diff: DiffResult) => void) | undefined;
  onVersionSaved: ((created: Artifact) => void) | undefined;
  textContent: string;
  directEditorRef: RefObject<DirectEditorHandle | null>;
  tab: "edit" | "comments";
  setTab: Dispatch<SetStateAction<DrawerTab>>;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  mode: string;
  handleSwitchVersion: (nextId: string) => void;
};
export function DirectEditPane({
  spaceId,
  onSelectArtifact,
  onShowDiffResult,
  onVersionSaved,
  textContent,
  directEditorRef,
  tab,
  setTab,
  setDirectEditorAlive,
  artifact,
  mode,
  handleSwitchVersion,
}: DirectEditPaneProps) {
  return (
    <div
      style={
        tab === "edit"
          ? { display: "flex", flexDirection: "column", flex: 1, minHeight: 0, height: "100%" }
          : { display: "none" }
      }
    >
      <DirectEditor
        ref={directEditorRef}
        spaceId={spaceId}
        artifact={artifact}
        mode={mode}
        initialContent={textContent}
        onSaved={(created) => {
          invalidateArtifactDetail(artifact.artifact_id);
          invalidateArtifactDetail(created.artifact_id);
          setDirectEditorAlive(false);
          onVersionSaved?.(created);
          onSelectArtifact(created.artifact_id);
          setTab("preview");
        }}
        onCancel={() => {
          setDirectEditorAlive(false);
          setTab("preview");
        }}
        onOpenVersion={handleSwitchVersion}
        onShowDiff={(diff) => onShowDiffResult?.(diff)}
      />
    </div>
  );
}
