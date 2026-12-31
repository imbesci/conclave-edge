import { getCacheEpoch } from "@/lib/api";
import { publishAnswerVerification } from "@/lib/verification/answer-publishing";
import { ensureEpoch, storeEpoch, pendingBatches } from "@/lib/verification/verification-store";
import { verificationApi } from "@/lib/verification/verification-api";

export function refreshAnswerVerification(messageId: string): void {
  ensureEpoch();
  const ep = storeEpoch;
  void verificationApi
    .messageState(messageId)
    .then((res) => {
      if (ep === getCacheEpoch()) publishAnswerVerification(messageId, res);
    })
    .catch(() => undefined);
}
export function enqueueBatchFetch(spaceId: string, messageId: string): void {
  ensureEpoch();
  const ep = storeEpoch;
  let batch = pendingBatches.get(spaceId);
  if (!batch) {
    batch = { ids: new Set() };
    pendingBatches.set(spaceId, batch);
  }
  batch.ids.add(messageId);
  if (batch.timer !== undefined) return;
  batch.timer = window.setTimeout(() => {
    const taken = pendingBatches.get(spaceId);
    pendingBatches.delete(spaceId);
    if (!taken || taken.ids.size === 0 || ep !== getCacheEpoch()) return;
    const allIds = [...taken.ids];
    for (let i = 0; i < allIds.length; i += 80) {
      void verificationApi
        .spaceStates(spaceId, allIds.slice(i, i + 80))
        .then((res) => {
          if (ep !== getCacheEpoch()) return;
          for (const [mid, st] of Object.entries(res.messages ?? {})) publishAnswerVerification(mid, st);
        })
        .catch(() => undefined);
    }
  }, 40);
}
