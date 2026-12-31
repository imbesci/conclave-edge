import { useCallback, useEffect, useSyncExternalStore } from "react";

import { api, observeServerTime, onClearClientCaches, type RunState } from "../api";

const TERMINAL = ["done", "completed", "failed", "cancelled", "canceled"];
export const isRunOver = (status?: string | null): boolean => Boolean(status && TERMINAL.includes(status));

export const POLL_MS = 2500;
export const STREAMING_POLL_MS = 8000;
export const SETTLE_TRIES = 4;
const BACKOFF_MS = [4000, 8000, 16_000, 30_000];
const PERMANENT = [401, 403, 404];
export const MAX_IDLE_RUNS = 64;

export type RunInterest = {
  active?: boolean;
  streaming?: boolean;
  settle?: boolean;
  initialDelayMs?: number;
};

type Subscriber = { notify: () => void; interest: RunInterest; tries: number };
type Entry = {
  id: string;
  state?: RunState;
  unavailable: boolean;
  subscribers: Set<Subscriber>;
  request?: Promise<void>;
  failures: number;
  dueAt?: number;
  timer?: number;
};

const entries = new Map<string, Entry>();
const requestedHistoricalRuns = new Set<string>();
const MAX_REQUESTED_HISTORICAL = 512;
let watchingTab = false;

const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

function entryOf(id: string): Entry {
  const entry = entries.get(id) ?? {
    id,
    unavailable: false,
    subscribers: new Set<Subscriber>(),
    failures: 0,
  };
  entries.delete(id);
  entries.set(id, entry);
  return entry;
}

function leave(entry: Entry, subscriber: Subscriber) {
  entry.subscribers.delete(subscriber);
  if (entry.subscribers.size === 0) {
    unschedule(entry);
    entry.failures = 0;
  }
  watchTab();
  dropIdle();
}

function dropIdle() {
  const idle = [...entries.values()].filter((e) => e.subscribers.size === 0);
  for (const e of idle.slice(0, Math.max(0, idle.length - MAX_IDLE_RUNS))) entries.delete(e.id);
}

const notify = (entry: Entry) => {
  for (const s of [...entry.subscribers]) s.notify();
};

const isSettled = (entry: Entry) =>
  entry.unavailable || (isRunOver(entry.state?.status) && entry.state?.workflow !== null);

function unschedule(entry: Entry) {
  window.clearTimeout(entry.timer);
  entry.timer = entry.dueAt = undefined;
}

function schedule(entry: Entry, ms: number) {
  const dueAt = Date.now() + ms;
  if (entry.dueAt !== undefined && entry.dueAt <= dueAt) return;
  window.clearTimeout(entry.timer);
  entry.dueAt = dueAt;
  entry.timer = isHidden() ? undefined : window.setTimeout(() => ask(entry), ms);
}

function pace(entry: Entry): number | undefined {
  if (isSettled(entry) || entry.subscribers.size === 0) return undefined;
  if (entry.failures > 0) return BACKOFF_MS[Math.min(entry.failures, BACKOFF_MS.length) - 1];
  if (isRunOver(entry.state?.status)) {
    const wantsRetry = [...entry.subscribers].some(
      ({ interest, tries }) => (interest.active || interest.settle) && tries < SETTLE_TRIES,
    );
    return wantsRetry ? POLL_MS : undefined;
  }
  const waits = [...entry.subscribers].flatMap(({ interest, tries }) => {
    if (interest.active) return [interest.streaming ? STREAMING_POLL_MS : POLL_MS];
    return interest.settle && tries < SETTLE_TRIES ? [POLL_MS] : [];
  });
  return waits.length ? Math.min(...waits) : undefined;
}

function ask(entry: Entry): void {
  if (entry.request) return;
  unschedule(entry);
  const isCurrent = () => entry.request === request;
  const settle = () => {
    entry.request = undefined;
    const wait = pace(entry);
    if (wait !== undefined) schedule(entry, wait);
  };
  const request: Promise<void> = api.run(entry.id).then(
    (state) => {
      if (!isCurrent()) return;
      entry.failures = 0;
      for (const s of entry.subscribers) s.tries += 1;
      observeServerTime(state?.server_time);
      if (state?.status) entry.state = state;
      settle();
      notify(entry);
    },
    (err: unknown) => {
      if (!isCurrent()) return;
      entry.unavailable = PERMANENT.includes((err as { status?: number } | null)?.status ?? 0);
      entry.failures += 1;
      settle();
      if (entry.unavailable) notify(entry);
    },
  );
  entry.request = request;
}

function onTabChange() {
  for (const entry of [...entries.values()]) {
    if (isHidden()) {
      window.clearTimeout(entry.timer);
      entry.timer = undefined;
    } else if (entry.dueAt !== undefined) ask(entry);
  }
}

function watchTab() {
  const wanted = [...entries.values()].some((e) => e.subscribers.size > 0);
  if (wanted === watchingTab || typeof document === "undefined") return;
  watchingTab = wanted;
  if (wanted) document.addEventListener("visibilitychange", onTabChange);
  else document.removeEventListener("visibilitychange", onTabChange);
}

export function markRunStepsRequested(taskId: string): void {
  if (requestedHistoricalRuns.has(taskId)) return;
  if (requestedHistoricalRuns.size >= MAX_REQUESTED_HISTORICAL) {
    const oldest = requestedHistoricalRuns.values().next().value;
    if (oldest !== undefined) requestedHistoricalRuns.delete(oldest);
  }
  requestedHistoricalRuns.add(taskId);
}

export const wereRunStepsRequested = (taskId: string): boolean => requestedHistoricalRuns.has(taskId);

export const getRunSnapshot = (taskId: string): RunState | undefined => entries.get(taskId)?.state;

export const isRunUnavailable = (taskId: string): boolean => entries.get(taskId)?.unavailable ?? false;

export function retryRun(taskId: string): void {
  const entry = entries.get(taskId);
  if (!entry) return;
  entry.unavailable = false;
  entry.failures = 0;
  ask(entry);
}

export function subscribeRunState(taskId: string, interest: RunInterest, onChange: () => void): () => void {
  const entry = entryOf(taskId);
  const subscriber: Subscriber = { notify: onChange, interest, tries: 0 };
  entry.subscribers.add(subscriber);
  watchTab();
  if (!isSettled(entry) && !entry.request) {
    if (entry.failures > 0) schedule(entry, pace(entry)!);
    else if (interest.initialDelayMs) schedule(entry, interest.initialDelayMs);
    else ask(entry);
  }
  return () => leave(entry, subscriber);
}

export function clearRunStore(): void {
  requestedHistoricalRuns.clear();
  for (const entry of [...entries.values()]) {
    unschedule(entry);
    entry.state = entry.request = undefined;
    entry.unavailable = false;
    entry.failures = 0;
    if (entry.subscribers.size === 0) entries.delete(entry.id);
    else {
      notify(entry);
      schedule(entry, 0);
    }
  }
  watchTab();
}
onClearClientCaches(clearRunStore);

export function useRunUnavailable(taskId: string | undefined): boolean {
  const listen = useCallback(
    (onChange: () => void) => {
      if (!taskId) return () => {};
      const entry = entryOf(taskId);
      const reader: Subscriber = { notify: onChange, interest: {}, tries: 0 };
      entry.subscribers.add(reader);
      return () => leave(entry, reader);
    },
    [taskId],
  );
  return useSyncExternalStore(listen, () => (taskId ? isRunUnavailable(taskId) : false));
}

export function useRunState(taskId: string | undefined, interest: RunInterest): RunState | undefined {
  const { active = false, streaming = false, settle = false, initialDelayMs } = interest;
  const listen = useCallback(
    (onChange: () => void) => {
      if (!taskId) return () => {};
      const entry = entryOf(taskId);
      const reader: Subscriber = { notify: onChange, interest: {}, tries: 0 };
      entry.subscribers.add(reader);
      return () => leave(entry, reader);
    },
    [taskId],
  );
  useEffect(() => {
    if (!taskId) return;
    return subscribeRunState(taskId, { active, streaming, settle, initialDelayMs }, () => {});
  }, [taskId, active, streaming, settle, initialDelayMs]);
  return useSyncExternalStore(listen, () => (taskId ? getRunSnapshot(taskId) : undefined));
}
