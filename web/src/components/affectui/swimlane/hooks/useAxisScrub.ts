import {
  type RefObject,
  type Dispatch,
  type SetStateAction,
  useCallback,
  useRef,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import { LEFT_ORIGIN_PAD } from "../swimlane-constants";
import { clampValue } from "../logic/clamp-value";

type UseAxisScrubOptions = {
  onSeek: ((seconds: number) => void) | undefined;
  totalDuration: number;
  currentTime: number;
  viewportRef: RefObject<HTMLDivElement | null>;
  effectivePps: number;
  axisScrollRef: RefObject<HTMLDivElement | null>;
  setUserPanned: Dispatch<SetStateAction<boolean>>;
  isScrubActive: boolean;
};
export function useAxisScrub({
  onSeek,
  totalDuration,
  currentTime,
  viewportRef,
  effectivePps,
  axisScrollRef,
  setUserPanned,
  isScrubActive,
}: UseAxisScrubOptions) {
  const seekFromClientX = useCallback(
    (clientX: number) => {
      if (!isScrubActive || !onSeek) return;
      const el = axisScrollRef.current ?? viewportRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const canvasX = clientX - rect.left + el.scrollLeft;
      const t = clampValue((canvasX - LEFT_ORIGIN_PAD) / effectivePps, 0, totalDuration);
      setUserPanned(false);
      onSeek(t);
    },
    [isScrubActive, onSeek, effectivePps, totalDuration],
  );
  const scrubPointerIdRef = useRef<number | null>(null);
  const handleAxisPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!isScrubActive || e.button !== 0) return;
    e.stopPropagation();
    scrubPointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
    seekFromClientX(e.clientX);
  };
  const handleAxisPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isScrubActive || scrubPointerIdRef.current !== e.pointerId) return;
    if (e.pointerType === "mouse" && (e.buttons & 1) === 0) {
      scrubPointerIdRef.current = null;
      return;
    }
    seekFromClientX(e.clientX);
  };
  const handleAxisPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current === e.pointerId) {
      scrubPointerIdRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {}
    }
  };
  const handleAxisKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!isScrubActive || !onSeek) return;
    const step = e.shiftKey ? 5 : 1;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      next = clampValue(currentTime + step, 0, totalDuration);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      next = clampValue(currentTime - step, 0, totalDuration);
    } else if (e.key === "Home") {
      next = 0;
    } else if (e.key === "End") {
      next = totalDuration;
    }
    if (next !== null) {
      e.preventDefault();
      setUserPanned(false);
      onSeek(next);
    }
  };
  return { handleAxisPointerDown, handleAxisPointerMove, handleAxisPointerEnd, handleAxisKeyDown };
}
