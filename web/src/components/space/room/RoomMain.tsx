import type { ProofTarget } from "@/components/verification/proof/ProofContext";
import type { Message, Person, PresenceViewer, Skill, StreamDraft } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import type { RefObject, Dispatch, SetStateAction } from "react";
import type { AgentRole } from "../composer/composer-types";
import { ClosedBar } from "./ClosedBar";
import { useRoomActions } from "./hooks/useRoomActions";
import { useRoomContent } from "./hooks/useRoomContent";
import { useRoomStores } from "./hooks/useRoomStores";
import { useTaskStreams } from "./hooks/useTaskStreams";
import { RoomComposer } from "./RoomComposer";
import { RoomFeedStage } from "./RoomFeedStage";
import { RoomFocusNotice } from "./RoomFocusNotice";
import { RoomHeader } from "./RoomHeader";
import type { SpaceViewProps } from "./space-view-props";

type RoomMainProps = {
  props: SpaceViewProps;
  manualUnreadRef: RefObject<boolean>;
  roomStores: ReturnType<typeof useRoomStores>;
  roomContent: ReturnType<typeof useRoomContent>;
  isThreadUnread: (m: Message) => boolean;
  closeArtifact: () => void;
  firstUnreadMessageId: string | null;
  roomFocus: {
    mobileAsideOpen: boolean;
    setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
    asideOpen: boolean;
    setAsideOpen: Dispatch<SetStateAction<boolean>>;
  };
  taskStreams: ReturnType<typeof useTaskStreams>;
  roomActions: ReturnType<typeof useRoomActions>;
  rowActions: {
    proofActionsApi: {
      openProof: (next: ProofTarget) => void;
      closeProof: () => void;
      selectProofClaim: (n: number | null) => void;
    };
    liveProofTarget: ProofTarget | null;
    openCitation: (target: CitationTarget, opts?: { fromThread?: Message | null }) => void;
    stableInspectCitation: (t: CitationTarget) => void;
    stableOpenArtifact: (id: string) => void;
    stableOpenThread: (m: Message) => void;
    stableOpenTask: (tid: string) => void;
    stableCancelTask: (tid: string) => undefined;
    stablePin: (m: Message) => undefined;
    stableUnpin: (memId: string) => undefined;
    stableShare: (m: Message) => void;
    stableDiverge: (m: Message) => void;
    stableLineage: (m: Message) => void;
    stableApprovalDecided: () => void;
    stableQuestionAnswered: () => void;
    stableRerun: (m: Message) => undefined;
  };
  stablePeople: Person[];
  mainTyping: PresenceViewer[];
  starters: { title: string; subtitle: string; role: AgentRole; prompt: string }[];
  enabledSkills: Skill[];
  hasCustomRightDrawer: boolean;
  feedRef: RefObject<HTMLDivElement | null>;
  following: boolean;
  setFollowing: Dispatch<SetStateAction<boolean>>;
};
type RoomTopProps = {
  props: RoomMainProps["props"];
  manualUnreadRef: RefObject<boolean>;
  roomStores: RoomMainProps["roomStores"];
  closeArtifact: () => void;
  roomFocus: RoomMainProps["roomFocus"];
  roomActions: ReturnType<typeof useRoomActions>;
  hasCustomRightDrawer: boolean;
  roomLoading: RoomMainProps["roomContent"]["roomLoading"];
  loadingSpace: boolean;
  mainStreams: StreamDraft[];
};
function RoomTop({
  props,
  manualUnreadRef,
  roomStores,
  closeArtifact,
  roomFocus,
  roomActions,
  hasCustomRightDrawer,
  roomLoading,
  loadingSpace,
  mainStreams,
}: RoomTopProps) {
  const {
    spaceId,
    me,
    roomUnread,
    hasUnreadOtherRooms = false,
    notificationCount = 0,
    unreadCap = 100,
    onOpenMobileNav,
    onOpenNotifications,
    onMarkRoomUnread,
    onToggleRoomMute,
    onOpenTask,
  } = props;
  const { room, panels } = roomStores;
  const { activeArtifact, setShareMessage } = roomLoading;
  return (
    <RoomHeader
      spaceId={spaceId}
      me={me}
      roomUnread={roomUnread}
      hasUnreadOtherRooms={hasUnreadOtherRooms}
      notificationCount={notificationCount}
      unreadCap={unreadCap}
      onOpenMobileNav={onOpenMobileNav}
      onOpenNotifications={onOpenNotifications}
      onMarkRoomUnread={onMarkRoomUnread}
      onToggleRoomMute={onToggleRoomMute}
      onOpenTask={onOpenTask}
      manualUnreadRef={manualUnreadRef}
      room={room}
      loadingSpace={loadingSpace}
      panels={panels}
      activeArtifact={activeArtifact}
      setShareMessage={setShareMessage}
      closeArtifact={closeArtifact}
      roomFocus={roomFocus}
      mainStreams={mainStreams}
      roomActions={roomActions}
      hasCustomRightDrawer={hasCustomRightDrawer}
    />
  );
}
export function RoomMain({
  props,
  manualUnreadRef,
  roomStores,
  roomContent,
  isThreadUnread,
  closeArtifact,
  firstUnreadMessageId,
  roomFocus,
  taskStreams,
  roomActions,
  rowActions,
  stablePeople,
  mainTyping,
  starters,
  enabledSkills,
  hasCustomRightDrawer,
  feedRef,
  following,
  setFollowing,
}: RoomMainProps) {
  const { room, paging, loading, panels } = roomStores;
  const { modelPreference, roomLoading } = roomContent;
  const { spaceId, me, modelsCatalog, onOpenTask } = props;
  const { space } = room;
  const { lastSpaceIdRef, loadingSpace, loadError } = loading;
  const { focusNotice, setFocusNotice, artifactFull } = panels;
  const { scrollToBottom } = modelPreference;
  const { mainStreams } = taskStreams;
  const { roomMessaging, closed, roomLifecycle } = roomActions;
  const { closing, reopenRoom } = roomLifecycle;
  return (
    <main className="space-main drop-host" inert={artifactFull || undefined}>
      <RoomTop
        props={props}
        manualUnreadRef={manualUnreadRef}
        roomStores={roomStores}
        closeArtifact={closeArtifact}
        roomFocus={roomFocus}
        roomActions={roomActions}
        hasCustomRightDrawer={hasCustomRightDrawer}
        roomLoading={roomLoading}
        loadingSpace={loadingSpace}
        mainStreams={mainStreams}
      />

      {focusNotice && <RoomFocusNotice notice={focusNotice} onDismiss={() => setFocusNotice(null)} />}

      <RoomFeedStage
        spaceId={spaceId}
        me={me}
        modelsCatalog={modelsCatalog}
        onOpenTask={onOpenTask}
        room={room}
        paging={paging}
        loadingSpace={loadingSpace}
        loadError={loadError}
        modelPreference={modelPreference}
        scrollToBottom={scrollToBottom}
        roomLoading={roomLoading}
        isThreadUnread={isThreadUnread}
        firstUnreadMessageId={firstUnreadMessageId}
        taskStreams={taskStreams}
        roomMessaging={roomMessaging}
        closed={closed}
        rowActions={rowActions}
        stablePeople={stablePeople}
        mainTyping={mainTyping}
        starters={starters}
        enabledSkills={enabledSkills}
        feedRef={feedRef}
        following={following}
        setFollowing={setFollowing}
      />

      {space && closed ? (
        <ClosedBar space={space} busy={closing} onReopen={() => void reopenRoom()} />
      ) : (
        <RoomComposer
          spaceId={spaceId}
          me={me}
          modelsCatalog={modelsCatalog}
          room={room}
          modelPreference={modelPreference}
          lastSpaceIdRef={lastSpaceIdRef}
          roomActions={roomActions}
        />
      )}
    </main>
  );
}
