import { forwardRef } from "react";

import type { Artifact } from "@/lib/api";
import { type SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { TrackedChange } from "@/lib/review/review-types";
import { SpaceContext } from "@/lib/rooms/space-context";
import { cn } from "@/lib/utils";
import "../../review/review.css";
import { ArtifactRevisePanel } from "./ArtifactRevisePanel";
import { DrawerResizer } from "./DrawerResizer";
import { ArtifactHead } from "./ArtifactHead";
import { ArtifactToolbar } from "./ArtifactToolbar";
import type { ArtifactDrawerProps, ArtifactDrawerHandle } from "./artifact-drawer-props";
import { useDrawerDocument } from "./hooks/useDrawerDocument";
import { useDrawerState } from "./hooks/useDrawerState";
import { useDrawerCommands } from "./hooks/useDrawerCommands";
import { ArtifactBody } from "./ArtifactBody";

type ArtifactDrawerFrameProps = {
  props: ArtifactDrawerProps;
  drawerState: ReturnType<typeof useDrawerState>;
  drawerDocument: ReturnType<typeof useDrawerDocument>;
  trackedChanges: TrackedChange[];
  drawerCommands: ReturnType<typeof useDrawerCommands>;
  handleDownloadVisual: (fmt: "png" | "jpeg") => Promise<void>;
};

type DrawerToolbarProps = {
  props: ArtifactDrawerFrameProps["props"];
  drawerState: ArtifactDrawerFrameProps["drawerState"];
  drawerDocument: ArtifactDrawerFrameProps["drawerDocument"];
  trackedChanges: TrackedChange[];
  drawerCommands: ArtifactDrawerFrameProps["drawerCommands"];
  handleDownloadVisual: (fmt: "png" | "jpeg") => Promise<void>;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
};

function DrawerToolbar({
  props,
  drawerState,
  drawerDocument,
  trackedChanges,
  drawerCommands,
  handleDownloadVisual,
  artifact,
}: DrawerToolbarProps) {
  const { onCompareVersions, onLineage } = props;
  const { closed, canDiagrams, canDocReview, canVerification, selectedDiagramElements, tab } = drawerState;
  const { versions, chunks, openComments, mode, canDirectEdit } = drawerDocument;
  const { versionSwitching, reviseOpen, setReviseOpen } = drawerCommands;
  return (
    <ArtifactToolbar
      onCompareVersions={onCompareVersions}
      onLineage={onLineage}
      closed={closed}
      canDiagrams={canDiagrams}
      canDocReview={canDocReview}
      canVerification={canVerification}
      selectedDiagramElements={selectedDiagramElements}
      tab={tab}
      trackedChanges={trackedChanges}
      artifact={artifact}
      versions={versions}
      chunks={chunks}
      openComments={openComments}
      mode={mode}
      canDirectEdit={canDirectEdit}
      versionSwitching={versionSwitching}
      reviseOpen={reviseOpen}
      setReviseOpen={setReviseOpen}
      handleDownloadVisual={handleDownloadVisual}
    />
  );
}

type DrawerRevisePanelProps = {
  drawerDocument: ArtifactDrawerFrameProps["drawerDocument"];
  drawerCommands: ArtifactDrawerFrameProps["drawerCommands"];
  selectedDiagramElements: SelectedDiagramElement[];
};

function DrawerRevisePanel({
  drawerDocument,
  drawerCommands,
  selectedDiagramElements,
}: DrawerRevisePanelProps) {
  const { openComments, mode } = drawerDocument;
  const {
    includeComments,
    setIncludeComments,
    revisePrompt,
    setRevisePrompt,
    reviseRole,
    setReviseRole,
    revisionRequest,
  } = drawerCommands;
  return (
    <ArtifactRevisePanel
      selectedDiagramElements={selectedDiagramElements}
      openComments={openComments}
      mode={mode}
      revisePrompt={revisePrompt}
      setRevisePrompt={setRevisePrompt}
      reviseRole={reviseRole}
      setReviseRole={setReviseRole}
      includeComments={includeComments}
      setIncludeComments={setIncludeComments}
      revisionRequest={revisionRequest}
    />
  );
}

function ArtifactDrawerFrame({
  props,
  drawerState,
  drawerDocument,
  trackedChanges,
  drawerCommands,
  handleDownloadVisual,
}: ArtifactDrawerFrameProps) {
  const { layout = "split" } = props;
  const { closed, roomContext, selectedDiagramElements, drawerSize, requestClose } = drawerState;
  const { drawerRef, drawerWidth, overlayMode, resizing, full, setFull } = drawerSize;
  const { artifact, mode } = drawerDocument;
  const { reviseOpen, toggleExpand } = drawerCommands;
  return (
    <SpaceContext value={roomContext}>
      <aside
        ref={drawerRef}
        className={cn(
          "drawer artifact-drawer",
          overlayMode && layout !== "embedded" && "is-overlay",
          layout === "embedded" && "is-embedded",
          resizing && "sidebar-resizing",
          full && "is-full",
        )}
        data-testid="conclave-artifact-drawer"
        style={
          {
            "--art-drawer-w": `${drawerWidth}px`,
            "--artifact-w": `${drawerWidth}px`,
            width: layout === "embedded" ? "100%" : drawerWidth,
          } as React.CSSProperties
        }
        aria-label="Document workspace"
      >
        {layout !== "embedded" && <DrawerResizer drawerSize={drawerSize} toggleExpand={toggleExpand} />}

        {layout !== "embedded" && (
          <ArtifactHead
            full={full}
            setFull={setFull}
            requestClose={requestClose}
            artifact={artifact}
            mode={mode}
          />
        )}

        {artifact && (
          <DrawerToolbar
            props={props}
            drawerState={drawerState}
            drawerDocument={drawerDocument}
            trackedChanges={trackedChanges}
            drawerCommands={drawerCommands}
            handleDownloadVisual={handleDownloadVisual}
            artifact={artifact}
          />
        )}

        {reviseOpen && !closed && artifact && (
          <DrawerRevisePanel
            drawerDocument={drawerDocument}
            drawerCommands={drawerCommands}
            selectedDiagramElements={selectedDiagramElements}
          />
        )}

        <ArtifactBody
          props={props}
          drawerState={drawerState}
          drawerDocument={drawerDocument}
          drawerCommands={drawerCommands}
        />
      </aside>
    </SpaceContext>
  );
}

export const ArtifactDrawer = forwardRef<ArtifactDrawerHandle, ArtifactDrawerProps>(
  function ArtifactDrawer(props, ref) {
    const drawerState = useDrawerState(props, ref);
    const drawerDocument = useDrawerDocument(props, drawerState);
    const { drawerPreview } = drawerDocument;
    const { trackedChanges } = drawerPreview;
    const drawerCommands = useDrawerCommands(props, drawerState, drawerDocument);
    const { revisionRequest } = drawerCommands;
    const { handleDownloadVisual } = revisionRequest;
    return (
      <ArtifactDrawerFrame
        props={props}
        drawerState={drawerState}
        drawerDocument={drawerDocument}
        trackedChanges={trackedChanges}
        drawerCommands={drawerCommands}
        handleDownloadVisual={handleDownloadVisual}
      />
    );
  },
);
