import type { SpaceCacheEntry } from "@/lib/api";
import { useState, useRef } from "react";

export function usePagingState(initialCache: SpaceCacheEntry | undefined) {
  const [olderCursor, setOlderCursor] = useState<string | null>(initialCache?.olderCursor ?? null);
  const olderCursorRef = useRef<string | null>(null);
  olderCursorRef.current = olderCursor;
  const [newerCursor, setNewerCursor] = useState<string | null>(null);
  const newerCursorRef = useRef<string | null>(null);
  newerCursorRef.current = newerCursor;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  loadingOlderRef.current = loadingOlder;
  const [loadingNewer, setLoadingNewer] = useState(false);
  const loadingNewerRef = useRef(false);
  loadingNewerRef.current = loadingNewer;
  const pageSeqRef = useRef(0);
  const [loadingPage, setLoadingPage] = useState(!initialCache?.messages);
  const [pagingError, setPagingError] = useState<string | null>(null);
  const [pendingLiveCount, setPendingLiveCount] = useState(0);
  return {
    olderCursor,
    setOlderCursor,
    olderCursorRef,
    newerCursor,
    setNewerCursor,
    newerCursorRef,
    loadingOlder,
    setLoadingOlder,
    loadingOlderRef,
    loadingNewer,
    setLoadingNewer,
    loadingNewerRef,
    pageSeqRef,
    loadingPage,
    setLoadingPage,
    pagingError,
    setPagingError,
    pendingLiveCount,
    setPendingLiveCount,
  };
}
