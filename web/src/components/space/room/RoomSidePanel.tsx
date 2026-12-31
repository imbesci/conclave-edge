import type { Message, ModelsCatalog, PresenceViewer, Space, SpaceDetail, ThreadModelPref } from "@/lib/api";
import type { RefObject } from "react";
import type { ActiveArtifact, OpenArtifact } from "@/components/space/room/room-types";
import { ProofDrawer } from "../../verification/proof/ProofDrawer";
import { SpaceShareDrawer } from "../sharing/SpaceShareDrawer";
import { RoomAside } from "./RoomAside";
import { RoomCitationDrawer } from "./RoomCitationDrawer";
import { RoomDocumentDrawer } from "./RoomDocumentDrawer";
import { RoomThreadPanel } from "./RoomThreadPanel";
import type { useModelPreference } from "./hooks/useModelPreference";
import type { usePanelState } from "./hooks/usePanelState";
import type { useRoomActions } from "./hooks/useRoomActions";
import type { useRoomFocus } from "./hooks/useRoomFocus";
import type { useRoomLoading } from "./hooks/useRoomLoading";
import type { useRoomPanelClosing } from "./hooks/useRoomPanelClosing";
import type { useRoomState } from "./hooks/useRoomState";
import type { useRowActions } from "./hooks/useRowActions";
import type { useTaskStreams } from "./hooks/useTaskStreams";

type RoomSidePanelProps = {
  spaceId: string;
  me: string;
  allSpaces: Space[];
  modelsCatalog: ModelsCatalog | undefined;
  focusNoteId: string | undefined;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  room: ReturnType<typeof useRoomState>;
  panels: ReturnType<typeof usePanelState>;
  modelPreference: ReturnType<typeof useModelPreference>;
  roomLoading: ReturnType<typeof useRoomLoading>;
  roomPanelClosing: ReturnType<typeof useRoomPanelClosing>;
  roomFocus: ReturnType<typeof useRoomFocus>;
  roomActions: ReturnType<typeof useRoomActions>;
  rowActions: ReturnType<typeof useRowActions>;
  taskStreams: ReturnType<typeof useTaskStreams>;
  lastSpaceIdRef: RefObject<string>;
  openArtifact: OpenArtifact;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openQuestions: Message[];
  threadTyping: PresenceViewer[];
  liveReviewTick: number;
  liveMessageTick: number;
};

type RoomDocumentProps = {
  props: RoomSidePanelProps;
  citationTarget: null;
  modelPref: ThreadModelPref;
  activeArtifact: ActiveArtifact;
  liveThreadRoot: Message | null;
};

function RoomDocument({
  props,
  citationTarget,
  modelPref,
  activeArtifact,
  liveThreadRoot,
}: RoomDocumentProps) {
  const {
    spaceId,
    onRefreshSpaces,
    room,
    panels,
    lastSpaceIdRef,
    openArtifact,
    liveReviewTick,
    roomLoading,
    roomPanelClosing,
  } = props;
  const { shareMessage, refreshSpaceData } = roomLoading;
  const { returnToThread, closeArtifact } = roomPanelClosing;
  return (
    <RoomDocumentDrawer
      spaceId={spaceId}
      onRefreshSpaces={onRefreshSpaces}
      room={room}
      lastSpaceIdRef={lastSpaceIdRef}
      citationTarget={citationTarget}
      panels={panels}
      modelPref={modelPref}
      activeArtifact={activeArtifact}
      shareMessage={shareMessage}
      refreshSpaceData={refreshSpaceData}
      liveReviewTick={liveReviewTick}
      openArtifact={openArtifact}
      returnToThread={returnToThread}
      closeArtifact={closeArtifact}
      liveThreadRoot={liveThreadRoot}
    />
  );
}

type RoomThreadProps = {
  props: RoomSidePanelProps;
  refreshSpaceData: (sid: string) => Promise<void>;
  liveThreadRoot: Message;
};

function RoomThread({ props, refreshSpaceData, liveThreadRoot }: RoomThreadProps) {
  const {
    spaceId,
    me,
    modelsCatalog,
    onOpenTask,
    room,
    panels,
    roomActions,
    rowActions,
    taskStreams,
    openArtifact,
    markThreadSeen,
    threadTyping,
    liveMessageTick,
    modelPreference,
  } = props;
  const { modelPref, liveRef } = modelPreference;
  return (
    <RoomThreadPanel
      spaceId={spaceId}
      me={me}
      modelsCatalog={modelsCatalog}
      onOpenTask={onOpenTask}
      room={room}
      panels={panels}
      modelPref={modelPref}
      liveRef={liveRef}
      refreshSpaceData={refreshSpaceData}
      markThreadSeen={markThreadSeen}
      liveMessageTick={liveMessageTick}
      openArtifact={openArtifact}
      taskStreams={taskStreams}
      liveThreadRoot={liveThreadRoot}
      handleCancelTask={roomActions.handleCancelTask}
      closed={roomActions.closed}
      rowActions={rowActions}
      threadTyping={threadTyping}
    />
  );
}

type RoomOverviewProps = { props: RoomSidePanelProps; space: SpaceDetail };

function RoomOverview({ props, space }: RoomOverviewProps) {
  const {
    spaceId,
    focusNoteId,
    onRefreshSpaces,
    onApprovalsChanged,
    onOpenTask,
    room,
    panels,
    modelPreference,
    roomActions,
    lastSpaceIdRef,
    openArtifact,
    openQuestions,
    roomFocus,
  } = props;
  const { mobileAsideOpen, setMobileAsideOpen } = roomFocus;
  return (
    <RoomAside
      spaceId={spaceId}
      focusNoteId={focusNoteId}
      onRefreshSpaces={onRefreshSpaces}
      onApprovalsChanged={onApprovalsChanged}
      onOpenTask={onOpenTask}
      room={room}
      space={space}
      lastSpaceIdRef={lastSpaceIdRef}
      panels={panels}
      modelPreference={modelPreference}
      openArtifact={openArtifact}
      openQuestions={openQuestions}
      mobileAsideOpen={mobileAsideOpen}
      setMobileAsideOpen={setMobileAsideOpen}
      roomActions={roomActions}
    />
  );
}

export function RoomSidePanel(props: RoomSidePanelProps) {
  const {
    spaceId,
    allSpaces,
    onRefreshSpaces,
    room,
    panels,
    modelPreference,
    roomLoading,
    roomPanelClosing,
    roomFocus,
    rowActions,
    taskStreams,
    openArtifact,
  } = props;
  const { space } = room;
  const { citationTarget } = panels;
  const { modelPref } = modelPreference;
  const { activeArtifact, shareMessage, setShareMessage, refreshSpaceData } = roomLoading;
  const { closeProof, closeCitation } = roomPanelClosing;
  const { mobileAsideOpen, asideOpen } = roomFocus;
  const { proofActionsApi, liveProofTarget } = rowActions;
  const { liveThreadRoot } = taskStreams;

  if (liveProofTarget) {
    return (
      <ProofDrawer
        target={liveProofTarget}
        onClose={closeProof}
        onSelectClaim={proofActionsApi.selectProofClaim}
        onOpenArtifact={(id, opts) =>
          openArtifact(id, opts?.page ?? null, opts?.highlight ?? null, opts?.ord ?? null)
        }
      />
    );
  }
  if (citationTarget) {
    return (
      <RoomCitationDrawer
        citationTarget={citationTarget}
        panels={panels}
        openArtifact={openArtifact}
        closeCitation={closeCitation}
      />
    );
  }
  if (activeArtifact) {
    return (
      <RoomDocument
        props={props}
        citationTarget={citationTarget}
        modelPref={modelPref}
        activeArtifact={activeArtifact}
        liveThreadRoot={liveThreadRoot}
      />
    );
  }
  if (shareMessage) {
    return (
      <SpaceShareDrawer
        message={shareMessage}
        currentSpaceId={spaceId}
        allSpaces={allSpaces}
        onClose={() => setShareMessage(null)}
        onShared={() => onRefreshSpaces()}
      />
    );
  }
  if (liveThreadRoot) {
    return <RoomThread props={props} refreshSpaceData={refreshSpaceData} liveThreadRoot={liveThreadRoot} />;
  }
  if (!space || !(asideOpen || mobileAsideOpen)) return null;
  return <RoomOverview props={props} space={space} />;
}
