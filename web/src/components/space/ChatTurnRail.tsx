import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Message, Person, StreamDraft } from "@/lib/api";
import { cn, nameOf, time } from "@/lib/utils";
import "./chat-turn-rail.css";

export type ChatTurnItem = {
  id: string;
  index: number;
  title: string;
  preview: string;
  meta: string;
};

function stripMarkdownPreview(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>-]{1,3}\s?/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildChatTurns(
  messages: readonly Message[],
  drafts: Record<string, StreamDraft>,
  people: readonly Person[],
): ChatTurnItem[] {
  const agentReplyByTask = new Map<string, string>();
  for (const m of messages) {
    if (m.kind === "agent" && m.task_id) {
      const txt = stripMarkdownPreview(String(m.body?.text ?? ""));
      if (txt) agentReplyByTask.set(m.task_id, txt);
    }
  }
  const turns: ChatTurnItem[] = [];
  for (const m of messages) {
    if (m.kind !== "task" && m.kind !== "chat") continue;
    const rawPrompt = String(m.body?.prompt ?? m.body?.text ?? "").replace(/\s+/g, " ").trim();
    const title = rawPrompt || (m.body?.file_name ? `Attached ${String(m.body.file_name)}` : "Message");
    let preview = "";
    if (m.kind === "task" && m.task_id) {
      const liveText = drafts[m.task_id]?.text;
      preview =
        agentReplyByTask.get(m.task_id) ||
        (liveText ? stripMarkdownPreview(liveText) : "") ||
        "Agent run";
    } else {
      const author = String(m.body?.author_name || nameOf(people as Person[], m.author));
      preview = `${author} · ${time(m.created_at)}`;
    }
    turns.push({
      id: m.message_id,
      index: turns.length + 1,
      title: title.slice(0, 120),
      preview: preview.slice(0, 180),
      meta: time(m.created_at),
    });
  }
  return turns;
}

export function ChatTurnRail({
  messages,
  drafts,
  people,
  feedRef,
  onSelectTurn,
}: {
  messages: readonly Message[];
  drafts: Record<string, StreamDraft>;
  people: readonly Person[];
  feedRef: React.RefObject<HTMLElement | null>;
  onSelectTurn: (messageId: string) => void;
}) {
  const turns = useMemo(() => buildChatTurns(messages, drafts, people), [messages, drafts, people]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{ turn: ChatTurnItem; top: number } | null>(null);
  const railRef = useRef<HTMLDivElement>(null);

  const syncActiveFromScroll = useCallback(() => {
    const feedEl = feedRef.current;
    if (!feedEl || turns.length === 0) return;
    const feedRect = feedEl.getBoundingClientRect();
    const focusY = feedRect.top + Math.min(180, feedRect.height * 0.35);

    let bestId: string | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    let lastAbove: string | null = null;

    for (const t of turns) {
      const node = document.getElementById(`msg-${t.id}`);
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      if (rect.top <= focusY) {
        lastAbove = t.id;
      }
      const delta = Math.abs(rect.top - focusY);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestId = t.id;
      }
    }
    const nearBottom = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 64;
    const next = nearBottom ? turns[turns.length - 1]!.id : (lastAbove ?? bestId ?? turns[0]!.id);
    setActiveId((prev) => (prev === next ? prev : next));
  }, [feedRef, turns]);

  useEffect(() => {
    syncActiveFromScroll();
    const feedEl = feedRef.current;
    if (!feedEl) return;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        syncActiveFromScroll();
      });
    };
    feedEl.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      feedEl.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [feedRef, syncActiveFromScroll]);

  useEffect(() => {
    if (hovered && !turns.some((t) => t.id === hovered.turn.id)) {
      setHovered(null);
    }
  }, [turns, hovered]);

  if (turns.length < 2) return null;

  const showPreview = (turn: ChatTurnItem, el: HTMLElement) => {
    const railRect = railRef.current?.getBoundingClientRect();
    const btnRect = el.getBoundingClientRect();
    const top = railRect ? btnRect.top - railRect.top + btnRect.height / 2 : 0;
    setHovered({ turn, top });
  };

  return (
    <nav
      ref={railRef}
      className="turn-rail"
      aria-label="Jump to conversation turn"
      data-testid="conclave-turn-rail"
      onMouseLeave={() => setHovered(null)}
    >
      <div className="turn-rail-track">
        {turns.map((turn) => {
          const isActive = turn.id === activeId;
          const isHovered = hovered?.turn.id === turn.id;
          return (
            <button
              key={turn.id}
              type="button"
              className={cn("turn-rail-tick", isActive && "is-active", isHovered && "is-hovered")}
              aria-label={`Jump to turn ${turn.index}: ${turn.title}`}
              aria-current={isActive ? "true" : undefined}
              onMouseEnter={(e) => showPreview(turn, e.currentTarget)}
              onFocus={(e) => showPreview(turn, e.currentTarget)}
              onBlur={() => setHovered(null)}
              onClick={() => {
                setActiveId(turn.id);
                onSelectTurn(turn.id);
              }}
            >
              <span className="turn-rail-bar" />
            </button>
          );
        })}
      </div>

      {hovered && (
        <div
          className="turn-rail-preview"
          style={{ top: hovered.top }}
          role="tooltip"
          data-testid="conclave-turn-rail-preview"
        >
          <div className="turn-rail-preview-title">{hovered.turn.title}</div>
          {hovered.turn.preview && (
            <div className="turn-rail-preview-body">{hovered.turn.preview}</div>
          )}
        </div>
      )}
    </nav>
  );
}
