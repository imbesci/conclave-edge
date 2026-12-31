import { type Person, api } from "@/lib/api";
import { monitorsApi } from "@/lib/monitors/monitors-api";
import { type MonitorDraft, type MonitorDraftProposal } from "@/lib/monitors/monitor-types";
import { type Dispatch, type SetStateAction, type RefObject, useState, useEffect, useRef } from "react";
import { nextKey, makeCondition } from "../monitor-form-helpers";
import type { FormState } from "../monitor-form-types";

type UseMonitorDraftOptions = {
  open: boolean;
  me: string;
  setForm: Dispatch<SetStateAction<FormState>>;
  userTouchedRef: RefObject<boolean>;
  spaceId: string;
  setDraft: Dispatch<SetStateAction<MonitorDraft | null>>;
  setDraftBusy: Dispatch<SetStateAction<boolean>>;
  setDraftError: Dispatch<SetStateAction<string>>;
};
type UseDraftRequestsOptions = {
  setForm: Dispatch<SetStateAction<FormState>>;
  userTouchedRef: RefObject<boolean>;
  setDraft: Dispatch<SetStateAction<MonitorDraft | null>>;
  setDraftBusy: Dispatch<SetStateAction<boolean>>;
  setDraftError: Dispatch<SetStateAction<string>>;
  pollTimerRef: RefObject<number | undefined>;
  stopPolling: () => void;
  draftRunRef: RefObject<number>;
};

function useDraftRequests({
  setForm,
  userTouchedRef,
  setDraft,
  setDraftBusy,
  setDraftError,
  pollTimerRef,
  stopPolling,
  draftRunRef,
}: UseDraftRequestsOptions) {
  const applyProposal = (p: MonitorDraftProposal) => {
    setForm((prev) => ({
      ...prev,
      ...(p.name ? { name: p.name } : {}),
      ...(p.subjects?.length ? { subjects: p.subjects } : {}),
      ...(p.figures
        ? { figures: p.figures.map((f) => ({ key: nextKey(), name: f.name, note: f.note ?? "" })) }
        : {}),
      ...(p.conditions?.length
        ? {
            conditions: p.conditions.map((c) =>
              makeCondition({
                ...c,
                subject: c.subject ?? "",
                figure: c.figure ?? "",
                limit: c.limit ?? "",
                margin: c.margin ?? "",
                by: c.by ?? "",
                value: c.value ?? "",
                since: c.since === "baseline" ? "baseline" : "last",
                direction: c.direction === "up" || c.direction === "down" ? c.direction : "either",
              }),
            ),
          }
        : {}),
      ...(p.schedule?.every ? { every: p.schedule.every } : {}),
      ...(p.schedule?.time ? { time: p.schedule.time } : {}),
      ...(typeof p.schedule?.day === "number" ? { day: p.schedule.day } : {}),
      ...(p.on_changes ? { onChanges: p.on_changes } : {}),
    }));
  };
  const runDraft = async (sid: string, reqStr: string, msgId: string | null) => {
    if (!sid || (!reqStr.trim() && !msgId)) return;
    stopPolling();
    const run = ++draftRunRef.current;
    const stale = () => draftRunRef.current !== run;
    setDraft(null);
    setDraftBusy(true);
    setDraftError("");
    const handleDraft = (d: MonitorDraft, startedAt: number) => {
      setDraft(d);
      if (d.status === "ready") {
        setDraftBusy(false);
        if (d.proposal && !userTouchedRef.current) applyProposal(d.proposal);
        return true;
      }
      if (d.status === "failed") {
        setDraftBusy(false);
        setDraftError(d.problem || "Suggestions aren't available right now. Fill in the form below.");
        return true;
      }
      if (Date.now() - startedAt > 45000) {
        setDraftBusy(false);
        setDraftError("Suggestions are taking a while. You can fill in the form directly below.");
        return true;
      }
      return false;
    };
    try {
      const started = await monitorsApi.createDraft(sid, {
        request: reqStr.trim(),
        message_id: msgId || undefined,
      });
      if (stale() || handleDraft(started, Date.now())) return;
      const startedAt = Date.now();
      const poll = async () => {
        try {
          const cur = await monitorsApi.getDraft(sid, started.draft_id);
          if (stale() || handleDraft(cur, startedAt)) return;
          pollTimerRef.current = window.setTimeout(() => void poll(), 1200);
        } catch (err) {
          if (stale()) return;
          setDraftBusy(false);
          setDraftError(
            (err as Error).message || "Could not load suggestions. You can still fill in the form below.",
          );
        }
      };
      pollTimerRef.current = window.setTimeout(() => void poll(), 900);
    } catch (err) {
      if (stale()) return;
      setDraftBusy(false);
      setDraftError(
        (err as Error).message || "Suggestions aren't available right now. Fill in the form below.",
      );
    }
  };
  return { applyProposal, runDraft };
}

export function useMonitorDraft({
  open,
  me,
  setForm,
  userTouchedRef,
  spaceId,
  setDraft,
  setDraftBusy,
  setDraftError,
}: UseMonitorDraftOptions) {
  const [spacePeople, setSpacePeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!open || !spaceId) return;
    let alive = true;
    void api
      .space(spaceId)
      .then((detail) => {
        if (!alive) return;
        const people = detail.people ?? [];
        setSpacePeople(people);
        const validIds = new Set(people.map((p) => p.principal_id));
        setForm((prev) => {
          const kept = prev.tellPeople.filter((id) => validIds.has(id));
          const tellPeople =
            kept.length > 0 ? kept : validIds.has(me) ? [me] : people[0] ? [people[0].principal_id] : [];
          return { ...prev, tellPeople };
        });
      })
      .catch(() => {
        if (alive) setSpacePeople([]);
      });
    return () => {
      alive = false;
    };
  }, [open, spaceId, me]);
  const pollTimerRef = useRef<number | undefined>(undefined);
  const stopPolling = () => {
    if (pollTimerRef.current !== undefined) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = undefined;
    }
  };
  const draftRunRef = useRef(0);
  useEffect(
    () => () => {
      draftRunRef.current += 1;
      stopPolling();
    },
    [open],
  );
  const { applyProposal, runDraft } = useDraftRequests({
    setForm,
    userTouchedRef,
    setDraft,
    setDraftBusy,
    setDraftError,
    pollTimerRef,
    stopPolling,
    draftRunRef,
  });
  return { spacePeople, stopPolling, draftRunRef, applyProposal, runDraft };
}
