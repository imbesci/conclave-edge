import type { StreamEvent } from "@/lib/api";
import type { RefObject } from "react";
import { useRoomState } from "../hooks/useRoomState";
import { reduceStreamEvent } from "./reduce-stream-event";

type StreamBatchesOptions = {
  setStreams: ReturnType<typeof useRoomState>["setStreams"];
  newerCursorRef: RefObject<string | null>;
  scrollToBottom: (force?: boolean) => void;
};
export type StreamBatches = ReturnType<typeof createStreamBatches>;

const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export function createStreamBatches({ setStreams, newerCursorRef, scrollToBottom }: StreamBatchesOptions) {
  let frame: number | undefined;
  let timer: number | undefined;
  let waiting: StreamEvent[] = [];
  let lastFlushAt = 0;
  let lastKind: string | null = null;
  const seenTasks = new Set<string>();

  const clearTimers = () => {
    if (frame !== undefined) {
      window.cancelAnimationFrame(frame);
      frame = undefined;
    }
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
    }
  };

  const cancel = () => {
    clearTimers();
    waiting = [];
    lastKind = null;
    seenTasks.clear();
  };

  const flush = () => {
    clearTimers();
    if (waiting.length === 0) return;
    const batch = waiting;
    waiting = [];
    lastFlushAt = nowMs();
    setStreams((prev) => {
      let next = prev;
      for (const ev of batch) next = reduceStreamEvent(next, ev);
      return next;
    });
    if (newerCursorRef.current === null) scrollToBottom();
  };

  const add = (ev: StreamEvent) => {
    const canWait = ev.kind === "token" || ev.kind === "thinking" || ev.kind === "writing";
    const now = nowMs();
    const isFirstForTask = !seenTasks.has(ev.task_id);
    seenTasks.add(ev.task_id);
    const phaseChanged = ev.kind !== lastKind;
    lastKind = ev.kind ?? null;
    waiting.push(ev);
    if (!canWait || isFirstForTask || phaseChanged || now - lastFlushAt >= 16) {
      flush();
      return;
    }
    if (frame === undefined) frame = window.requestAnimationFrame(flush);
    if (timer === undefined) timer = window.setTimeout(flush, 100);
  };

  return { cancel, flush, add, forgetTask: (taskId: string) => seenTasks.delete(taskId) };
}
