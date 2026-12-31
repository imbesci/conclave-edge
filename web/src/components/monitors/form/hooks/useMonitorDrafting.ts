import type { Space } from "@/lib/api";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/rooms/default-space";
import type { MonitorSummary, MonitorDraft } from "@/lib/monitors/monitor-types";
import { type Dispatch, type SetStateAction, type RefObject, useState, useEffect, useRef } from "react";
import { buildInitialForm } from "../logic/build-initial-form";
import type { FormState } from "../monitor-form-types";
import { useMonitorDraft } from "./useMonitorDraft";

type UseMonitorDraftingOptions = {
  open: boolean;
  mode: "create" | "edit";
  me: string;
  fixedSpaceId: string | undefined;
  initialSpaceId: string | undefined;
  initialRequest: string;
  sourceMessageId: string | null;
  autoDraft: boolean;
  existing: MonitorSummary | null;
  memberSpaces: Space[];
  setForm: Dispatch<SetStateAction<FormState>>;
  userTouchedRef: RefObject<boolean>;
  setError: Dispatch<SetStateAction<string>>;
  spaceId: string;
  setSpaceId: Dispatch<SetStateAction<string>>;
  setRequestText: Dispatch<SetStateAction<string>>;
};

export function useMonitorDrafting({
  open,
  mode,
  me,
  fixedSpaceId,
  initialSpaceId,
  initialRequest,
  sourceMessageId,
  autoDraft,
  existing,
  memberSpaces,
  setForm,
  userTouchedRef,
  setError,
  spaceId,
  setSpaceId,
  setRequestText,
}: UseMonitorDraftingOptions) {
  const [draft, setDraft] = useState<MonitorDraft | null>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState("");
  useEffect(() => {
    if (!open) return;
    userTouchedRef.current = false;
    setError("");
    setDraft(null);
    setDraftError("");
    setDraftBusy(false);
    setSpaceId(
      mode === "edit" && existing
        ? existing.space_id
        : fixedSpaceId || initialSpaceId || pickDefaultSpace(memberSpaces),
    );
    if (mode !== "edit") setRequestText(initialRequest);
    setForm(buildInitialForm(mode, existing, me));
  }, [open, mode, existing?.monitor_id, fixedSpaceId, initialRequest, sourceMessageId]);
  const { spacePeople, stopPolling, draftRunRef, applyProposal, runDraft } = useMonitorDraft({
    open,
    me,
    setForm,
    userTouchedRef,
    spaceId,
    setDraft,
    setDraftBusy,
    setDraftError,
  });
  useEffect(() => {
    if (!open || mode !== "create" || !autoDraft) return;
    const sid = fixedSpaceId || initialSpaceId || pickDefaultSpace(memberSpaces);
    if (sid && (sourceMessageId || initialRequest.trim()))
      void runDraft(sid, initialRequest, sourceMessageId);
  }, [open, mode, autoDraft, sourceMessageId, initialRequest, fixedSpaceId]);
  const changeSpace = (sid: string) => {
    draftRunRef.current += 1;
    stopPolling();
    setDraft(null);
    setDraftBusy(false);
    setDraftError("");
    setSpaceId(sid);
  };
  const renamingRef = useRef("");
  const followRename = (field: "subject" | "figure", typed: string, otherNames: string[]) => {
    const from = renamingRef.current;
    const to = typed.trim();
    if (!to) return;
    renamingRef.current = to;
    if (!from || from === to || otherNames.some((n) => n.trim() === from)) return;
    setForm((prev) => ({
      ...prev,
      conditions: prev.conditions.map((c) => (c[field] === from ? { ...c, [field]: to } : c)),
    }));
  };
  return {
    draft,
    draftBusy,
    draftError,
    spacePeople,
    applyProposal,
    runDraft,
    changeSpace,
    renamingRef,
    followRename,
  };
}
