import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { Message, Person, StreamDraft } from "@/lib/api";
import { time } from "@/lib/format/times";
import { nameOf } from "@/lib/format/avatars";
import type { MessageFeedHandle } from "../feed/feed-types";
import type { ChatTurnItem } from "./chat-turn-rail-types";
import { stripMarkdownPreview } from "./chat-turn-rail-helpers";
import { useRailTracking } from "./useRailTracking";
import { TurnRail } from "./TurnRail";

const previewCache = new WeakMap<Message, string>();

function cachedAgentPreview(m: Message): string {
  const hit = previewCache.get(m);
  if (hit !== undefined) return hit;
  const computed = stripMarkdownPreview(String(m.body?.text ?? "")).slice(0, 180);
  previewCache.set(m, computed);
  return computed;
}

export function buildChatTurns(messages: readonly Message[], people: readonly Person[]): ChatTurnItem[] {
  const agentReplyByTask = new Map<string, string>();
  for (const m of messages) {
    if (m.kind === "agent" && m.task_id) {
      const txt = cachedAgentPreview(m);
      if (txt) agentReplyByTask.set(m.task_id, txt);
    }
  }
  const turns: ChatTurnItem[] = [];
  for (const m of messages) {
    if (m.kind !== "task" && m.kind !== "chat") continue;
    const rawPrompt = String(m.body?.prompt ?? m.body?.text ?? "")
      .replace(/\s+/g, " ")
      .trim();
    const title = rawPrompt || (m.body?.file_name ? `Attached ${String(m.body.file_name)}` : "Message");
    const isTask = m.kind === "task" && Boolean(m.task_id);
    const finalReply = isTask && m.task_id ? agentReplyByTask.get(m.task_id) : undefined;
    let preview = "";
    if (isTask) {
      preview = finalReply || "Agent run";
    } else {
      const author = String(m.body?.author_name || nameOf(people as Person[], m.author));
      preview = `${author} · ${time(m.created_at)}`;
    }
    turns.push({
      id: m.message_id,
      index: turns.length + 1,
      title: title.slice(0, 120),
      preview: preview.slice(0, 180),
      taskId: m.kind === "task" ? m.task_id : null,
      hasFinalReply: Boolean(finalReply),
      meta: time(m.created_at),
    });
  }
  return turns;
}

function useTurnPreview(
  turns: ChatTurnItem[],
  tickRefs: RefObject<Map<string, HTMLButtonElement>>,
  setHovered: Dispatch<SetStateAction<{ turnId: string; top: number } | null>>,
  railRef: RefObject<HTMLDivElement | null>,
) {
  const showPreview = (turn: ChatTurnItem, el: HTMLElement) => {
    const rail = railRef.current;
    const stage = rail?.parentElement;
    const railRect = rail?.getBoundingClientRect();
    const btnRect = el.getBoundingClientRect();
    const rawTop = railRect ? btnRect.top - railRect.top + btnRect.height / 2 : 0;
    if (railRect && stage) {
      const stageRect = stage.getBoundingClientRect();
      const halfCard = 52;
      const minTop = stageRect.top - railRect.top + halfCard;
      const maxTop = stageRect.bottom - railRect.top - halfCard;
      const clamped = maxTop >= minTop ? Math.max(minTop, Math.min(maxTop, rawTop)) : rawTop;
      setHovered({ turnId: turn.id, top: clamped });
      return;
    }
    setHovered({ turnId: turn.id, top: rawTop });
  };
  const focusTickAt = (nextIdx: number) => {
    const target = turns[nextIdx];
    if (!target) return;
    const btn = tickRefs.current.get(target.id);
    btn?.focus();
    if (btn) showPreview(target, btn);
  };
  const handleTickKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusTickAt(Math.min(turns.length - 1, idx + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusTickAt(Math.max(0, idx - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      focusTickAt(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusTickAt(turns.length - 1);
    } else if (e.key === "Escape") {
      setHovered(null);
      e.currentTarget.blur();
    }
  };
  return { showPreview, handleTickKeyDown };
}

export function ChatTurnRail({
  messages,
  drafts,
  people,
  feedRef,
  feedListRef,
  onSelectTurn,
}: {
  messages: readonly Message[];
  drafts: Record<string, StreamDraft>;
  people: readonly Person[];
  feedRef: React.RefObject<HTMLElement | null>;
  feedListRef?: React.RefObject<MessageFeedHandle | null>;
  onSelectTurn: (messageId: string) => void;
}) {
  const turns = useMemo(() => buildChatTurns(messages, people), [messages, people]);
  const turnsRef = useRef<ChatTurnItem[]>(turns);
  turnsRef.current = turns;
  const [activeId, setActiveId] = useState<string | null>(null);
  const pinnedClickRef = useRef<{ id: string; until: number } | null>(null);
  const { trackRef, tickRefs } = useRailTracking({
    feedRef,
    feedListRef,
    turns,
    turnsRef,
    activeId,
    setActiveId,
    pinnedClickRef,
  });
  const [hovered, setHovered] = useState<{ turnId: string; top: number } | null>(null);
  useEffect(() => {
    if (hovered && !turns.some((t) => t.id === hovered.turnId)) {
      setHovered(null);
    }
  }, [turns, hovered]);
  const hoveredTurn = useMemo(() => {
    if (!hovered) return null;
    return turns.find((t) => t.id === hovered.turnId) ?? null;
  }, [hovered, turns]);
  const hoveredLivePreview = useMemo(() => {
    if (!hoveredTurn) return "";
    if (!hoveredTurn.hasFinalReply && hoveredTurn.taskId) {
      const liveText = drafts[hoveredTurn.taskId]?.text;
      if (liveText) return stripMarkdownPreview(liveText).slice(0, 180);
    }
    return hoveredTurn.preview;
  }, [hoveredTurn, drafts]);
  const railRef = useRef<HTMLDivElement>(null);
  const lastPointerTypeRef = useRef<string>("mouse");
  if (turns.length < 2) return null;
  const effectiveActiveId =
    activeId && turns.some((t) => t.id === activeId) ? activeId : turns[turns.length - 1]!.id;
  const { showPreview, handleTickKeyDown } = useTurnPreview(turns, tickRefs, setHovered, railRef);
  return (
    <TurnRail
      onSelectTurn={onSelectTurn}
      turns={turns}
      setActiveId={setActiveId}
      pinnedClickRef={pinnedClickRef}
      trackRef={trackRef}
      tickRefs={tickRefs}
      hovered={hovered}
      setHovered={setHovered}
      hoveredTurn={hoveredTurn}
      hoveredLivePreview={hoveredLivePreview}
      railRef={railRef}
      lastPointerTypeRef={lastPointerTypeRef}
      effectiveActiveId={effectiveActiveId}
      showPreview={showPreview}
      handleTickKeyDown={handleTickKeyDown}
    />
  );
}
