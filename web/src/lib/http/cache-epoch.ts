import { resetServerClock } from "./server-clock";

let cacheEpoch = 0;
const cacheClearers = new Set<() => void>();

export function getCacheEpoch(): number {
  return cacheEpoch;
}

export function onClearClientCaches(clear: () => void): void {
  cacheClearers.add(clear);
}

export function clearClientCaches(): void {
  cacheEpoch++;
  resetServerClock();
  for (const clear of cacheClearers) clear();
}
