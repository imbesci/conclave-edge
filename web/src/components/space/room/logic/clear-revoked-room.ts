import type { ActiveArtifact } from "@/components/space/room/room-types";
import {
  type Message,
  invalidateSpaceCache,
  clearArtifactBytesCache,
  invalidateArtifactDetail,
} from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { usePanelState } from "../hooks/usePanelState";
import { useRoomState } from "../hooks/useRoomState";

type ClearRevokedRoomOptions = {
  spaceId: string;
  setActiveArtifact: Dispatch<SetStateAction<ActiveArtifact | null>>;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  room: ReturnType<typeof useRoomState>;
  panels: ReturnType<typeof usePanelState>;
};

export function clearRevokedRoom({
  spaceId,
  setActiveArtifact,
  setShareMessage,
  room,
  panels,
}: ClearRevokedRoomOptions) {
  const {
    setMessages,
    setFiles,
    filesRef,
    setMemories,
    memoriesRef,
    setApprovals,
    approvalsRef,
    setStreams,
    setTasks,
    setSpace,
  } = room;
  const {
    setThreadRoot,
    setCitationTarget,
    setProofTarget,
    setLineageReq,
    setDivergeMessage,
    setInviteOpen,
    setDiffReq,
  } = panels;

  invalidateSpaceCache(spaceId);
  clearArtifactBytesCache();
  invalidateArtifactDetail();
  filesRef.current = [];
  memoriesRef.current = [];
  approvalsRef.current = [];
  setSpace(undefined);
  setMessages([]);
  setFiles([]);
  setMemories([]);
  setTasks([]);
  setApprovals([]);
  setStreams({});
  setThreadRoot(null);
  setActiveArtifact(null);
  setCitationTarget(null);
  setProofTarget(null);
  setShareMessage(null);
  setDivergeMessage(null);
  setInviteOpen(false);
  setDiffReq(null);
  setLineageReq(null);
}
