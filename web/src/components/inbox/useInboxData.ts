import { type InboxData, getCachedInbox, api, setCachedInbox } from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import { getCacheEpoch } from "@/lib/http/cache-epoch";
import { notificationsApi } from "@/lib/notifications/notifications-api";
import type { AgentQuestion } from "@/lib/questions/question-types";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import { useState, useRef, useCallback, useEffect } from "react";

const SETTLE_MS = 1000;

export function keepOrder<T extends { approval_id: string }>(shown: T[], fresh: T[]): T[] {
  const byId = new Map(fresh.map((a) => [a.approval_id, a]));
  const kept = shown.flatMap((a) => byId.get(a.approval_id) ?? []);
  const known = new Set(shown.map((a) => a.approval_id));
  return [...kept, ...fresh.filter((a) => !known.has(a.approval_id))];
}

export function keepQuestions(shown: AgentQuestion[], fresh: AgentQuestion[]): AgentQuestion[] {
  const known = new Set(shown.map((q) => q.question_id));
  return [
    ...shown.map((q) => (q.status === "pending" && fresh.find((f) => f.question_id === q.question_id)) || q),
    ...fresh.filter((q) => !known.has(q.question_id)),
  ];
}
function useInboxLoading() {
  const [data, setData] = useState<InboxData | undefined>(() => getCachedInbox());
  const shownRef = useRef<InboxData | undefined>(data);
  const setQuestions = useCallback((change: (questions: AgentQuestion[]) => AgentQuestion[]) => {
    const now = shownRef.current;
    if (!now) return;
    shownRef.current = { ...now, questions: change(now.questions ?? []) };
    setData(shownRef.current);
  }, []);
  const followUp = useCallback(
    async (q: AgentQuestion) => {
      let ended: AgentQuestion | undefined;
      try {
        ended = (await api.taskDetails(q.task_id!)).questions?.find((x) => x.question_id === q.question_id);
      } catch (err) {
        if (!(err instanceof ApiError && [403, 404].includes(err.status))) return;
      }
      setQuestions((list) =>
        list.flatMap((x) => {
          if (x.question_id !== q.question_id || x.status !== "pending") return x;
          return ended && ended.status !== "pending" ? { ...x, ...ended } : [];
        }),
      );
    },
    [setQuestions],
  );
  const [loading, setLoading] = useState(!getCachedInbox());
  const [loadFailed, setLoadFailed] = useState(false);
  const [newCount, setNewCount] = useState(0);
  const [settling, setSettling] = useState(false);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);
  const settleTimerRef = useRef<number | undefined>(undefined);
  const load = useCallback(async () => {
    const ep = getCacheEpoch();
    const seq = ++loadSeqRef.current;
    busyRef.current = true;
    try {
      const d = await api.inbox();
      if (loadSeqRef.current !== seq) return;
      const before = shownRef.current;
      const waiting = d.questions ?? [];
      const next = before
        ? {
            ...d,
            approvals: keepOrder(before.approvals, d.approvals),
            questions: keepQuestions(before.questions ?? [], waiting),
          }
        : d;
      for (const q of next.questions ?? []) {
        if (q.status === "pending" && !waiting.some((w) => w.question_id === q.question_id)) void followUp(q);
      }
      const ids = (list: InboxData) => list.approvals.map((a) => a.approval_id).join();
      if (before && ids(before) !== ids(next)) {
        const known = new Set(before.approvals.map((a) => a.approval_id));
        const added = next.approvals.filter((a) => !known.has(a.approval_id)).length;
        if (added && known.size) setNewCount((n) => n + added);
        setSettling(true);
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = window.setTimeout(() => setSettling(false), SETTLE_MS);
      }
      shownRef.current = next;
      setData(next);
      setCachedInbox(d, ep);
      setLoadFailed(false);
    } catch {
      if (loadSeqRef.current === seq) setLoadFailed(true);
    } finally {
      if (loadSeqRef.current === seq) {
        busyRef.current = false;
        setLoading(false);
      }
    }
  }, [followUp]);
  useEffect(() => {
    void load();
    const stopPoll = startVisibleInterval(() => {
      if (!busyRef.current) void load();
    }, 4000);
    return () => {
      loadSeqRef.current += 1;
      stopPoll();
      window.clearTimeout(settleTimerRef.current);
    };
  }, [load]);
  return { data, setQuestions, loading, loadFailed, newCount, setNewCount, settling, load };
}

export function useInboxData(
  focusApprovalId: string | undefined,
  onNotificationsChanged: (() => void) | undefined,
) {
  const { data, setQuestions, loading, loadFailed, newCount, setNewCount, settling, load } =
    useInboxLoading();
  const onNotificationsChangedRef = useRef(onNotificationsChanged);
  onNotificationsChangedRef.current = onNotificationsChanged;
  const [settledNotice, setSettledNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!focusApprovalId) {
      setSettledNotice(null);
      return;
    }
    let alive = true;
    void notificationsApi
      .mark({ approval_id: focusApprovalId, action: "read" })
      .then(() => onNotificationsChangedRef.current?.())
      .catch(() => undefined);
    void notificationsApi
      .approvalDetail(focusApprovalId)
      .then((a) => {
        if (!alive) return;
        if (a.status !== "pending") {
          const doneStage = [...(a.stages ?? [])].reverse().find((s) => s.decided_by);
          const by = doneStage?.decided_by ? ` by ${doneStage.decided_by}` : "";
          const words: Record<string, string> = {
            approved: `Already approved${by}.`,
            declined: `Already declined${by}.`,
            expired: "This approval request expired before it was decided.",
            cancelled: "This approval request is no longer needed.",
          };
          setSettledNotice(words[a.status] ?? `This approval is already ${a.status}.`);
        } else {
          setSettledNotice(null);
        }
      })
      .catch(() => {
        if (alive) {
          setSettledNotice("This approval is no longer waiting or is not available to you.");
        }
      });
    return () => {
      alive = false;
    };
  }, [focusApprovalId]);
  return {
    data,
    setQuestions,
    loading,
    loadFailed,
    newCount,
    setNewCount,
    settling,
    load,
    settledNotice,
    setSettledNotice,
  };
}
