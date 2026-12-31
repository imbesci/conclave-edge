import { memoriesApi } from "@/lib/memories/memories-api";
import {
  type GovernedMemory,
  type MemoryShare,
  type MemoryChangeRequest,
  type MemoryAuthority,
} from "@/lib/memories/memory-types";
import { type Dispatch, type SetStateAction, useState, useEffect, useRef, useCallback } from "react";
import { toast } from "sonner";

export function useMemoryLibrary(query: string): {
  memories: GovernedMemory[];
  shares: { incoming: MemoryShare[]; outgoing: MemoryShare[] };
  requests: MemoryChangeRequest[];
  autoEnabled: boolean;
  loading: boolean;
  editAuthority: MemoryAuthority;
  setEditAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  loadAll: () => Promise<void>;
} {
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQuery(trimmed), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const [memories, setMemories] = useState<GovernedMemory[]>([]);
  const [shares, setShares] = useState<{ incoming: MemoryShare[]; outgoing: MemoryShare[] }>({
    incoming: [],
    outgoing: [],
  });
  const [requests, setRequests] = useState<MemoryChangeRequest[]>([]);
  const loadSeqRef = useRef(0);
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [editAuthority, setEditAuthority] = useState<MemoryAuthority>("directive");
  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const [memRes, candRes, shRes, reqRes] = await Promise.all([
        memoriesApi.list({ status: "active", q: debouncedQuery || undefined, limit: 200 }),
        memoriesApi.list({ status: "candidate", q: debouncedQuery || undefined, limit: 100 }),
        memoriesApi.listShares(),
        memoriesApi.listChangeRequests(),
      ]);
      if (loadSeqRef.current !== seq) return;
      const combined = new Map<string, GovernedMemory>();
      for (const m of memRes.memories) combined.set(m.memory_id, m);
      for (const m of candRes.memories) combined.set(m.memory_id, m);
      setMemories([...combined.values()]);
      setAutoEnabled(memRes.autonomous_memory_enabled);
      setShares(shRes);
      setRequests(reqRes);
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      toast.error((err as Error).message || "Could not load memories");
    } finally {
      if (loadSeqRef.current === seq) setLoading(false);
    }
  }, [debouncedQuery]);
  useEffect(() => {
    void loadAll();
  }, [loadAll]);
  return { memories, shares, requests, autoEnabled, loading, editAuthority, setEditAuthority, loadAll };
}
