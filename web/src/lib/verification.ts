/** Verified answers, room/firm settings, send-gate checks, Excel formula checks, desk approvals, bad citations, and model quality. */

import { useCallback, useEffect, useState } from "react";
import { getCacheEpoch, req, type EvidenceRef } from "./api";

export type VerificationMode = "off" | "on" | "required";

export type ClaimVerdict =
  | "supported"
  | "calculated"
  | "partial"
  | "unsupported"
  | "unchecked";

export type FlaggedClaim = {
  n: number;
  start: number;
  end: number;
  verdict: ClaimVerdict;
  text: string;
};

export type ClaimSpan = {
  n: number;
  start: number;
  end: number;
  verdict: ClaimVerdict;
  method: "rule" | "agent" | null;
  passes: boolean;
  waiting: boolean;
  has_calc?: boolean;
  source_count?: number;
  text: string;
};

export type ClaimCalcInput = {
  name: string;
  value: string;
  evidence?: EvidenceRef;
};

export type ClaimCalculation = {
  expression: string;
  result?: string;
  inputs: ClaimCalcInput[];
};

export type VerifiedClaim = {
  n: number;
  start: number;
  end: number;
  kind: string;
  text: string;
  context: string;
  verdict: ClaimVerdict;
  method: "rule" | "agent" | null;
  evidence: EvidenceRef[];
  calculations: ClaimCalculation[];
  note: string;
  passes: boolean;
  waiting: boolean;
  accepted_reason?: string | null;
  accepted_by?: string | null;
  accepted_by_name?: string | null;
  accepted_at?: string | null;
};

export type DeskApproval = {
  desk_approval_id: string;
  approved_by: string;
  approved_by_name: string;
  note: string;
  created_at: string;
  mine: boolean;
};

export type CitationReport = {
  report_id: string;
  claim_n?: number | null;
  server: string;
  object_ref: string;
  quote: string;
  reason: string;
  reported_by: string;
  reported_by_name: string;
  created_at: string;
};

export type AnswerVerification = {
  status: "none" | "queued" | "checking" | "done" | "failed" | "stale";
  total: number;
  passed: number;
  pending?: number;
  error: string | null;
  finished_at: string | null;
  can_check: boolean;
  flagged: FlaggedClaim[];
  spans?: ClaimSpan[];
  claims?: VerifiedClaim[];
  approvals: DeskApproval[];
  can_approve: boolean;
  reports: CitationReport[];
};

export type RoomVerificationSetting = {
  mode: VerificationMode;
  floor: VerificationMode;
  effective: VerificationMode;
  can_change: boolean;
};

export type SendCheckView = {
  required: boolean;
  state: "not_required" | "waiting" | "passed" | "needs_look" | "failed";
  message?: string;
  can_decide: boolean;
  check?: {
    status: string;
    total: number;
    passed: number;
    error: string | null;
    finished_at: string | null;
  };
  claims: VerifiedClaim[];
};

export type WorkbookFinding = {
  kind: string;
  severity: "high" | "medium" | "low";
  sheet: string;
  cell: string;
  message: string;
};

export type WorkbookCheck = {
  status: "none" | "done";
  finished_at?: string | null;
  findings: WorkbookFinding[];
  formulas?: number;
  sheets?: number;
  truncated?: boolean;
};

export type DeskApprovalList = {
  approvals: DeskApproval[];
  can_approve: boolean;
  why_not: string | null;
};

export type ModelQualityRow = {
  model: string;
  role: string;
  answers: number;
  checked: number;
  claims: number;
  claims_supported: number;
  claims_by_agent: number;
  bad_citations: number;
  desk_approved: number;
  avg_tokens: number | null;
  avg_ms: number | null;
  small_sample: boolean;
};

export type ModelQualityReport = {
  days: number;
  min_people: number;
  min_answers: number;
  rows: ModelQualityRow[];
};

export const MODE_LABELS: Record<VerificationMode, string> = {
  off: "Off",
  on: "Check every answer",
  required: "Required before sending",
};

export const VERDICT_LABELS: Record<ClaimVerdict, string> = {
  supported: "Supported",
  calculated: "Calculated",
  partial: "Partly supported",
  unsupported: "Not supported",
  unchecked: "Couldn't check",
};

export const verificationApi = {
  spaceStates: (spaceId: string, messageIds: string[]) =>
    req<{ messages: Record<string, AnswerVerification> }>(
      "GET",
      `/api/spaces/${encodeURIComponent(spaceId)}/verification?message_ids=${encodeURIComponent(messageIds.join(","))}`,
    ),
  messageState: (messageId: string) =>
    req<AnswerVerification>(
      "GET",
      `/api/messages/${encodeURIComponent(messageId)}/verification`,
    ),
  checkMessage: (messageId: string) =>
    req<AnswerVerification>(
      "POST",
      `/api/messages/${encodeURIComponent(messageId)}/verification`,
    ),
  getRoomSetting: (spaceId: string) =>
    req<RoomVerificationSetting>(
      "GET",
      `/api/spaces/${encodeURIComponent(spaceId)}/verification-setting`,
    ),
  setRoomSetting: (spaceId: string, mode: VerificationMode) =>
    req<RoomVerificationSetting>(
      "PUT",
      `/api/spaces/${encodeURIComponent(spaceId)}/verification-setting`,
      { mode },
    ),
  getSendCheck: (kind: "approval" | "release", subjectId: string) =>
    req<SendCheckView>(
      "GET",
      `/api/send-checks/${kind}/${encodeURIComponent(subjectId)}`,
    ),
  acceptSendClaim: (
    kind: "approval" | "release",
    subjectId: string,
    n: number,
    reason: string,
  ) =>
    req<SendCheckView>(
      "POST",
      `/api/send-checks/${kind}/${encodeURIComponent(subjectId)}/accept`,
      { n, reason },
    ),
  retrySendCheck: (kind: "approval" | "release", subjectId: string) =>
    req<SendCheckView>(
      "POST",
      `/api/send-checks/${kind}/${encodeURIComponent(subjectId)}/retry`,
    ),
  getWorkbookCheck: (artifactId: string) =>
    req<WorkbookCheck>(
      "GET",
      `/api/artifacts/${encodeURIComponent(artifactId)}/workbook-check`,
    ),
  runWorkbookCheck: (artifactId: string) =>
    req<WorkbookCheck>(
      "POST",
      `/api/artifacts/${encodeURIComponent(artifactId)}/workbook-check`,
    ),
  getDeskApprovals: (subjectKind: "message" | "artifact", subjectId: string) =>
    req<DeskApprovalList>(
      "GET",
      `/api/desk-approvals?subject_kind=${encodeURIComponent(subjectKind)}&subject_id=${encodeURIComponent(subjectId)}`,
    ),
  deskApprove: (
    subjectKind: "message" | "artifact",
    subjectId: string,
    note = "",
  ) =>
    req<{ approvals: DeskApproval[] }>("POST", "/api/desk-approvals", {
      subject_kind: subjectKind,
      subject_id: subjectId,
      note,
    }),
  withdrawDeskApproval: (deskApprovalId: string) =>
    req<{ ok: boolean }>(
      "POST",
      `/api/desk-approvals/${encodeURIComponent(deskApprovalId)}/withdraw`,
    ),
  reportCitation: (body: {
    message_id: string;
    reason: string;
    claim_n?: number;
    evidence?: EvidenceRef;
  }) => req<{ reports: CitationReport[] }>("POST", "/api/citation-reports", body),
  modelQuality: (days: number) =>
    req<ModelQualityReport>(
      "GET",
      `/api/model-quality?days=${encodeURIComponent(String(days))}`,
    ),
};

// ---------------------------------------------------------------- batched per-space state & room setting caches

let storeEpoch = -1;
const answerStore = new Map<string, AnswerVerification>();
const answerListeners = new Map<string, Set<() => void>>();
const pendingBatches = new Map<string, { ids: Set<string>; timer?: number }>();
const activePollers = new Map<string, { refs: number; timer: number }>();

const settingStore = new Map<string, RoomVerificationSetting>();
const settingListeners = new Map<string, Set<() => void>>();
const inflightSettings = new Map<string, Promise<RoomVerificationSetting | undefined>>();

function ensureEpoch(): void {
  const cur = getCacheEpoch();
  if (storeEpoch !== cur) {
    storeEpoch = cur;
    answerStore.clear();
    settingStore.clear();
    inflightSettings.clear();
    for (const b of pendingBatches.values()) {
      if (b.timer) window.clearTimeout(b.timer);
    }
    pendingBatches.clear();
    for (const p of activePollers.values()) {
      window.clearInterval(p.timer);
    }
    activePollers.clear();
  }
}

function notifyAnswer(messageId: string): void {
  const set = answerListeners.get(messageId);
  if (!set) return;
  for (const fn of set) fn();
}

export function publishAnswerVerification(
  messageId: string,
  state: AnswerVerification,
): void {
  ensureEpoch();
  const prev = answerStore.get(messageId);
  // Preserve already-fetched full claims when a summary batch refresh arrives with the same status/counts.
  const merged: AnswerVerification =
    state.claims === undefined &&
    prev?.claims !== undefined &&
    prev.status === state.status &&
    prev.total === state.total &&
    prev.passed === state.passed &&
    (prev.pending ?? 0) === (state.pending ?? 0)
      ? { ...state, claims: prev.claims }
      : state;
  answerStore.set(messageId, merged);
  notifyAnswer(messageId);
}

export function refreshAnswerVerification(messageId: string): void {
  ensureEpoch();
  const ep = storeEpoch;
  void verificationApi
    .messageState(messageId)
    .then((res) => {
      if (ep !== getCacheEpoch()) return;
      publishAnswerVerification(messageId, res);
    })
    .catch(() => undefined);
}

function enqueueBatchFetch(spaceId: string, messageId: string): void {
  ensureEpoch();
  const ep = storeEpoch;
  let batch = pendingBatches.get(spaceId);
  if (!batch) {
    batch = { ids: new Set() };
    pendingBatches.set(spaceId, batch);
  }
  batch.ids.add(messageId);
  if (batch.timer !== undefined) return;
  batch.timer = window.setTimeout(() => {
    const taken = pendingBatches.get(spaceId);
    pendingBatches.delete(spaceId);
    if (!taken || taken.ids.size === 0 || ep !== getCacheEpoch()) return;
    const allIds = [...taken.ids];
    for (let i = 0; i < allIds.length; i += 80) {
      const slice = allIds.slice(i, i + 80);
      void verificationApi
        .spaceStates(spaceId, slice)
        .then((res) => {
          if (ep !== getCacheEpoch()) return;
          for (const [mid, st] of Object.entries(res.messages ?? {})) {
            publishAnswerVerification(mid, st);
          }
        })
        .catch(() => undefined);
    }
  }, 40);
}

export function useAnswerVerification(
  spaceId: string,
  messageId: string,
  contentKey: string,
): {
  state: AnswerVerification | undefined;
  refreshFull: () => Promise<AnswerVerification | undefined>;
  startCheck: () => Promise<AnswerVerification | undefined>;
  updateLocal: (next: AnswerVerification) => void;
} {
  ensureEpoch();
  const [state, setState] = useState<AnswerVerification | undefined>(() =>
    answerStore.get(messageId),
  );

  useEffect(() => {
    ensureEpoch();
    setState(answerStore.get(messageId));
    let set = answerListeners.get(messageId);
    if (!set) {
      set = new Set();
      answerListeners.set(messageId, set);
    }
    const onUpdate = () => setState(answerStore.get(messageId));
    set.add(onUpdate);
    if (spaceId && messageId) {
      enqueueBatchFetch(spaceId, messageId);
    }
    return () => {
      set?.delete(onUpdate);
      if (set && set.size === 0) answerListeners.delete(messageId);
    };
  }, [spaceId, messageId, contentKey]);

  // Deduplicated poll per messageId while checking or queued; stops immediately once settled.
  useEffect(() => {
    if (!messageId) return;
    if (state?.status !== "queued" && state?.status !== "checking") return;
    ensureEpoch();
    const ep = getCacheEpoch();
    let entry = activePollers.get(messageId);
    if (!entry) {
      const timer = window.setInterval(() => {
        void verificationApi
          .messageState(messageId)
          .then((res) => {
            if (ep !== getCacheEpoch()) return;
            publishAnswerVerification(messageId, res);
          })
          .catch(() => undefined);
      }, 2500);
      entry = { refs: 0, timer };
      activePollers.set(messageId, entry);
    }
    entry.refs += 1;
    return () => {
      const cur = activePollers.get(messageId);
      if (!cur) return;
      cur.refs -= 1;
      if (cur.refs <= 0) {
        window.clearInterval(cur.timer);
        activePollers.delete(messageId);
      }
    };
  }, [messageId, state?.status]);

  const refreshFull = useCallback(async () => {
    const ep = getCacheEpoch();
    const res = await verificationApi.messageState(messageId);
    if (ep === getCacheEpoch()) publishAnswerVerification(messageId, res);
    return res;
  }, [messageId]);

  const startCheck = useCallback(async () => {
    const ep = getCacheEpoch();
    const res = await verificationApi.checkMessage(messageId);
    if (ep === getCacheEpoch()) publishAnswerVerification(messageId, res);
    return res;
  }, [messageId]);

  const updateLocal = useCallback(
    (next: AnswerVerification) => publishAnswerVerification(messageId, next),
    [messageId],
  );

  return { state, refreshFull, startCheck, updateLocal };
}

function notifySetting(spaceId: string): void {
  const set = settingListeners.get(spaceId);
  if (!set) return;
  for (const fn of set) fn();
}

export function publishRoomVerificationSetting(
  spaceId: string,
  setting: RoomVerificationSetting,
): void {
  ensureEpoch();
  settingStore.set(spaceId, setting);
  notifySetting(spaceId);
}

export function useRoomVerificationSetting(spaceId?: string): {
  setting: RoomVerificationSetting | undefined;
  loading: boolean;
  error: string | undefined;
  reload: () => Promise<void>;
  saveMode: (mode: VerificationMode) => Promise<RoomVerificationSetting>;
} {
  ensureEpoch();
  const [setting, setSetting] = useState<RoomVerificationSetting | undefined>(() =>
    spaceId ? settingStore.get(spaceId) : undefined,
  );
  const [loading, setLoading] = useState(Boolean(spaceId && !settingStore.get(spaceId)));
  const [error, setError] = useState<string | undefined>(undefined);

  const load = useCallback(
    async (force = false) => {
      if (!spaceId) return;
      ensureEpoch();
      const ep = storeEpoch;
      if (!force && settingStore.has(spaceId)) {
        setSetting(settingStore.get(spaceId));
        setLoading(false);
        return;
      }
      setLoading(!settingStore.has(spaceId));
      let job = !force ? inflightSettings.get(spaceId) : undefined;
      if (!job) {
        job = verificationApi
          .getRoomSetting(spaceId)
          .then((res) => {
            if (ep === getCacheEpoch()) {
              publishRoomVerificationSetting(spaceId, res);
            }
            return res;
          })
          .finally(() => {
            if (inflightSettings.get(spaceId) === job) {
              inflightSettings.delete(spaceId);
            }
          });
        inflightSettings.set(spaceId, job);
      }
      try {
        await job;
        if (ep === getCacheEpoch()) setError(undefined);
      } catch (err) {
        if (ep === getCacheEpoch()) {
          setError((err as Error).message || "Could not load answer checking setting");
        }
      } finally {
        if (ep === getCacheEpoch()) setLoading(false);
      }
    },
    [spaceId],
  );

  useEffect(() => {
    if (!spaceId) {
      setSetting(undefined);
      setLoading(false);
      setError(undefined);
      return;
    }
    ensureEpoch();
    setSetting(settingStore.get(spaceId));
    let set = settingListeners.get(spaceId);
    if (!set) {
      set = new Set();
      settingListeners.set(spaceId, set);
    }
    const onUpdate = () => setSetting(settingStore.get(spaceId));
    set.add(onUpdate);
    void load(false);
    return () => {
      set?.delete(onUpdate);
      if (set && set.size === 0) settingListeners.delete(spaceId);
    };
  }, [spaceId, load]);

  const saveMode = useCallback(
    async (mode: VerificationMode) => {
      if (!spaceId) throw new Error("No room selected");
      const updated = await verificationApi.setRoomSetting(spaceId, mode);
      publishRoomVerificationSetting(spaceId, updated);
      return updated;
    },
    [spaceId],
  );

  return {
    setting,
    loading,
    error,
    reload: () => load(true),
    saveMode,
  };
}
