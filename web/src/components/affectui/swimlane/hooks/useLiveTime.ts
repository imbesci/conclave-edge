import { useState, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { useCardSettings } from "./useCardSettings";
import { clampValue } from "../logic/clamp-value";
import type { SwimlaneCardStatus } from "../swimlane-types";

export function parseTimestampMs(val?: number | string): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}
type UseLiveTimeOptions = {
  status: SwimlaneCardStatus;
  currentTimeProp: number | undefined;
  startedAt: string | number | undefined;
  live: boolean;
  loop: boolean;
  cardSettings: ReturnType<typeof useCardSettings>;
  isExpanded: boolean;
};
type UseLiveClockOptions = {
  status: SwimlaneCardStatus;
  currentTimeProp: number | undefined;
  live: boolean;
  loop: boolean;
  isExpanded: boolean;
  safeRate: number;
  safeLoopStart: number;
  totalDuration: number;
  parsedStartMs: number | null;
  liveTime: number;
  setLiveTime: Dispatch<SetStateAction<number>>;
};

function useLiveClock({
  status,
  currentTimeProp,
  live,
  loop,
  isExpanded,
  safeRate,
  safeLoopStart,
  totalDuration,
  parsedStartMs,
  liveTime,
  setLiveTime,
}: UseLiveClockOptions) {
  const liveAnchorRef = useRef<{ wallMs: number; baseSec: number }>({
    wallMs: Date.now(),
    baseSec: liveTime,
  });
  useEffect(() => {
    if (!live || status !== "running" || currentTimeProp !== undefined) return;
    const nowWall = Date.now();
    liveAnchorRef.current =
      parsedStartMs !== null ? { wallMs: parsedStartMs, baseSec: 0 } : { wallMs: nowWall, baseSec: liveTime };

    if (!isExpanded) {
      const id = window.setInterval(() => {
        const anchor = liveAnchorRef.current;
        const raw = anchor.baseSec + ((Date.now() - anchor.wallMs) / 1000) * safeRate;
        if (raw >= totalDuration) {
          if (loop) {
            const span = Math.max(0.001, totalDuration - safeLoopStart);
            setLiveTime(safeLoopStart + ((raw - safeLoopStart) % span));
          } else {
            setLiveTime(totalDuration);
            window.clearInterval(id);
          }
        } else {
          setLiveTime(Math.max(0, raw));
        }
      }, 250);
      return () => window.clearInterval(id);
    }

    let rafId = 0;
    const step = () => {
      const anchor = liveAnchorRef.current;
      const raw = anchor.baseSec + ((Date.now() - anchor.wallMs) / 1000) * safeRate;
      if (raw >= totalDuration) {
        if (loop) {
          const span = Math.max(0.001, totalDuration - safeLoopStart);
          setLiveTime(safeLoopStart + ((raw - safeLoopStart) % span));
          rafId = window.requestAnimationFrame(step);
        } else {
          setLiveTime(totalDuration);
        }
        return;
      }
      setLiveTime(Math.max(0, raw));
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    live,
    status,
    currentTimeProp,
    parsedStartMs,
    safeRate,
    totalDuration,
    loop,
    safeLoopStart,
    isExpanded,
  ]);
}

export function useLiveTime({
  status,
  currentTimeProp,
  startedAt,
  live,
  loop,
  cardSettings,
  isExpanded,
}: UseLiveTimeOptions) {
  const { safeRate, safeLoopStart, totalDuration } = cardSettings;

  const parsedStartMs = parseTimestampMs(startedAt);
  const [liveTime, setLiveTime] = useState<number>(() => {
    if (typeof currentTimeProp === "number" && Number.isFinite(currentTimeProp)) {
      return Math.max(0, currentTimeProp);
    }
    if (status === "done") return totalDuration;
    if (parsedStartMs !== null) {
      return clampValue(((Date.now() - parsedStartMs) / 1000) * safeRate, 0, totalDuration);
    }
    return 0;
  });
  useEffect(() => {
    if (typeof currentTimeProp === "number" && Number.isFinite(currentTimeProp)) {
      setLiveTime(Math.max(0, currentTimeProp));
      return;
    }
    if (status === "done") {
      setLiveTime(totalDuration);
      return;
    }
    if (parsedStartMs !== null) {
      const elapsed = ((Date.now() - parsedStartMs) / 1000) * safeRate;
      const span = Math.max(0.001, totalDuration - safeLoopStart);
      const next =
        loop && elapsed >= totalDuration
          ? safeLoopStart + ((elapsed - safeLoopStart) % span)
          : clampValue(elapsed, 0, totalDuration);
      setLiveTime(next);
    }
  }, [currentTimeProp, status, totalDuration, parsedStartMs, safeRate, loop, safeLoopStart]);
  useLiveClock({
    status,
    currentTimeProp,
    live,
    loop,
    isExpanded,
    safeRate,
    safeLoopStart,
    totalDuration,
    parsedStartMs,
    liveTime,
    setLiveTime,
  });
  return liveTime;
}
