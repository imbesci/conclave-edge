import type { ModelsCatalog, Message, Person, PresenceViewer, Skill } from "@/lib/api";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { ChatTurnRail } from "../turn-rail/ChatTurnRail";
import type { AgentRole } from "../composer/composer-types";
import { useModelPreference } from "./hooks/useModelPreference";
import { usePagingState } from "./hooks/usePagingState";
import { useRoomLoading } from "./hooks/useRoomLoading";
import { useRoomMessaging } from "./hooks/useRoomMessaging";
import { useRoomState } from "./hooks/useRoomState";
import { useRowActions } from "./hooks/useRowActions";
import { useTaskStreams } from "./hooks/useTaskStreams";
import { SpaceConversation } from "./SpaceConversation";

type RoomFeedStageProps = {
  spaceId: string;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  onOpenTask: (taskId: string) => void;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loadingSpace: boolean;
  loadError: string | undefined;
  modelPreference: ReturnType<typeof useModelPreference>;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  isThreadUnread: (m: Message) => boolean;
  firstUnreadMessageId: string | null;
  taskStreams: ReturnType<typeof useTaskStreams>;
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  closed: boolean;
  rowActions: ReturnType<typeof useRowActions>;
  stablePeople: Person[];
  mainTyping: PresenceViewer[];
  starters: { title: string; subtitle: string; role: AgentRole; prompt: string }[];
  enabledSkills: Skill[];
  feedRef: RefObject<HTMLDivElement | null>;
  following: boolean;
  setFollowing: Dispatch<SetStateAction<boolean>>;
};
export function RoomFeedStage({
  spaceId,
  me,
  modelsCatalog,
  onOpenTask,
  room,
  paging,
  loadingSpace,
  loadError,
  modelPreference,
  scrollToBottom,
  roomLoading,
  isThreadUnread,
  firstUnreadMessageId,
  taskStreams,
  roomMessaging,
  closed,
  rowActions,
  stablePeople,
  mainTyping,
  starters,
  enabledSkills,
  feedRef,
  following,
  setFollowing,
}: RoomFeedStageProps) {
  const { messages, streams } = room;

  const { flashHighlight, feedListRef } = modelPreference;

  return (
    <div className="feed-stage">
      <SpaceConversation
        spaceId={spaceId}
        me={me}
        modelsCatalog={modelsCatalog}
        onOpenTask={onOpenTask}
        loadingSpace={loadingSpace}
        loadError={loadError}
        scrollToBottom={scrollToBottom}
        roomLoading={roomLoading}
        isThreadUnread={isThreadUnread}
        firstUnreadMessageId={firstUnreadMessageId}
        closed={closed}
        stablePeople={stablePeople}
        mainTyping={mainTyping}
        starters={starters}
        enabledSkills={enabledSkills}
        feedRef={feedRef}
        following={following}
        setFollowing={setFollowing}
        room={room}
        paging={paging}
        modelPreference={modelPreference}
        taskStreams={taskStreams}
        roomMessaging={roomMessaging}
        rowActions={rowActions}
      />
      <ChatTurnRail
        messages={messages}
        drafts={streams}
        people={stablePeople}
        feedRef={feedRef}
        feedListRef={feedListRef}
        onSelectTurn={(mid) => {
          feedListRef.current?.scrollToMessage(mid, { align: "top" });
          flashHighlight(mid);
        }}
      />
    </div>
  );
}
