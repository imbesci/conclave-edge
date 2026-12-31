import { type TaskDetails, api } from "@/lib/api";
import { memoriesApi } from "@/lib/memories/memories-api";
import { type TaskSourcedMemory } from "@/lib/memories/memory-types";
import { nestSteps } from "@/lib/runs/steps/nested-steps";
import { fromTaskStep, type RunStep } from "@/lib/runs/steps/run-step";
import { groupCitations } from "@/lib/format/grouped-citations";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import { useRef, useState, useCallback, useEffect, useMemo } from "react";

export const FINISHED = ["done", "completed", "failed", "cancelled", "canceled"];
export function useTaskDetails(taskId: string) {
  const busyRef = useRef(false);
  const [details, setDetails] = useState<TaskDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [sourcedMemories, setSourcedMemories] = useState<TaskSourcedMemory[]>([]);
  const [decidable, setDecidable] = useState<Set<string>>(new Set());
  const seqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    busyRef.current = true;
    try {
      const d = await api.taskDetails(taskId);
      if (seqRef.current !== seq) return;
      setDetails(d);
      setError(undefined);
      setLoading(false);
      void memoriesApi
        .taskSourced(taskId)
        .then((res) => {
          if (seqRef.current === seq) setSourcedMemories(res.sourced ?? []);
        })
        .catch(() => undefined);
      if (d.approvals.some((a) => a.status === "pending")) {
        const mine = await api.approvals().catch(() => []);
        if (seqRef.current === seq) setDecidable(new Set(mine.map((a) => a.approval_id)));
      }
    } catch (err) {
      if (seqRef.current !== seq) return;
      setError((err as Error).message || "Could not load task details.");
      setLoading(false);
    } finally {
      if (seqRef.current === seq) busyRef.current = false;
    }
  }, [taskId]);
  useEffect(() => {
    setDetails(null);
    setDecidable(new Set());
    setError(undefined);
    setLoading(true);
    void load();
    return () => {
      seqRef.current += 1;
    };
  }, [load]);
  const finished = details !== null && FINISHED.includes(details.task.status);
  useEffect(() => {
    if (finished) return;
    return startVisibleInterval(() => {
      if (!busyRef.current) void load();
    }, 3000);
  }, [load, finished]);
  const groupedSources = useMemo(
    () => groupCitations(details?.sources ?? [], details?.artifacts ?? []),
    [details?.sources, details?.artifacts],
  );
  const steps = useMemo(() => {
    const saved = details?.workflow?.steps ?? [];
    const rootTaskId = saved[0]?.rootTaskId ?? taskId;
    const subagents = (details?.children ?? []).map((c) => ({
      task_id: c.task_id,
      parent_task_id: c.parent_task_id,
      role: c.agent_role,
      status: c.status,
      title: c.title ?? undefined,
      started_at: c.created_at,
      ended_at: c.ended_at ?? undefined,
    }));
    return nestSteps(saved.map(fromTaskStep), rootTaskId, subagents).flatMap(
      (item): { step: RunStep; subagent?: { title?: string } }[] =>
        item.kind === "group"
          ? item.group.steps.map((step) => ({ step }))
          : [
              ...(item.run.delegate ? [{ step: item.run.delegate }] : []),
              ...item.run.steps.map((step, i) => ({
                step,
                subagent: {
                  title: i === 0 && item.run.delegate?.label !== item.run.title ? item.run.title : undefined,
                },
              })),
            ],
    );
  }, [details, taskId]);
  return { details, loading, error, sourcedMemories, decidable, load, finished, groupedSources, steps };
}
