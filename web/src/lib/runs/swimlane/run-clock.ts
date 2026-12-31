import type { RunSwimlaneInput } from "@/lib/runs/swimlane/swimlane-input";
import {
  AHEAD_SHARE,
  AHEAD_WIDTH,
  FITTED_WIDTH,
  LABEL_CHAR,
  LABEL_PADDING,
  LIVE_SCALES,
} from "@/lib/runs/swimlane/swimlane-look";
import { known, parseMs, startMs } from "@/lib/runs/swimlane/waits";

export type RunClock = ReturnType<typeof readRunClock>;

export function readRunClock(input: RunSwimlaneInput, live: boolean) {
  const { steps, subagents = [], draft } = input;
  const fittedWidth = Math.max(120, input.fittedWidth ?? FITTED_WIDTH);
  const heard = known([
    ...steps.flatMap((s) => [startMs(s), parseMs(s.endedAt)]),
    ...subagents.flatMap((s) => [s.queued_at, s.started_at, s.ended_at].map(parseMs)),
  ]);
  const wallMs = input.nowMs ?? Date.now();
  const saidOffsetMs = input.clockOffsetMs ?? draft?.serverClockOffsetMs ?? 0;
  const offsetMs = live && heard.length ? Math.max(saidOffsetMs, Math.max(...heard) - wallMs) : saidOffsetMs;
  const serverNowMs = wallMs + offsetMs;
  const originMs =
    parseMs(draft?.started_at) ??
    parseMs(input.startedAt) ??
    (heard.length ? Math.min(...heard) : serverNowMs);
  const at = (ms: number) => Math.max(0, (ms - originMs) / 1000);
  const atTime = (iso?: string) => {
    const ms = parseMs(iso);
    return ms === undefined ? undefined : at(ms);
  };
  const endedMs = live ? undefined : parseMs(input.endedAt);
  const wallSec = endedMs !== undefined && endedMs >= originMs ? at(endedMs) : undefined;
  const finishedSec = wallSec ?? Math.max(0, (input.durationMs ?? 0) / 1000);
  const elapsed = Math.max(live ? at(serverNowMs) : finishedSec, ...heard.map(at));
  const scale = live ? LIVE_SCALES.find(([upTo]) => elapsed <= upTo)?.[1] : undefined;
  const isFitted = scale === undefined;
  const ahead = !live ? 0 : scale ? AHEAD_WIDTH / scale : Math.max(3, elapsed * AHEAD_SHARE);
  const span = Math.max(1, elapsed + ahead);
  const pixelsPerSecond = scale ?? fittedWidth / span;
  const leastSec = (LABEL_PADDING + 10 * LABEL_CHAR) / pixelsPerSecond;

  return {
    at,
    atTime,
    wallMs,
    originMs,
    offsetMs,
    elapsed,
    ahead,
    scale,
    isFitted,
    wallSec,
    finishedSec,
    pixelsPerSecond,
    leastSec,
  };
}
