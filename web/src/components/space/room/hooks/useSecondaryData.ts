import { api, setCachedSpace } from "@/lib/api";
import { getCacheEpoch } from "@/lib/http/cache-epoch";
import { type RefObject, useCallback } from "react";
import { useRoomState } from "./useRoomState";

type UseSecondaryDataOptions = {
  room: ReturnType<typeof useRoomState>;
  lastSpaceIdRef: RefObject<string>;
};
export function useSecondaryData({ room, lastSpaceIdRef }: UseSecondaryDataOptions) {
  const {
    setFiles,
    filesRef,
    setMemories,
    memoriesRef,
    setApprovals,
    approvalsRef,
    setTasks,
    setMemoriesLoaded,
    setBindings,
    setSkills,
    setFreshTasksOf,
  } = room;

  const loadSecondaryData = useCallback((sid: string, ep: number, opts?: { skipTasks?: boolean }) => {
    const calls: Promise<unknown>[] = [
      api.artifacts(sid).then((f) => {
        if (lastSpaceIdRef.current !== sid) return;
        filesRef.current = f;
        setFiles(f);
        setCachedSpace(sid, { files: f }, ep);
      }),
      api.memories(sid).then((m) => {
        if (lastSpaceIdRef.current !== sid) return;
        memoriesRef.current = m;
        setMemories(m);
        setMemoriesLoaded(true);
        setCachedSpace(sid, { memories: m }, ep);
      }),
      api.approvals().then((a) => {
        if (lastSpaceIdRef.current !== sid) return;
        const scoped = a.filter((x) => !x.space_id || x.space_id === sid);
        approvalsRef.current = scoped;
        setApprovals(scoped);
      }),
      api.channelBindings(sid).then((b) => {
        if (lastSpaceIdRef.current !== sid) return;
        setBindings(b);
        setCachedSpace(sid, { bindings: b }, ep);
      }),
      api.skills(sid).then((sk) => {
        if (lastSpaceIdRef.current !== sid) return;
        setSkills(sk);
        setCachedSpace(sid, { skills: sk }, ep);
      }),
    ];
    if (!opts?.skipTasks) {
      calls.push(
        api.spaceTasks(sid).then((t) => {
          if (lastSpaceIdRef.current !== sid) return;
          setTasks(t);
          setFreshTasksOf(sid);
          setCachedSpace(sid, { tasks: t }, ep);
        }),
      );
    }
    void Promise.allSettled(calls);
  }, []);
  const refreshTasks = useCallback((sid: string) => {
    const ep = getCacheEpoch();
    void api
      .spaceTasks(sid)
      .then((t) => {
        if (lastSpaceIdRef.current !== sid) return;
        setTasks(t);
        setFreshTasksOf(sid);
        setCachedSpace(sid, { tasks: t }, ep);
      })
      .catch(() => undefined);
  }, []);
  return { loadSecondaryData, refreshTasks };
}
