import { ensureEpoch, answerStore, answerListeners } from "@/lib/verification/verification-store";
import { notifyKey } from "@/lib/verification/subscriptions";
import type { AnswerVerification } from "@/lib/verification/verification-types";

export function publishAnswerVerification(messageId: string, state: AnswerVerification): void {
  ensureEpoch();
  const prev = answerStore.get(messageId);
  const keepClaims =
    state.claims === undefined &&
    prev?.claims !== undefined &&
    prev.status === state.status &&
    prev.total === state.total &&
    prev.passed === state.passed &&
    (prev.pending ?? 0) === (state.pending ?? 0);
  answerStore.set(messageId, keepClaims ? { ...state, claims: prev.claims } : state);
  notifyKey(answerListeners, messageId);
}
