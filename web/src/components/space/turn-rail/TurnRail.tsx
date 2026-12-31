import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction, RefObject } from "react";
import type { ChatTurnItem } from "./chat-turn-rail-types";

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
export function TurnRail({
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
