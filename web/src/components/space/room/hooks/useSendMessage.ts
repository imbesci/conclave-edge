import type { Skill, Artifact } from "@/lib/api";
import { hasMatchingCanonicalMessage } from "@/lib/rooms/pending-sends/matching-message";
import { pruneRoomPendingSends, addRoomPendingSend } from "@/lib/rooms/pending-sends/room-sends";
import { nextClientId } from "@/lib/rooms/pending-sends/pending-store";
import { type PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";
import type { AudienceMode } from "@/lib/review/review-types";
import { type RefObject, useEffect, useRef } from "react";
import type { AgentRole } from "../../composer/composer-types";
import { useRoomState } from "./useRoomState";

type UseSendMessageOptions = {
  spaceId: string;
  pendingPrompt: { id: number; text: string; skill?: Skill; send?: boolean } | null | undefined;
  me: string;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  newerCursorRef: RefObject<string | null>;
  scrollToBottom: (force?: boolean) => void;
  jumpToLatest: () => Promise<void>;
  runOptimisticSend: (entry: PendingRoomSend) => Promise<void>;
};
export function useSendMessage({
  spaceId,
  pendingPrompt,
  me,
  callbacksRef,
  room,
  newerCursorRef,
  scrollToBottom,
  jumpToLatest,
  runOptimisticSend,
}: UseSendMessageOptions) {
  const { messagesRef, messages, files, tasks, space } = room;

  useEffect(() => {
    pruneRoomPendingSends(me, spaceId, (o) => {
      if (o.status !== "sent") return false;
      if (hasMatchingCanonicalMessage(o, messages)) return true;
      if (
        o.resolvedTaskId &&
        tasks.some((t) => t.task_id === o.resolvedTaskId) &&
        messages.length > 0 &&
        messages[0]!.created_at > o.createdAt
      ) {
        return true;
      }
      return false;
    });
  }, [me, spaceId, messages, tasks]);
  const handleSend = async (payload: {
    text: string;
    to: AudienceMode;
    asAgent: boolean;
    role: AgentRole;
    files: File[];
    stagedArtifacts: Artifact[];
    existingArtifactIds: string[];
    checkAnswer?: boolean;
  }): Promise<boolean> => {
    const fileById = new Map(files.map((f) => [f.artifact_id, f.title || f.name]));
    const stagedById = new Map(payload.stagedArtifacts.map((a) => [a.artifact_id, a.title || a.name]));
    const attachmentLabels = [
      ...payload.existingArtifactIds.map((id) => stagedById.get(id) || fileById.get(id) || "Attached file"),
      ...payload.files.map((f) => f.name),
    ];
    const entry: PendingRoomSend = {
      clientId: nextClientId("opt"),
      me,
      spaceId,
      kind: "send",
      text: payload.text,
      to: payload.to,
      asAgent: payload.asAgent,
      role: payload.role,
      files: payload.files,
      stagedArtifacts: payload.stagedArtifacts,
      existingArtifactIds: payload.existingArtifactIds,
      attachmentLabels,
      checkAnswer: payload.checkAnswer,
      createdAt: new Date().toISOString(),
      preExistingIds: new Set(messagesRef.current.map((m) => m.message_id)),
      status: payload.files.length > 0 ? "uploading" : "sending",
    };
    addRoomPendingSend(entry);
    if (newerCursorRef.current !== null) {
      void jumpToLatest();
    } else {
      scrollToBottom(true);
    }
    void runOptimisticSend(entry);
    return true;
  };
  const chatIsOpen = space?.space_id === spaceId;
  const sentPromptRef = useRef<number | null>(null);
  useEffect(() => {
    if (!pendingPrompt?.send || !chatIsOpen || sentPromptRef.current === pendingPrompt.id) return;
    sentPromptRef.current = pendingPrompt.id;
    void handleSend({
      text: pendingPrompt.text,
      to: "agent",
      asAgent: true,
      role: "lead",
      files: [],
      stagedArtifacts: [],
      existingArtifactIds: [],
    });
    callbacksRef.current.onConsumedPrompt?.();
  }, [pendingPrompt?.id, chatIsOpen]);
  return handleSend;
}
