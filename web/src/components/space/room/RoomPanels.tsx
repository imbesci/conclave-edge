import type { ProofTarget } from "@/components/verification/proof/ProofContext";
import type { Message, PresenceViewer, SpaceDetail } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { useRoomCommands } from "./hooks/useRoomCommands";
import { useRoomContent } from "./hooks/useRoomContent";
import { useRoomNavigation } from "./hooks/useRoomNavigation";
import { useRoomStores } from "./hooks/useRoomStores";
import { RoomSidePanel } from "./RoomSidePanel";
import type { SpaceViewProps } from "./space-view-props";
import { RoomDialogs } from "./RoomDialogs";
import { useRoomParts } from "./hooks/useRoomParts";

type SidePanelScrimProps = {
  setThreadRoot: Dispatch<SetStateAction<Message | null>>;
  setCitationTarget: Dispatch<SetStateAction<CitationTarget | null>>;
  setProofTarget: Dispatch<SetStateAction<ProofTarget | null>>;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
};
export function SidePanelScrim({
  setThreadRoot,
  setCitationTarget,
  setProofTarget,
  setShareMessage,
  setMobileAsideOpen,
}: SidePanelScrimProps) {
  return (
    <div
      className="mobile-nav-scrim show-mobile-only"
      aria-hidden="true"
      onClick={() => {
        setMobileAsideOpen(false);
        setProofTarget(null);
        setCitationTarget(null);
        setShareMessage(null);
        setThreadRoot(null);
      }}
    />
  );
}
type RoomSideProps = {
  props: SpaceViewProps;
  roomStores: ReturnType<typeof useRoomStores>;
  lastSpaceIdRef: RefObject<string>;
  roomContent: ReturnType<typeof useRoomContent>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openQuestions: Message[];
  roomNavigation: ReturnType<typeof useRoomNavigation>;
  roomCommands: ReturnType<typeof useRoomCommands>;
  threadTyping: PresenceViewer[];
};
export function RoomSide({
  props,
  roomStores,
  lastSpaceIdRef,
  roomContent,
  markThreadSeen,
  openQuestions,
  roomNavigation,
  roomCommands,
  threadTyping,
}: RoomSideProps) {
  const {
    spaceId,
    focusNoteId,
    me,
    allSpaces,
    modelsCatalog,
    onRefreshSpaces,
    onApprovalsChanged,
    onOpenTask,
  } = props;
  const { room, panels } = roomStores;
  const { modelPreference, roomLoading, liveReviewTick, liveMessageTick, roomPanelClosing } = roomContent;
  const { roomFocus, openArtifact, taskStreams } = roomNavigation;
  const { roomActions, rowActions } = roomCommands;
  return (
    <RoomSidePanel
      spaceId={spaceId}
      me={me}
      allSpaces={allSpaces}
      modelsCatalog={modelsCatalog}
      focusNoteId={focusNoteId}
      onRefreshSpaces={onRefreshSpaces}
      onApprovalsChanged={onApprovalsChanged}
      onOpenTask={onOpenTask}
      room={room}
      panels={panels}
      modelPreference={modelPreference}
      roomLoading={roomLoading}
      roomPanelClosing={roomPanelClosing}
      roomFocus={roomFocus}
      roomActions={roomActions}
      rowActions={rowActions}
      taskStreams={taskStreams}
      lastSpaceIdRef={lastSpaceIdRef}
      openArtifact={openArtifact}
      markThreadSeen={markThreadSeen}
      openQuestions={openQuestions}
      threadTyping={threadTyping}
      liveReviewTick={liveReviewTick}
      liveMessageTick={liveMessageTick}
    />
  );
}
type RoomPanelsProps = {
  props: SpaceViewProps;
  roomParts: ReturnType<typeof useRoomParts>;
  space: SpaceDetail | undefined;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openQuestions: Message[];
  submitDiverge: (e: React.FormEvent) => Promise<void>;
  openCitation: (target: CitationTarget, opts?: { fromThread?: Message | null }) => void;
};
export function RoomPanels({
  props,
  roomParts,
  space,
  markThreadSeen,
  openQuestions,
  submitDiverge,
  openCitation,
}: RoomPanelsProps) {
  const {
    roomStores,
    lastSpaceIdRef,
    roomContent,
    roomLoading,
    roomNavigation,
    liveThreadRoot,
    roomCommands,
    threadTyping,
  } = roomParts;
  const { spaceId, onRefreshSpaces } = props;
  const { panels } = roomStores;
  const { setThreadRoot, citationTarget, setCitationTarget, proofTarget, setProofTarget } = panels;
  const { shareMessage, setShareMessage, refreshSpaceData } = roomLoading;
  const { openArtifact, roomFocus } = roomNavigation;
  const { mobileAsideOpen, setMobileAsideOpen } = roomFocus;
  return (
    <>
      {(mobileAsideOpen || Boolean(proofTarget || citationTarget || shareMessage || liveThreadRoot)) && (
        <SidePanelScrim
          setThreadRoot={setThreadRoot}
          setCitationTarget={setCitationTarget}
          setProofTarget={setProofTarget}
          setShareMessage={setShareMessage}
          setMobileAsideOpen={setMobileAsideOpen}
        />
      )}

      <RoomSide
        props={props}
        roomStores={roomStores}
        lastSpaceIdRef={lastSpaceIdRef}
        roomContent={roomContent}
        markThreadSeen={markThreadSeen}
        openQuestions={openQuestions}
        roomNavigation={roomNavigation}
        roomCommands={roomCommands}
        threadTyping={threadTyping}
      />

      <RoomDialogs
        space={space}
        panels={panels}
        submitDiverge={submitDiverge}
        onInvited={() => {
          void refreshSpaceData(spaceId);
          onRefreshSpaces();
        }}
        openArtifact={openArtifact}
        openCitation={openCitation}
      />
    </>
  );
}
