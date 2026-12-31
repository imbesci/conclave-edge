import { verificationApi } from "@/lib/verification/verification-api";
import { type SendCheckView } from "@/lib/verification/verification-types";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import { useRef, useState, useCallback, useEffect } from "react";
import { sendCheckListeners } from "./send-check-constants";

type UseSendCheckOptions = {
  kind: "approval" | "release";
  subjectId: string;
  isPending: boolean;
  onBlockingChange: ((blocked: boolean, reason?: string) => void) | undefined;
  applicable: boolean;
};
export function useSendCheck({
  kind,
  subjectId,
  isPending,
  onBlockingChange,
  applicable,
}: UseSendCheckOptions) {
  const onBlockingRef = useRef(onBlockingChange);
  onBlockingRef.current = onBlockingChange;
  const [data, setData] = useState<SendCheckView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const applyView = useCallback((res: SendCheckView) => {
    setData(res);
    setError(null);
    const blocked = Boolean(res.required && res.state !== "passed");
    onBlockingRef.current?.(blocked, blocked ? res.message : undefined);
    if (res.state === "needs_look") setExpanded(true);
  }, []);
  const load = useCallback(async () => {
    if (!applicable || !subjectId) return;
    try {
      const res = await verificationApi.getSendCheck(kind, subjectId);
      applyView(res);
    } catch (err: any) {
      if (err?.status === 404) {
        setData(null);
        setError(null);
        onBlockingRef.current?.(false);
      } else {
        const msg = (err as Error).message || "Could not load source check status";
        setError(msg);
        onBlockingRef.current?.(true, msg);
      }
    }
  }, [applicable, kind, subjectId, applyView]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!applicable || !subjectId) return;
    const key = `${kind}:${subjectId}`;
    let set = sendCheckListeners.get(key);
    if (!set) {
      set = new Set();
      sendCheckListeners.set(key, set);
    }
    set.add(applyView);
    return () => {
      set?.delete(applyView);
      if (set && set.size === 0) sendCheckListeners.delete(key);
    };
  }, [applicable, kind, subjectId, applyView]);
  useEffect(() => {
    if (!applicable || !isPending || data?.state !== "waiting") return;
    return startVisibleInterval(() => void load(), 2500);
  }, [applicable, isPending, data?.state, load]);
  return { data, error, expanded, setExpanded, applyView, load };
}
