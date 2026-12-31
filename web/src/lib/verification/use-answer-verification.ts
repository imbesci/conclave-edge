import { getCacheEpoch } from "../http/cache-epoch";
import {
  ensureEpoch,
  answerStore,
  answerListeners,
  activePollers,
} from "@/lib/verification/verification-store";
import { enqueueBatchFetch } from "./answer-fetching";
import { publishAnswerVerification } from "./answer-publishing";
import { subscribeKey } from "./subscriptions";
import { verificationApi } from "@/lib/verification/verification-api";
import type { AnswerVerification } from "@/lib/verification/verification-types";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import { useState, useEffect, useCallback } from "react";

export function useAnswerVerification(
  spaceId: string,
  messageId: string,
  contentKey: string,
): {
  state: AnswerVerification | undefined;
  refreshFull: () => Promise<AnswerVerification | undefined>;
  startCheck: () => Promise<AnswerVerification | undefined>;
  updateLocal: (next: AnswerVerification) => void;
} {
  ensureEpoch();
  const [state, setState] = useState<AnswerVerification | undefined>(() => answerStore.get(messageId));

  useEffect(() => {
    ensureEpoch();
    setState(answerStore.get(messageId));
    const unsub = subscribeKey(answerListeners, messageId, () => setState(answerStore.get(messageId)));
    if (spaceId && messageId) enqueueBatchFetch(spaceId, messageId);
    return unsub;
  }, [spaceId, messageId, contentKey]);

  useEffect(() => {
    if (!messageId || (state?.status !== "queued" && state?.status !== "checking")) return;
    ensureEpoch();
    const ep = getCacheEpoch();
    let entry = activePollers.get(messageId);
    if (!entry) {
      const stop = startVisibleInterval(() => {
        void verificationApi
          .messageState(messageId)
          .then((res) => {
            if (ep === getCacheEpoch()) publishAnswerVerification(messageId, res);
          })
          .catch(() => undefined);
      }, 2500);
      entry = { refs: 0, stop };
      activePollers.set(messageId, entry);
    }
    entry.refs += 1;
    return () => {
      const cur = activePollers.get(messageId);
      if (!cur) return;
      if (--cur.refs <= 0) {
        cur.stop();
        activePollers.delete(messageId);
      }
    };
  }, [messageId, state?.status]);

  const refreshFull = useCallback(async () => {
    const ep = getCacheEpoch();
    const res = await verificationApi.messageState(messageId);
    if (ep === getCacheEpoch()) publishAnswerVerification(messageId, res);
    return res;
  }, [messageId]);

  const startCheck = useCallback(async () => {
    const ep = getCacheEpoch();
    const res = await verificationApi.checkMessage(messageId);
    if (ep === getCacheEpoch()) publishAnswerVerification(messageId, res);
    return res;
  }, [messageId]);

  const updateLocal = useCallback(
    (next: AnswerVerification) => publishAnswerVerification(messageId, next),
    [messageId],
  );
  return { state, refreshFull, startCheck, updateLocal };
}
