import { type ThreadModelPref, type RoomMemory, type Message, api, setCachedSpace } from "@/lib/api";
import { getCacheEpoch } from "@/lib/http/cache-epoch";
import { type RefObject, type Dispatch, type SetStateAction, useRef } from "react";
import { toast } from "sonner";
import { useRoomState } from "./useRoomState";

type UseMessageActionsOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  onSelectSpace: (spaceId: string) => void;
  room: ReturnType<typeof useRoomState>;
  modelPref: ThreadModelPref;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  refreshSpaceData: (sid: string) => Promise<void>;
  pinnedByMessageId: Map<string, RoomMemory>;
  setSending: Dispatch<SetStateAction<boolean>>;
};
type UseRunAndPinActionsOptions = {
  spaceId: string;
  lastSpaceIdRef: RefObject<string>;
  refreshSpaceData: (sid: string) => Promise<void>;
  pinnedByMessageId: Map<string, RoomMemory>;
  memories: RoomMemory[];
  setMemories: Dispatch<SetStateAction<RoomMemory[]>>;
};

function useRunAndPinActions({
  spaceId,
  lastSpaceIdRef,
  refreshSpaceData,
  pinnedByMessageId,
  memories,
  setMemories,
}: UseRunAndPinActionsOptions) {
  const handleCancelTask = async (taskId: string) => {
    try {
      await api.cancelRun(taskId);
      toast.success("Stopping agent run…");
      void refreshSpaceData(spaceId);
    } catch (err) {
      toast.error((err as Error).message || "Could not stop run");
    }
  };
  const pinningIdsRef = useRef<Set<string>>(new Set());
  const handlePinMessage = async (m: Message) => {
    const existing = pinnedByMessageId.get(m.message_id);
    if (existing) {
      await handleUnpinMemory(existing.memory_id);
      return;
    }
    if (pinningIdsRef.current.has(m.message_id)) return;
    const text = String(m.body?.text ?? m.body?.prompt ?? "").trim();
    if (!text) return;
    const plainTitle = text
      .replace(/[#*_`>~[\]]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const targetSpaceId = spaceId;
    const ep = getCacheEpoch();
    pinningIdsRef.current.add(m.message_id);
    try {
      const created = await api.createMemory(targetSpaceId, {
        title: plainTitle.slice(0, 64) + (plainTitle.length > 64 ? "…" : ""),
        body: text,
        source_message_id: m.message_id,
        task_id: m.task_id ?? undefined,
      });
      if (lastSpaceIdRef.current !== targetSpaceId) return;
      setMemories((prev) => {
        const next = [created, ...prev.filter((x) => x.memory_id !== created.memory_id)];
        setCachedSpace(targetSpaceId, { memories: next }, ep);
        return next;
      });
      toast.success("Pinned message to context");
    } catch (err) {
      toast.error((err as Error).message || "Could not pin message");
    } finally {
      pinningIdsRef.current.delete(m.message_id);
    }
  };
  const handleUnpinMemory = async (memoryId: string) => {
    const targetSpaceId = spaceId;
    const ep = getCacheEpoch();
    const removedItem = memories.find((x) => x.memory_id === memoryId);
    setMemories((prev) => {
      const optimistic = prev.filter((x) => x.memory_id !== memoryId);
      setCachedSpace(targetSpaceId, { memories: optimistic }, ep);
      return optimistic;
    });
    try {
      await api.deleteMemory(targetSpaceId, memoryId);
      if (lastSpaceIdRef.current === targetSpaceId) {
        toast.success("Removed from pinned context");
      }
    } catch (err) {
      if (lastSpaceIdRef.current === targetSpaceId && removedItem) {
        setMemories((prev) => {
          if (prev.some((x) => x.memory_id === removedItem.memory_id)) return prev;
          const restored = [removedItem, ...prev];
          setCachedSpace(targetSpaceId, { memories: restored }, ep);
          return restored;
        });
      }
      toast.error((err as Error).message || "Could not remove pinned note");
    }
  };
  return { handleCancelTask, handlePinMessage, handleUnpinMemory };
}

export function useMessageActions({
  spaceId,
  onRefreshSpaces,
  onSelectSpace,
  room,
  modelPref,
  scrollToBottom,
  lastSpaceIdRef,
  refreshSpaceData,
  pinnedByMessageId,
  setSending,
}: UseMessageActionsOptions) {
  const { messages, memories, setMemories, tasks } = room;

  const handleRerun = async (m: Message) => {
    const originSpaceId =
      typeof m.body?.origin_space_id === "string" && m.body.origin_space_id
        ? m.body.origin_space_id
        : spaceId;
    let prompt =
      typeof m.body?.origin_prompt === "string" && m.body.origin_prompt.trim()
        ? m.body.origin_prompt.trim()
        : "";
    if (!prompt && m.task_id) {
      const taskMsg = messages.find((x) => x.kind === "task" && x.task_id === m.task_id);
      prompt = String(taskMsg?.body?.prompt ?? "").trim();
    }
    if (!prompt && m.task_id) {
      const taskSummary = tasks.find((t) => t.task_id === m.task_id);
      prompt = String(taskSummary?.prompt ?? "").trim();
    }
    if (!prompt) {
      toast.error("Could not find original prompt to regenerate");
      return;
    }
    const authorRole = (m.author || "").replace(/^agent:/, "");
    const role = ["lead", "analyst", "researcher", "reviewer"].includes(authorRole) ? authorRole : undefined;
    setSending(true);
    try {
      await api.startRun(originSpaceId, prompt, undefined, undefined, role, {
        model_id: modelPref.modelId,
        thinking_level: modelPref.thinkingLevel,
      });
      toast.success(originSpaceId !== spaceId ? "Re-run started in original room" : "Regenerating answer…");
      if (originSpaceId !== spaceId) {
        onSelectSpace(originSpaceId);
      } else {
        void refreshSpaceData(spaceId);
        scrollToBottom(true);
      }
      onRefreshSpaces();
    } catch (err) {
      toast.error((err as Error).message || "Could not regenerate run");
    } finally {
      setSending(false);
    }
  };
  const { handleCancelTask, handlePinMessage, handleUnpinMemory } = useRunAndPinActions({
    spaceId,
    lastSpaceIdRef,
    refreshSpaceData,
    pinnedByMessageId,
    memories,
    setMemories,
  });
  return { handleRerun, handleCancelTask, handlePinMessage, handleUnpinMemory };
}
