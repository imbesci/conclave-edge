import { type RefObject, useRef, useCallback, useEffect, useState } from "react";
import { clampValue } from "../logic/clamp-value";

export function useTimelineRefs(
  fitToWidth: boolean,
  isExpanded: boolean,
  lastAxisSyncedRef: RefObject<number | null>,
) {
  const axisScrollRef = useRef<HTMLDivElement>(null);
  const syncAxisScrollLeft = useCallback((sl: number) => {
    const axis = axisScrollRef.current;
    if (!axis) return;
    const axisMax = axis.scrollWidth - axis.clientWidth;
    const target = axisMax > 0 ? clampValue(sl, 0, axisMax) : sl;
    if (Math.abs(axis.scrollLeft - target) > 0.5) {
      lastAxisSyncedRef.current = target;
      axis.scrollLeft = target;
    }
  }, []);
  const windowDragCleanupRef = useRef<(() => void) | null>(null);
  const detachWindowDragListeners = useCallback(() => {
    windowDragCleanupRef.current?.();
    windowDragCleanupRef.current = null;
  }, []);
  const suppressClickTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      detachWindowDragListeners();
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
    };
  }, [detachWindowDragListeners]);
  const [userPanned, setUserPanned] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    originClientX: number;
    startClientX: number;
    startScrollLeft: number;
    moved: boolean;
    fromPill: boolean;
    captured: boolean;
    wasPanned: boolean;
    captureEl: HTMLDivElement;
  } | null>(null);
  useEffect(() => {
    if (fitToWidth || !isExpanded) {
      setUserPanned(false);
      detachWindowDragListeners();
      dragRef.current = null;
      setIsPanning(false);
    }
  }, [fitToWidth, isExpanded, detachWindowDragListeners]);
  return {
    axisScrollRef,
    syncAxisScrollLeft,
    windowDragCleanupRef,
    detachWindowDragListeners,
    suppressClickTimerRef,
    userPanned,
    setUserPanned,
    isPanning,
    setIsPanning,
    dragRef,
  };
}
