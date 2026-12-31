import {
  invalidateArtifactDetail,
  setCachedSpace,
  type Approval,
  type Artifact,
  type LiveUpdate,
  type RoomMemory,
} from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { RefObject } from "react";
import { toast } from "sonner";
import { useRoomState } from "../hooks/useRoomState";
import { markRemovedArtifactsInMessages } from "./mark-removed-artifacts-in-messages";

function stableStringify(val: unknown): string {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(",")}]`;
  const entries = Object.entries(val as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}
export function approvalsSignature(list: Approval[]): string {
  return stableStringify(list);
}
export function filesSignature(list: Artifact[]): string {
  return stableStringify(list.map(({ inline_content: _ignored, ...rest }) => rest));
}
export function memoriesSignature(list: RoomMemory[]): string {
  return stableStringify(list);
}
type ApplyRoomUpdateOptions = {
  spaceId: string;
  me: string;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  closeArtifactRef: RefObject<() => void>;
  room: ReturnType<typeof useRoomState>;
  u: LiveUpdate;
  ep: number;
};
export function applyRoomUpdate({
  spaceId,
  me,
  callbacksRef,
  activeArtifactRef,
  closeArtifactRef,
  room,
  u,
  ep,
}: ApplyRoomUpdateOptions) {
  const {
    setMessages,
    setFiles,
    filesRef,
    setMemories,
    memoriesRef,
    setApprovals,
    approvalsRef,
    setMemoriesLoaded,
    setPresence,
    setTyping,
  } = room;

  if (u.approvals) {
    if (approvalsSignature(u.approvals) !== approvalsSignature(approvalsRef.current)) {
      approvalsRef.current = u.approvals;
      setApprovals(u.approvals);
      callbacksRef.current.onRefreshSpaces();
    }
  }
  if (u.files) {
    const prevFiles = filesRef.current;
    if (filesSignature(u.files) !== filesSignature(prevFiles)) {
      filesRef.current = u.files;
      invalidateArtifactDetail();
      const nextIds = new Set(u.files.map((f) => f.artifact_id));
      const vanishedById = new Map<string, Partial<Artifact>>();
      for (const f of prevFiles) {
        if (!nextIds.has(f.artifact_id)) vanishedById.set(f.artifact_id, f);
      }
      if (vanishedById.size > 0) {
        if (activeArtifactRef.current && vanishedById.has(activeArtifactRef.current.id)) {
          closeArtifactRef.current();
          toast.info("This item was removed from the room");
        }
        setMessages((prev) => markRemovedArtifactsInMessages(prev, vanishedById));
      }
      setFiles(u.files);
      setCachedSpace(spaceId, { files: u.files }, ep);
    }
  }
  if (u.memories) {
    setMemoriesLoaded(true);
    if (memoriesSignature(u.memories) !== memoriesSignature(memoriesRef.current)) {
      memoriesRef.current = u.memories;
      setMemories(u.memories);
      setCachedSpace(spaceId, { memories: u.memories }, ep);
    }
  }
  if (u.presence) {
    setPresence(u.presence);
  }
  if (u.typing) {
    setTyping(u.typing.filter((p) => p.principal_id !== me));
  }
}
