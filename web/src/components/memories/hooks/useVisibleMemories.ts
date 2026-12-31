import type { GovernedMemory, MemoryChangeRequest } from "@/lib/memories/memory-types";
import { type Dispatch, type SetStateAction, useMemo, useState } from "react";
import type { MemoriesTab } from "../memories-types";

export type PersonalScopeFilter = "all" | "personal" | "session";

export function useVisibleMemories(
  memories: GovernedMemory[],
  requests: MemoryChangeRequest[],
  tab: MemoriesTab,
): {
  personalMemories: GovernedMemory[];
  personalOnlyCount: number;
  sessionOnlyCount: number;
  spaceMemories: GovernedMemory[];
  divisionMemories: GovernedMemory[];
  candidateMemories: GovernedMemory[];
  pendingRequests: MemoryChangeRequest[];
  scopeFilter: PersonalScopeFilter;
  setScopeFilter: Dispatch<SetStateAction<PersonalScopeFilter>>;
  visibleMemories: GovernedMemory[];
} {
  const personalMemories = useMemo(
    () =>
      memories.filter(
        (m) =>
          m.status === "active" &&
          (m.effective_scope === "personal" || m.scope === "personal" || m.scope === "session"),
      ),
    [memories],
  );
  const personalOnlyCount = useMemo(
    () => personalMemories.filter((m) => (m.effective_scope || m.scope) === "personal").length,
    [personalMemories],
  );
  const sessionOnlyCount = useMemo(
    () => personalMemories.filter((m) => (m.effective_scope || m.scope) === "session").length,
    [personalMemories],
  );
  const spaceMemories = useMemo(
    () =>
      memories.filter((m) => m.status === "active" && (m.effective_scope === "space" || m.scope === "space")),
    [memories],
  );
  const divisionMemories = useMemo(
    () =>
      memories.filter(
        (m) => m.status === "active" && (m.effective_scope === "division" || m.scope === "division"),
      ),
    [memories],
  );
  const candidateMemories = useMemo(
    () =>
      memories
        .filter((m) => m.status === "candidate")
        .sort(
          (a, b) =>
            Number(b.graduation_ready) - Number(a.graduation_ready) ||
            b.distinct_sessions - a.distinct_sessions,
        ),
    [memories],
  );
  const pendingRequests = useMemo(() => requests.filter((r) => r.status === "pending"), [requests]);
  const [scopeFilter, setScopeFilter] = useState<PersonalScopeFilter>("all");
  const visibleMemories = useMemo(() => {
    if (tab === "personal") {
      if (scopeFilter === "personal") {
        return personalMemories.filter((m) => (m.effective_scope || m.scope) === "personal");
      }
      if (scopeFilter === "session") {
        return personalMemories.filter((m) => (m.effective_scope || m.scope) === "session");
      }
      return personalMemories;
    }
    if (tab === "space") return spaceMemories;
    if (tab === "division") return divisionMemories;
    if (tab === "candidates") return candidateMemories;
    return [];
  }, [tab, scopeFilter, personalMemories, spaceMemories, divisionMemories, candidateMemories]);
  return {
    personalMemories,
    personalOnlyCount,
    sessionOnlyCount,
    spaceMemories,
    divisionMemories,
    candidateMemories,
    pendingRequests,
    scopeFilter,
    setScopeFilter,
    visibleMemories,
  };
}
