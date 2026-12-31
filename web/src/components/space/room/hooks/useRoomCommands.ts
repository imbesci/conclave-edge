import type { RefObject, Dispatch, SetStateAction } from "react";
import type { OpenArtifact } from "../room-types";
import type { SpaceViewProps } from "../space-view-props";
import { useRoomActions } from "./useRoomActions";
import { useRoomContent } from "./useRoomContent";
import { useRoomStores } from "./useRoomStores";
import { useRowActions } from "./useRowActions";
import { useTabVisible } from "./useTabVisible";
import { useTaskStreams } from "./useTaskStreams";

type UseRoomCommandsOptions = {
  props: SpaceViewProps;
  roomStores: ReturnType<typeof useRoomStores>;
  callbacksRef: ReturnType<typeof useTabVisible>["callbacksRef"];
  newerCursorRef: RefObject<string | null>;
  roomContent: ReturnType<typeof useRoomContent>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  openArtifact: OpenArtifact;
  taskStreams: ReturnType<typeof useTaskStreams>;
};
export function useRoomCommands({
  props,
  roomStores,
  callbacksRef,
  newerCursorRef,
  roomContent,
  markThreadSeen,
  setMobileAsideOpen,
  openArtifact,
  taskStreams,
}: UseRoomCommandsOptions) {
  const { canModelPicker, canSandboxPython, canVerification, room, loading, panels } = roomStores;
  const { modelPreference, roomLoading, roomPanelClosing } = roomContent;
  const {
    spaceId,
    initialArtifactId,
    pendingPrompt,
    me,
    onRefreshSpaces,
    onApprovalsChanged,
    onSelectSpace,
    onOpenTask,
    onLeftSpace,
  } = props;
  const { lastSpaceIdRef, spaceFetchSeqRef } = loading;
  const { modelPref, liveRef, scrollToBottom } = modelPreference;
  const { activeArtifact, setShareMessage } = roomLoading;
  const { closeArtifact, activeArtifactRef, initialArtifactIdRef, closeArtifactRef, closeProof } =
    roomPanelClosing;
  const { mainStreams, pinnedByMessageId } = taskStreams;
  const roomActions = useRoomActions({
    spaceId,
    pendingPrompt,
    me,
    onRefreshSpaces,
    onSelectSpace,
    onLeftSpace,
    canModelPicker,
    canSandboxPython,
    canVerification,
    callbacksRef,
    room,
    newerCursorRef,
    lastSpaceIdRef,
    spaceFetchSeqRef,
    panels,
    modelPref,
    liveRef,
    scrollToBottom,
    roomLoading,
    activeArtifactRef,
    closeArtifactRef,
    mainStreams,
    pinnedByMessageId,
  });
  const { roomMessaging, openDiverge } = roomActions;

  const rowActions = useRowActions({
    spaceId,
    initialArtifactId,
    onRefreshSpaces,
    onApprovalsChanged,
    onOpenTask,
    room,
    lastSpaceIdRef,
    panels,
    activeArtifact,
    setShareMessage,
    markThreadSeen,
    openArtifact,
    closeArtifact,
    activeArtifactRef,
    initialArtifactIdRef,
    closeArtifactRef,
    closeProof,
    setMobileAsideOpen,
    roomMessaging,
    openDiverge,
  });
  return { roomActions, rowActions };
}
