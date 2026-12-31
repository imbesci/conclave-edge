import { forwardRef, useRef, useState } from "react";

import { SpaceContext } from "@/lib/rooms/space-context";
import "../../search/search.css";

import { ProofActionsContext, ProofActiveContext } from "../../verification/proof/ProofContext";
import type { SpaceViewHandle } from "./room-types";
import { STARTERS } from "./room-constants";
import { RoomDropZone } from "./RoomDropZone";
import type { SpaceViewProps } from "./space-view-props";
import { RoomMain } from "./RoomMain";
import { RoomPanels } from "./RoomPanels";
import { useRoomParts } from "./hooks/useRoomParts";

export const SpaceView = forwardRef<SpaceViewHandle, SpaceViewProps>(function SpaceView(props, ref) {
  const roomParts = useRoomParts(props, ref);
  const {
    roomStores,
    manualUnreadRef,
    roomContent,
    roomLoading,
    threadReadMarks,
    openQuestionsState,
    composerRef,
    closeArtifact,
    roomNavigation,
    roomCommands,
    stablePeople,
    mainTyping,
  } = roomParts;
  const { panels, room } = roomStores;
  const { space, skills } = room;
  const { threadRoot, citationTarget, proofTarget } = panels;
  const { activeArtifact, shareMessage } = roomLoading;
  const { markThreadSeen, isThreadUnread } = threadReadMarks;
  const { openQuestions, firstUnreadMessageId } = openQuestionsState;
  const { roomFocus, taskStreams } = roomNavigation;
  const { roomActions, rowActions } = roomCommands;
  const { submitDiverge, closed, roomContext } = roomActions;
  const { proofActionsApi, liveProofTarget, openCitation } = rowActions;
  const starters = STARTERS[space?.kind ?? "personal"];
  const enabledSkills = skills.filter((s) => s.enabled).slice(0, 5);
  const hasCustomRightDrawer = Boolean(
    proofTarget || citationTarget || activeArtifact || shareMessage || threadRoot,
  );
  const feedRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);

  return (
    <SpaceContext value={roomContext}>
      <ProofActionsContext value={proofActionsApi}>
        <ProofActiveContext value={liveProofTarget}>
          <RoomDropZone closed={closed} onFiles={(files) => composerRef.current?.stageFiles(files)}>
            <RoomMain
              props={props}
              manualUnreadRef={manualUnreadRef}
              roomStores={roomStores}
              roomContent={roomContent}
              isThreadUnread={isThreadUnread}
              closeArtifact={closeArtifact}
              firstUnreadMessageId={firstUnreadMessageId}
              roomFocus={roomFocus}
              taskStreams={taskStreams}
              roomActions={roomActions}
              rowActions={rowActions}
              stablePeople={stablePeople}
              mainTyping={mainTyping}
              starters={starters}
              enabledSkills={enabledSkills}
              hasCustomRightDrawer={hasCustomRightDrawer}
              feedRef={feedRef}
              following={following}
              setFollowing={setFollowing}
            />

            <RoomPanels
              props={props}
              roomParts={roomParts}
              space={space}
              markThreadSeen={markThreadSeen}
              openQuestions={openQuestions}
              submitDiverge={submitDiverge}
              openCitation={openCitation}
            />
          </RoomDropZone>
        </ProofActiveContext>
      </ProofActionsContext>
    </SpaceContext>
  );
});
