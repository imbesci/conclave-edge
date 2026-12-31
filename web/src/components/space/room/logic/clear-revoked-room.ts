import {
  type Message,
  invalidateSpaceCache,
  clearArtifactBytesCache,
  invalidateArtifactDetail,
} from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction } from "react";
import { usePanelState } from "../hooks/usePanelState";
import { useRoomState } from "../hooks/useRoomState";

type ClearRevokedRoomOptions = {
  spaceId: string;
  setActiveArtifact: Dispatch<
    SetStateAction<{
      id: string;
      page?: number | null;
      ord?: number | null;
      highlight?: string | null;
      anchor?: ReviewAnchor | null;
      jump?: number;
      commentId?: string | null;
      reviewId?: string | null;
    } | null>
  >;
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
