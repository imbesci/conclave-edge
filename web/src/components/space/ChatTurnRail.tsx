import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { Message, Person, StreamDraft } from "@/lib/api";
import { cn, nameOf, time } from "@/lib/utils";
import type { MessageFeedHandle } from "./Feed";

export type ChatTurnItem = {
  id: string;
  index: number;
  title: string;
  preview: string;
  taskId?: string | null;
  hasFinalReply: boolean;
  meta: string;
};

export function stripMarkdownPreview(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*_]{3,}\s*$/gm, " ")
    .replace(/^\s{0,3}(?:>+\s*|[-*+]\s+|\d+\.\s+)/gm, "")
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(^|[\s([{"'])\*(?=\S)([^*]+?)(?<=\S)\*(?=$|[\s.,;:!?)\]}"'])/g, "$1$2")
    .replace(/(^|[\s([{"'])_(?=\S)([^_]+?)(?<=\S)_(?=$|[\s.,;:!?)\]}"'])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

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

type UseRailTrackingOptions = {
  feedRef: React.RefObject<HTMLElement | null>;
  feedListRef: RefObject<MessageFeedHandle | null> | undefined;
  turns: ChatTurnItem[];
  turnsRef: RefObject<ChatTurnItem[]>;
  activeId: string | null;
  setActiveId: Dispatch<SetStateAction<string | null>>;
  pinnedClickRef: RefObject<{ id: string; until: number } | null>;
};

function useRailTracking({
  feedRef,
  feedListRef,
  turns,
  turnsRef,
  activeId,
  setActiveId,
  pinnedClickRef,
}: UseRailTrackingOptions) {
  const syncActiveFromScroll = useCallback(() => {
    const feedEl = feedRef.current;
    const curTurns = turnsRef.current;
    if (!feedEl || curTurns.length === 0) return;

    const pin = pinnedClickRef.current;
    if (pin && performance.now() < pin.until) {
      if (curTurns.some((t) => t.id === pin.id)) {
        setActiveId((prev) => (prev === pin.id ? prev : pin.id));
        return;
      }
      pinnedClickRef.current = null;
    }

    const feedRect = feedEl.getBoundingClientRect();
    const focusOffset = Math.min(180, feedRect.height * 0.35);

    const ids = curTurns.map((t) => t.id);
    const tops = feedListRef?.current?.getMessageTops(ids);

    let bestId: string | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    let lastAbove: string | null = null;

    for (const t of curTurns) {
      let relTop: number | undefined = tops?.get(t.id);
      if (relTop === undefined) {
        const node = document.getElementById(`msg-${t.id}`);
        if (!node) continue;
        relTop = node.getBoundingClientRect().top - feedRect.top;
      }
      if (relTop <= focusOffset) {
        lastAbove = t.id;
      }
      const delta = Math.abs(relTop - focusOffset);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestId = t.id;
      }
    }

    const nearBottom = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 64;
    const next = nearBottom ? curTurns[curTurns.length - 1]!.id : (lastAbove ?? bestId ?? curTurns[0]!.id);
    setActiveId((prev) => (prev === next ? prev : next));
  }, [feedRef, feedListRef]);
  useEffect(() => {
    const feedEl = feedRef.current;
    if (!feedEl) return;
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        syncActiveFromScroll();
      });
    };
    const clearPin = () => {
      pinnedClickRef.current = null;
    };
    syncActiveFromScroll();
    feedEl.addEventListener("scroll", schedule, { passive: true });
    feedEl.addEventListener("wheel", clearPin, { passive: true });
    feedEl.addEventListener("pointerdown", clearPin, { passive: true });
    feedEl.addEventListener("touchstart", clearPin, { passive: true });
    return () => {
      feedEl.removeEventListener("scroll", schedule);
      feedEl.removeEventListener("wheel", clearPin);
      feedEl.removeEventListener("pointerdown", clearPin);
      feedEl.removeEventListener("touchstart", clearPin);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [feedRef, syncActiveFromScroll]);
  useEffect(() => {
    syncActiveFromScroll();
  }, [turns, syncActiveFromScroll]);
  const trackRef = useRef<HTMLDivElement>(null);
  const tickRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  useEffect(() => {
    if (!activeId) return;
    const track = trackRef.current;
    const btn = tickRefs.current.get(activeId);
    if (!track || !btn) return;
    const btnTop = btn.offsetTop;
    const btnBottom = btnTop + btn.offsetHeight;
    if (btnTop < track.scrollTop + 6) {
      track.scrollTop = Math.max(0, btnTop - 10);
    } else if (btnBottom > track.scrollTop + track.clientHeight - 6) {
      track.scrollTop = btnBottom - track.clientHeight + 10;
    }
  }, [activeId, turns]);
  return { trackRef, tickRefs };
}

type TurnRailProps = {
  onSelectTurn: (messageId: string) => void;
  turns: ChatTurnItem[];
  setActiveId: Dispatch<SetStateAction<string | null>>;
  pinnedClickRef: RefObject<{ id: string; until: number } | null>;
  trackRef: RefObject<HTMLDivElement | null>;
  tickRefs: RefObject<Map<string, HTMLButtonElement>>;
  hovered: { turnId: string; top: number } | null;
  setHovered: Dispatch<SetStateAction<{ turnId: string; top: number } | null>>;
  hoveredTurn: ChatTurnItem | null;
  hoveredLivePreview: string;
  railRef: RefObject<HTMLDivElement | null>;
  lastPointerTypeRef: RefObject<string>;
  effectiveActiveId: string;
  showPreview: (turn: ChatTurnItem, el: HTMLElement) => void;
  handleTickKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => void;
};

function TurnRail({
  onSelectTurn,
  turns,
  setActiveId,
  pinnedClickRef,
  trackRef,
  tickRefs,
  hovered,
  setHovered,
  hoveredTurn,
  hoveredLivePreview,
  railRef,
  lastPointerTypeRef,
  effectiveActiveId,
  showPreview,
  handleTickKeyDown,
}: TurnRailProps) {
  return (
    <nav
      ref={railRef}
      className="turn-rail"
      aria-label="Jump to conversation turn"
      data-testid="conclave-turn-rail"
      onMouseLeave={() => setHovered(null)}
    >
      <div ref={trackRef} className="turn-rail-track">
        {turns.map((turn, idx) => {
          const isActive = turn.id === effectiveActiveId;
          const isHovered = hovered?.turnId === turn.id;
          return (
            <button
              key={turn.id}
              ref={(el) => {
                if (el) tickRefs.current.set(turn.id, el);
                else tickRefs.current.delete(turn.id);
              }}
              type="button"
              tabIndex={isActive ? 0 : -1}
              className={cn("turn-rail-tick", isActive && "is-active", isHovered && "is-hovered")}
              aria-label={`Jump to turn ${turn.index}: ${turn.title}`}
              aria-current={isActive ? "true" : undefined}
              onPointerDown={(e) => {
                lastPointerTypeRef.current = e.pointerType || "mouse";
              }}
              onPointerEnter={(e) => {
                lastPointerTypeRef.current = e.pointerType || "mouse";
                if (e.pointerType !== "touch") showPreview(turn, e.currentTarget);
              }}
              onMouseEnter={(e) => {
                if (lastPointerTypeRef.current !== "touch") showPreview(turn, e.currentTarget);
              }}
              onFocus={(e) => {
                if (lastPointerTypeRef.current !== "touch") showPreview(turn, e.currentTarget);
              }}
              onBlur={() => setHovered(null)}
              onKeyDown={(e) => handleTickKeyDown(e, idx)}
              onClick={(e) => {
                pinnedClickRef.current = { id: turn.id, until: performance.now() + 700 };
                setActiveId(turn.id);
                if (
                  lastPointerTypeRef.current === "touch" ||
                  e.detail === 0 ||
                  window.matchMedia?.("(pointer: coarse)")?.matches
                ) {
                  setHovered(null);
                }
                onSelectTurn(turn.id);
              }}
            >
              <span className="turn-rail-bar" />
            </button>
          );
        })}
      </div>

      {hovered && hoveredTurn && (
        <div
          className="turn-rail-preview"
          style={{ top: hovered.top }}
          role="tooltip"
          data-testid="conclave-turn-rail-preview"
        >
          <div className="turn-rail-preview-title">{hoveredTurn.title}</div>
          {hoveredLivePreview && <div className="turn-rail-preview-body">{hoveredLivePreview}</div>}
        </div>
      )}
    </nav>
  );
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
