import type { SpaceCacheEntry } from "@/lib/api";
import { useRef, useState } from "react";

export function useLoadingState(initialCache: SpaceCacheEntry | undefined) {
  const sendFallbackTimersRef = useRef<Map<string, number>>(new Map());
  const lastSpaceIdRef = useRef<string>("");
  const [loadingSpace, setLoadingSpace] = useState(!initialCache?.space);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);
  const spaceFetchSeqRef = useRef(0);
  const probeTimesRef = useRef<number[]>([]);
  return {
    sendFallbackTimersRef,
    lastSpaceIdRef,
    loadingSpace,
    setLoadingSpace,
    loadError,
    setLoadError,
    spaceFetchSeqRef,
    probeTimesRef,
  };
}
