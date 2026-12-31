import type { Message } from "@/lib/api";
import { useAnswerVerification } from "@/lib/verification/use-answer-verification";
import { useState, useEffect, useCallback } from "react";
import { useVerificationActions } from "../shared/verification-shared";

export const PROOF_WIDTH_KEY = "conclave.proofWidth";
export function readProofWidth(): number {
  try {
    const raw = Number(localStorage.getItem(PROOF_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 320 && raw <= 620) return raw;
  } catch {}
  return 396;
}
export function useProofState(
  spaceId: string,
  canVerification: boolean,
  canDeskSignoff: boolean,
  message: Message,
) {
  const contentText = String(message.body?.text ?? "");
  const { state, refreshFull, startCheck, updateLocal } = useAnswerVerification(
    canVerification || canDeskSignoff ? spaceId : "",
    canVerification || canDeskSignoff ? message.message_id : "",
    canVerification || canDeskSignoff ? contentText : "",
  );
  const actions = useVerificationActions({
    messageId: message.message_id,
    state,
    startCheck,
    updateLocal,
  });
  const [loadingClaims, setLoadingClaims] = useState(false);
  useEffect(() => {
    if (!message.message_id || state?.claims !== undefined || state?.status === "none") return;
    let alive = true;
    setLoadingClaims(true);
    void refreshFull()
      .catch(() => undefined)
      .finally(() => alive && setLoadingClaims(false));
    return () => {
      alive = false;
    };
  }, [message.message_id, state?.claims, state?.status, refreshFull]);
  const [showVerified, setShowVerified] = useState(false);
  useEffect(() => {
    setShowVerified(false);
  }, [message.message_id]);
  const [width, setWidth] = useState<number>(readProofWidth);
  const persistWidth = useCallback((w: number) => {
    const clamped = Math.max(320, Math.min(620, Math.round(w)));
    setWidth(clamped);
    try {
      localStorage.setItem(PROOF_WIDTH_KEY, String(clamped));
    } catch {}
  }, []);
  const [resizing, setResizing] = useState(false);
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    setResizing(true);
    const onMove = (ev: PointerEvent) => persistWidth(startW + (startX - ev.clientX));
    const onEnd = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };
  return {
    state,
    actions,
    loadingClaims,
    showVerified,
    setShowVerified,
    width,
    persistWidth,
    resizing,
    startResize,
  };
}
