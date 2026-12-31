import { useRef, useLayoutEffect, useState } from "react";
import type { ThinkingStateStatus } from "./thinking-state-types";

export function parseStartMs(startedAt?: number | string): number | null {
  if (typeof startedAt === "number" && Number.isFinite(startedAt)) return startedAt;
  if (typeof startedAt === "string") {
    const parsed = Date.parse(startedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}
type UseOpenStateOptions = {
  startedAt: string | number | undefined;
  defaultOpen: boolean;
  openProp: boolean | undefined;
  onOpenChange: ((open: boolean) => void) | undefined;
  collapseOnDone: boolean;
  status: ThinkingStateStatus;
  isThinking: boolean;
};
export function useOpenState({
  startedAt,
  defaultOpen,
  openProp,
  onOpenChange,
  collapseOnDone,
  status,
  isThinking,
}: UseOpenStateOptions) {
  const onOpenChangeRef = useRef(onOpenChange);
  useLayoutEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  });
  const [openState, setOpenState] = useState(defaultOpen);
  const prevStatusRef = useRef<ThinkingStateStatus>(status);
  useLayoutEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;
    if (collapseOnDone && prev !== "done" && status === "done") {
      if (openProp === undefined) setOpenState(false);
      onOpenChangeRef.current?.(false);
    }
  }, [status, collapseOnDone, openProp]);
  const parsedStart = parseStartMs(startedAt);
  const prevExplicitStartRef = useRef<number | null>(parsedStart);
  const [anchorMs, setAnchorMs] = useState<number | null>(() =>
    isThinking ? (parsedStart ?? Date.now()) : null,
  );
  const [capturedSeconds, setCapturedSeconds] = useState<number | null>(null);
  const prevThinkingRef = useRef<boolean>(isThinking);
  useLayoutEffect(() => {
    const wasThinking = prevThinkingRef.current;
    const explicitStartChanged = parsedStart !== null && parsedStart !== prevExplicitStartRef.current;
    prevThinkingRef.current = isThinking;
    prevExplicitStartRef.current = parsedStart;

    if (explicitStartChanged && isThinking) {
      setAnchorMs(parsedStart);
      setCapturedSeconds(null);
      return;
    }

    if (isThinking && !wasThinking) {
      setAnchorMs((prev) => parsedStart ?? prev ?? Date.now());
      setCapturedSeconds(null);
    } else if (!isThinking && wasThinking) {
      const base = parsedStart ?? anchorMs;
      if (base !== null) {
        setCapturedSeconds(Math.max(0, Math.floor((Date.now() - base) / 1000)));
      }
    }
  }, [isThinking, parsedStart, anchorMs]);
  return { openState, setOpenState, anchorMs, capturedSeconds };
}
