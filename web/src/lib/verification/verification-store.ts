import { getCacheEpoch } from "../http/cache-epoch";
import { settingStore, inflightSettings } from "./setting-store";
import type { AnswerVerification } from "@/lib/verification/verification-types";

export let storeEpoch = -1;
export const answerStore = new Map<string, AnswerVerification>();
export const answerListeners = new Map<string, Set<() => void>>();
export const pendingBatches = new Map<string, { ids: Set<string>; timer?: number }>();
export const activePollers = new Map<string, { refs: number; stop: () => void }>();
export function ensureEpoch(): void {
  const cur = getCacheEpoch();
  if (storeEpoch === cur) return;
  storeEpoch = cur;
  answerStore.clear();
  settingStore.clear();
  inflightSettings.clear();
  for (const b of pendingBatches.values()) if (b.timer) window.clearTimeout(b.timer);
  pendingBatches.clear();
  for (const p of activePollers.values()) p.stop();
  activePollers.clear();
}
