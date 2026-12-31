import { getCacheEpoch, onClearClientCaches } from "@/lib/api";
import type { MonitorSummary } from "@/lib/monitors/monitor-types";
import { monitorsApi } from "@/lib/monitors/monitors-api";

type CacheEntry = { ts: number; data?: MonitorSummary[]; inflight?: Promise<MonitorSummary[]> };
const spaceCache = new Map<string, CacheEntry>();
const listeners = new Set<() => void>();
const CACHE_TTL_MS = 12000;

onClearClientCaches(() => spaceCache.clear());

export function subscribeSpaceMonitors(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function invalidateSpaceMonitors(spaceId?: string): void {
  if (spaceId) spaceCache.delete(spaceId);
  else spaceCache.clear();
  for (const fn of listeners) fn();
}

export async function getSpaceMonitorsCached(spaceId: string): Promise<MonitorSummary[]> {
  if (!spaceId) return [];
  const now = Date.now();
  const hit = spaceCache.get(spaceId);
  if (hit?.data && now - hit.ts < CACHE_TTL_MS) return hit.data;
  if (hit?.inflight) return hit.inflight;
  const epoch = getCacheEpoch();
  const inflight = monitorsApi
    .list(spaceId, 100)
    .then((res) => {
      if (getCacheEpoch() === epoch) spaceCache.set(spaceId, { ts: Date.now(), data: res.monitors });
      return res.monitors;
    })
    .catch(() => {
      if (getCacheEpoch() === epoch) spaceCache.delete(spaceId);
      return [] as MonitorSummary[];
    });
  spaceCache.set(spaceId, { ts: now, data: hit?.data, inflight });
  return inflight;
}
