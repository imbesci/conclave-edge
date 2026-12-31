import { type RefObject, type Dispatch, type SetStateAction, useCallback, useEffect, useRef } from "react";
import type { MessageFeedHandle } from "../feed/feed-types";
import type { ChatTurnItem } from "./chat-turn-rail-types";

type UseRailTrackingOptions = {
  feedRef: React.RefObject<HTMLElement | null>;
  feedListRef: RefObject<MessageFeedHandle | null> | undefined;
  turns: ChatTurnItem[];
  turnsRef: RefObject<ChatTurnItem[]>;
  activeId: string | null;
  setActiveId: Dispatch<SetStateAction<string | null>>;
  pinnedClickRef: RefObject<{ id: string; until: number } | null>;
};
type UseActiveTurnSyncOptions = {
  feedRef: React.RefObject<HTMLElement | null>;
  feedListRef: RefObject<MessageFeedHandle | null> | undefined;
  turnsRef: RefObject<ChatTurnItem[]>;
  setActiveId: Dispatch<SetStateAction<string | null>>;
  pinnedClickRef: RefObject<{ id: string; until: number } | null>;
};

function useActiveTurnSync({
  feedRef,
  feedListRef,
  turnsRef,
  setActiveId,
  pinnedClickRef,
}: UseActiveTurnSyncOptions) {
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
  return syncActiveFromScroll;
}

export function useRailTracking({
  feedRef,
  feedListRef,
  turns,
  turnsRef,
  activeId,
  setActiveId,
  pinnedClickRef,
}: UseRailTrackingOptions) {
  const syncActiveFromScroll = useActiveTurnSync({
    feedRef,
    feedListRef,
    turnsRef,
    setActiveId,
    pinnedClickRef,
  });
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
