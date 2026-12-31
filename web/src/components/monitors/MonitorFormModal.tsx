import { Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { MatrixLoader, ThinkingState } from "@/components/affectui/thinking-state";
import { api, type Person, type Space } from "@/lib/api";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/defaultSpace";
import {
  CHECKS_PER_MONTH,
  formatChecksEstimate,
  invalidateSpaceMonitors,
  monitorsApi,
  type ChangeSource,
  type ConditionType,
  type MonitorConditionInput,
  type MonitorDraft,
  type MonitorDraftProposal,
  type MonitorSummary,
  type ScheduleEvery,
} from "@/lib/monitors";
import { Button, Input } from "../ui/primitives";
import { EvidenceLink } from "../viewers/EvidenceViewer";
import { CheckItem, FieldRow, MonitorDialog } from "./ui";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Zurich",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "UTC",
];
const CONDITION_LABELS: [ConditionType, string][] = [
  ["below", "Drops below"],
  ["above", "Rises above"],
  ["crosses", "Crosses"],
  ["change", "Changes by"],
  ["becomes", "Becomes"],
  ["any_change", "Any change"],
  ["new_document", "New document mentions it"],
];
const CHANGE_SOURCES: [ChangeSource, string, boolean][] = [
  ["files", "Uploaded files & room outputs", false],
  ["documents", "Research documents", false],
  ["data", "Warehouse & client records", true],
];

type ConditionDraftRow = {
  key: string;
  type: ConditionType;
  subject: string;
  figure: string;
  limit: string;
  margin: string;
  by: string;
  relative: boolean;
  since: "last" | "baseline";
  direction: "either" | "up" | "down";
  value: string;
};

type FigureDraftRow = { key: string; name: string; note: string };

type FormState = {
  name: string;
  subjects: string[];
  figures: FigureDraftRow[];
  conditions: ConditionDraftRow[];
  every: ScheduleEvery;
  time: string;
  day: number;
  timezone: string;
  onChanges: ChangeSource[];
  tell: "people" | "everyone";
  tellPeople: string[];
  postInRoom: boolean;
  dailyLimit: number;
  restartBaseline: boolean;
};

let rowSeq = 1;
const nextKey = () => `r_${rowSeq++}`;

const browserTimezone = () => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz.length <= 64) return tz;
  } catch {}
  return "America/New_York";
};

const makeCondition = (c?: Partial<Omit<ConditionDraftRow, "key">>): ConditionDraftRow => ({
  key: nextKey(),
  type: c?.type ?? "below",
  subject: c?.subject ?? "",
  figure: c?.figure ?? "",
  limit: c?.limit ?? "",
  margin: c?.margin ?? "",
  by: c?.by ?? "",
  relative: Boolean(c?.relative),
  since: c?.since === "baseline" ? "baseline" : "last",
  direction: c?.direction === "up" || c?.direction === "down" ? c.direction : "either",
  value: c?.value ?? "",
});

const buildInitialForm = (
  mode: "create" | "edit",
  existing: MonitorSummary | null,
  me: string,
): FormState => {
  if (mode === "edit" && existing) {
    return {
      name: existing.name,
      subjects: existing.subjects.map((s) => s.name),
      figures: existing.figures.map((f) => ({ key: nextKey(), name: f.name, note: f.note ?? "" })),
      conditions:
        existing.conditions.length > 0
          ? existing.conditions.map((c) =>
              makeCondition({
                ...c,
                subject: existing.subjects.find((s) => s.id === c.subject)?.name ?? "",
                figure: existing.figures.find((f) => f.id === c.figure)?.name ?? "",
                limit: c.limit ?? "",
                margin: c.margin ?? "",
                by: c.by ?? "",
                value: c.value ?? "",
                since: c.since === "baseline" ? "baseline" : "last",
                direction: c.direction === "up" || c.direction === "down" ? c.direction : "either",
              }),
            )
          : [makeCondition()],
      every: existing.schedule.every,
      time: existing.schedule.time ?? "08:00",
      day: existing.schedule.day ?? 1,
      timezone: existing.schedule.timezone || browserTimezone(),
      onChanges: existing.on_changes,
      tell: existing.tell,
      tellPeople: existing.tell_people.map((p) => p.id),
      postInRoom: existing.post_in_room,
      dailyLimit: existing.daily_limit,
      restartBaseline: false,
    };
  }
  return {
    name: "",
    subjects: [""],
    figures: [{ key: nextKey(), name: "", note: "" }],
    conditions: [makeCondition()],
    every: "weekday",
    time: "08:00",
    day: 1,
    timezone: browserTimezone(),
    onChanges: ["files", "documents", "data"],
    tell: "people",
    tellPeople: me ? [me] : [],
    postInRoom: false,
    dailyLimit: 12,
    restartBaseline: false,
  };
};

export type MonitorFormModalProps = {
  open: boolean;
  mode: "create" | "edit";
  me: string;
  spaces?: Space[];
  fixedSpaceId?: string;
  initialSpaceId?: string;
  initialRequest?: string;
  sourceMessageId?: string | null;
  autoDraft?: boolean;
  existing?: MonitorSummary | null;
  onClose: () => void;
  onSaved: (monitor: MonitorSummary) => void;
};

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

function useMonitorDraft({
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
      if (Date.now() - startedAt > 45_000) {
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
  return { spacePeople, stopPolling, draftRunRef, applyProposal, runDraft };
}

type UseMonitorSubmitOptions = {
  mode: "create" | "edit";
  me: string;
  sourceMessageId: string | null;
  existing: MonitorSummary | null;
  onSaved: (monitor: MonitorSummary) => void;
  form: FormState;
  spaceId: string;
  draft: MonitorDraft | null;
  setError: Dispatch<SetStateAction<string>>;
  setSaving: Dispatch<SetStateAction<boolean>>;
  cleanSubjects: string[];
  cleanFigures: { name: string; note: string }[];
  missingName: (c: ConditionDraftRow, field: "subject" | "figure") => string;
  docOnly: boolean;
};

function useMonitorSubmit({
  mode,
  me,
  sourceMessageId,
  existing,
  onSaved,
  form,
  spaceId,
  draft,
  setError,
  setSaving,
  cleanSubjects,
  cleanFigures,
  missingName,
  docOnly,
}: UseMonitorSubmitOptions) {
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!spaceId) return setError("Choose a space for this monitor.");
    if (cleanSubjects.length === 0)
      return setError("Add at least one subject to watch (such as a company or fund name).");
    if (form.conditions.length === 0) return setError("Add at least one condition.");
    for (const [i, c] of form.conditions.entries()) {
      const gone = missingName(c, "subject") || missingName(c, "figure");
      if (gone) {
        return setError(
          `Condition ${i + 1} is about “${gone}”, which you removed or renamed above. Choose another one for it, or remove the condition.`,
        );
      }
    }

    const payloadConditions: MonitorConditionInput[] = form.conditions.map((c) => {
      const isLimit = c.type === "below" || c.type === "above" || c.type === "crosses";
      return {
        type: c.type,
        subject: c.subject || null,
        figure: c.type === "new_document" ? null : c.figure || null,
        limit: isLimit ? c.limit.trim() || null : null,
        margin: isLimit ? c.margin.trim() || null : null,
        by: c.type === "change" ? c.by.trim() || null : null,
        relative: c.type === "change" ? c.relative : false,
        since: c.type === "change" ? c.since : "last",
        direction: c.type === "change" ? c.direction : "either",
        value: c.type === "becomes" ? c.value.trim() || null : null,
      };
    });

    const basePayload = {
      name: form.name.trim() || cleanSubjects[0]!,
      subjects: cleanSubjects,
      figures: cleanFigures,
      conditions: payloadConditions,
      schedule: {
        every: docOnly ? ("none" as ScheduleEvery) : form.every,
        time: form.time,
        day: form.every === "week" ? Math.min(6, Math.max(0, form.day)) : Math.min(28, Math.max(1, form.day)),
        timezone: form.timezone,
      },
      on_changes: form.onChanges,
      tell: form.tell,
      tell_people: form.tell === "people" ? (form.tellPeople.length > 0 ? form.tellPeople : [me]) : [],
      post_in_room: form.postInRoom,
      daily_limit: Math.min(48, Math.max(1, Number(form.dailyLimit) || 12)),
    };

    setSaving(true);
    try {
      const saved =
        mode === "edit" && existing
          ? await monitorsApi.edit(existing.monitor_id, { ...basePayload, restart: form.restartBaseline })
          : await monitorsApi.create(spaceId, {
              ...basePayload,
              draft_id: draft?.status === "ready" ? draft.draft_id : null,
              message_id: sourceMessageId || null,
            });
      invalidateSpaceMonitors(saved.space_id);
      onSaved(saved);
    } catch (err) {
      setError((err as Error).message || "Could not save monitor.");
    } finally {
      setSaving(false);
    }
  };
  return handleSubmit;
}

type MonitorSourceFieldProps = {
  userTouchedRef: RefObject<boolean>;
  spaceId: string;
  requestText: string;
  setRequestText: Dispatch<SetStateAction<string>>;
  draftBusy: boolean;
  runDraft: (sid: string, reqStr: string, msgId: string | null) => Promise<void>;
};

function MonitorSourceField({
  userTouchedRef,
  spaceId,
  requestText,
  setRequestText,
  draftBusy,
  runDraft,
}: MonitorSourceFieldProps) {
  return (
    <FieldRow
      label="Describe what to watch (optional)"
      htmlFor="mon-request-input"
      hint="Or skip straight to the form below. Suggestions never start watching until you save."
    >
      <div className="flex items-center gap-2 flex-wrap">
        <Input
          id="mon-request-input"
          value={requestText}
          onChange={(e) => setRequestText(e.target.value)}
          placeholder="Tell me if Northwind's headroom drops below 10%"
          className="flex-[1_1_240px]"
        />
        <Button
          variant="secondary"
          disabled={draftBusy || !requestText.trim() || !spaceId}
          onClick={() => {
            userTouchedRef.current = false;
            void runDraft(spaceId, requestText, null);
          }}
        >
          {draftBusy ? <MatrixLoader size={13} active /> : <Sparkles size={13} />}
          Suggest setup
        </Button>
      </div>
    </FieldRow>
  );
}

function DraftingNotice() {
  return (
    <ThinkingState
      status="thinking"
      title="Drafting monitor"
      showTimer={false}
      variant="panel"
      collapsible={false}
      steps={[
        {
          id: "suggest",
          kind: "search",
          label: "Looking up current figures and suggesting conditions — you can already edit the form below",
          status: "active",
        },
      ]}
    />
  );
}

type DraftResultNoticeProps = {
  userTouchedRef: RefObject<boolean>;
  spaceId: string;
  monitorDrafting: ReturnType<typeof useMonitorDrafting>;
};

function DraftResultNotice({ userTouchedRef, spaceId, monitorDrafting }: DraftResultNoticeProps) {
  const { draft, draftError, applyProposal } = monitorDrafting;

  return (
    <div
      className="rounded-[10px] border border-[var(--accent-line)] bg-[var(--accent-bg)] px-[13px] py-[11px] text-[12.5px] text-[var(--accent-ink)]"
      role="status"
    >
      {draftError ? (
        <div>{draftError}</div>
      ) : draft?.status === "ready" ? (
        <div>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span>
              <strong>Suggested setup ready.</strong> Review the figures and conditions below before saving.
            </span>
            {draft.proposal && userTouchedRef.current && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => draft.proposal && applyProposal(draft.proposal)}
              >
                Apply suggestion
              </Button>
            )}
          </div>
          {draft.problem && <div className="mt-1">{draft.problem}</div>}
          {draft.readings.some((r) => r.status === "value") && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {draft.readings
                .filter((r) => r.status === "value")
                .map((r, i) => (
                  <span
                    key={`${r.subject}-${r.figure}-${i}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent-line)] bg-[var(--card)] px-2 py-0.5 text-xs text-[var(--text)]"
                  >
                    <span className="text-[var(--muted-text)]">
                      {r.subject}: {r.figure}
                    </span>
                    <span className="font-semibold tabular-nums">{r.shown}</span>
                    {r.evidence && <EvidenceLink evidence={r.evidence} context={{ spaceId }} />}
                  </span>
                ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

type MonitorSpaceFieldProps = { memberSpaces: Space[]; spaceId: string; changeSpace: (sid: string) => void };

function MonitorSpaceField({ memberSpaces, spaceId, changeSpace }: MonitorSpaceFieldProps) {
  return (
    <FieldRow label="Space" htmlFor="mon-space" hint="Checks only read sources this space is allowed to see.">
      <select
        id="mon-space"
        className="mon-select"
        value={spaceId}
        onChange={(e) => changeSpace(e.target.value)}
      >
        {memberSpaces.map((s) => (
          <option key={s.space_id} value={s.space_id}>
            {s.name} ({s.kind})
          </option>
        ))}
      </select>
    </FieldRow>
  );
}

type MonitorSubjectsFieldProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  renamingRef: RefObject<string>;
  followRename: (field: "subject" | "figure", typed: string, otherNames: string[]) => void;
};

function MonitorSubjectsField({ form, touch, renamingRef, followRename }: MonitorSubjectsFieldProps) {
  return (
    <FieldRow
      label="Subjects"
      hint="Add several companies, funds, or issuers to turn this into a watchlist."
      action={
        form.subjects.length < 20 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => touch((p) => ({ ...p, subjects: [...p.subjects, ""] }))}
          >
            <Plus size={12} /> Add subject
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-2">
        {form.subjects.map((sub, idx) => (
          <div key={idx} className="flex items-center gap-2 flex-wrap">
            <Input
              aria-label={`Subject ${idx + 1}`}
              value={sub}
              maxLength={120}
              placeholder={idx === 0 ? "Northwind Logistics" : "Harbor Utilities"}
              className="flex-[1_1_200px]"
              onFocus={() => {
                renamingRef.current = sub.trim();
              }}
              onChange={(e) => {
                const val = e.target.value;
                followRename(
                  "subject",
                  val,
                  form.subjects.filter((_, i) => i !== idx),
                );
                touch((p) => ({ ...p, subjects: p.subjects.map((x, i) => (i === idx ? val : x)) }));
              }}
            />
            {form.subjects.length > 1 && (
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove subject ${idx + 1}`}
                onClick={() => touch((p) => ({ ...p, subjects: p.subjects.filter((_, i) => i !== idx) }))}
              >
                <Trash2 size={13} />
              </Button>
            )}
          </div>
        ))}
      </div>
    </FieldRow>
  );
}

type MonitorFiguresFieldProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  renamingRef: RefObject<string>;
  followRename: (field: "subject" | "figure", typed: string, otherNames: string[]) => void;
};

function MonitorFiguresField({ form, touch, renamingRef, followRename }: MonitorFiguresFieldProps) {
  return (
    <FieldRow
      label="Figures or facts to track"
      action={
        form.figures.length < 8 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              touch((p) => ({ ...p, figures: [...p.figures, { key: nextKey(), name: "", note: "" }] }))
            }
          >
            <Plus size={12} /> Add figure
          </Button>
        )
      }
    >
      {form.figures.length === 0 ? (
        <div className="text-xs text-[var(--muted-text)]">
          No figures — this monitor will only watch for new documents mentioning your subjects.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {form.figures.map((fig, idx) => (
            <div key={fig.key} className="flex items-center gap-2 flex-wrap">
              <Input
                aria-label={`Figure ${idx + 1} name`}
                value={fig.name}
                maxLength={120}
                placeholder="Covenant headroom"
                className="flex-[1_1_170px]"
                onFocus={() => {
                  renamingRef.current = fig.name.trim();
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  followRename(
                    "figure",
                    val,
                    form.figures.filter((x) => x.key !== fig.key).map((x) => x.name),
                  );
                  touch((p) => ({
                    ...p,
                    figures: p.figures.map((x) => (x.key === fig.key ? { ...x, name: val } : x)),
                  }));
                }}
              />
              <Input
                aria-label={`Figure ${idx + 1} note`}
                value={fig.note}
                maxLength={300}
                placeholder="Optional note (facility, test, period)"
                className="flex-[1_1_190px]"
                onChange={(e) => {
                  const val = e.target.value;
                  touch((p) => ({
                    ...p,
                    figures: p.figures.map((x) => (x.key === fig.key ? { ...x, note: val } : x)),
                  }));
                }}
              />
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove figure ${idx + 1}`}
                onClick={() => touch((p) => ({ ...p, figures: p.figures.filter((x) => x.key !== fig.key) }))}
              >
                <Trash2 size={13} />
              </Button>
            </div>
          ))}
        </div>
      )}
    </FieldRow>
  );
}

type MonitorConditionsFieldProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  cleanSubjects: string[];
  cleanFigures: { name: string; note: string }[];
  missingName: (c: ConditionDraftRow, field: "subject" | "figure") => string;
};

type MonitorConditionRowProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  cleanSubjects: string[];
  cleanFigures: { name: string; note: string }[];
  c: ConditionDraftRow;
  idx: number;
  updateCond: (patch: Partial<ConditionDraftRow>) => void;
  missSub: string;
  missFig: string;
};

function MonitorConditionRow({
  form,
  touch,
  cleanSubjects,
  cleanFigures,
  c,
  idx,
  updateCond,
  missSub,
  missFig,
}: MonitorConditionRowProps) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <select
        aria-label={`Condition ${idx + 1} rule`}
        className="mon-select"
        value={c.type}
        onChange={(e) => updateCond({ type: e.target.value as ConditionType })}
      >
        {CONDITION_LABELS.map(([v, lbl]) => (
          <option key={v} value={v}>
            {lbl}
          </option>
        ))}
      </select>

      {(cleanSubjects.length > 1 || missSub) && (
        <select
          aria-label={`Condition ${idx + 1} subject`}
          className="mon-select"
          value={c.subject}
          onChange={(e) => updateCond({ subject: e.target.value })}
        >
          <option value="">All subjects</option>
          {missSub && <option value={c.subject}>{c.subject} (no longer listed)</option>}
          {cleanSubjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      )}

      {c.type !== "new_document" && (cleanFigures.length > 1 || missFig) && (
        <select
          aria-label={`Condition ${idx + 1} figure`}
          className="mon-select"
          value={c.figure}
          onChange={(e) => updateCond({ figure: e.target.value })}
        >
          <option value="">All figures</option>
          {missFig && <option value={c.figure}>{c.figure} (no longer listed)</option>}
          {cleanFigures.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
      )}

      {form.conditions.length > 1 && (
        <Button
          size="icon"
          variant="ghost"
          aria-label={`Remove condition ${idx + 1}`}
          className="ml-auto"
          onClick={() => touch((p) => ({ ...p, conditions: p.conditions.filter((x) => x.key !== c.key) }))}
        >
          <Trash2 size={13} />
        </Button>
      )}
    </div>
  );
}

function MonitorConditionsField({
  form,
  touch,
  cleanSubjects,
  cleanFigures,
  missingName,
}: MonitorConditionsFieldProps) {
  return (
    <FieldRow
      label="Alert when"
      action={
        form.conditions.length < 20 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => touch((p) => ({ ...p, conditions: [...p.conditions, makeCondition()] }))}
          >
            <Plus size={12} /> Add condition
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-2">
        {form.conditions.map((c, idx) => {
          const updateCond = (patch: Partial<ConditionDraftRow>) =>
            touch((p) => ({
              ...p,
              conditions: p.conditions.map((x) => (x.key === c.key ? { ...x, ...patch } : x)),
            }));
          const missSub = missingName(c, "subject");
          const missFig = missingName(c, "figure");
          return (
            <div
              key={c.key}
              className="flex flex-col gap-2 rounded-[9px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2.5"
            >
              <MonitorConditionRow
                form={form}
                touch={touch}
                cleanSubjects={cleanSubjects}
                cleanFigures={cleanFigures}
                c={c}
                idx={idx}
                updateCond={updateCond}
                missSub={missSub}
                missFig={missFig}
              />

              {(c.type === "below" || c.type === "above" || c.type === "crosses") && (
                <div className="flex items-center gap-2 flex-wrap">
                  <Input
                    aria-label={`Condition ${idx + 1} limit`}
                    value={c.limit}
                    maxLength={40}
                    placeholder="Limit (e.g. 10%, 4.5x, $250m, BB-)"
                    className="flex-[1_1_180px]"
                    onChange={(e) => updateCond({ limit: e.target.value })}
                  />
                  <Input
                    aria-label={`Condition ${idx + 1} margin`}
                    value={c.margin}
                    maxLength={40}
                    placeholder="Margin (optional)"
                    className="flex-[0_1_165px]"
                    onChange={(e) => updateCond({ margin: e.target.value })}
                  />
                </div>
              )}

              {c.type === "change" && (
                <div className="flex items-center gap-2 flex-wrap">
                  <Input
                    aria-label={`Condition ${idx + 1} change amount`}
                    value={c.by}
                    maxLength={40}
                    placeholder="Amount (e.g. 5%, 0.25x, $10m)"
                    className="flex-[1_1_160px]"
                    onChange={(e) => updateCond({ by: e.target.value })}
                  />
                  <select
                    aria-label={`Condition ${idx + 1} direction`}
                    className="mon-select"
                    value={c.direction}
                    onChange={(e) => updateCond({ direction: e.target.value as "either" | "up" | "down" })}
                  >
                    <option value="either">Either direction</option>
                    <option value="up">Rises only</option>
                    <option value="down">Falls only</option>
                  </select>
                  <select
                    aria-label={`Condition ${idx + 1} comparison base`}
                    className="mon-select"
                    value={c.since}
                    onChange={(e) => updateCond({ since: e.target.value as "last" | "baseline" })}
                  >
                    <option value="last">Since last check</option>
                    <option value="baseline">Since start</option>
                  </select>
                  <CheckItem
                    checked={c.relative}
                    onChange={(v) => updateCond({ relative: v })}
                    label="% of value"
                  />
                </div>
              )}

              {c.type === "becomes" && (
                <Input
                  aria-label={`Condition ${idx + 1} target value`}
                  value={c.value}
                  maxLength={120}
                  placeholder="Value (e.g. BB-, Negative, Default)"
                  onChange={(e) => updateCond({ value: e.target.value })}
                />
              )}
            </div>
          );
        })}
      </div>
    </FieldRow>
  );
}

type MonitorScheduleFieldProps = {
  form: FormState;
  tzChoices: string[];
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  docOnly: boolean;
  estimatedMonthly: number;
  toggleList: <T>(key: "onChanges" | "tellPeople", item: T) => void;
};

function MonitorScheduleField({
  form,
  tzChoices,
  touch,
  docOnly,
  estimatedMonthly,
  toggleList,
}: MonitorScheduleFieldProps) {
  return (
    <FieldRow label="When to check">
      {!docOnly && (
        <div className="flex items-center gap-2 flex-wrap">
          <select
            aria-label="Schedule frequency"
            className="mon-select"
            value={form.every}
            onChange={(e) => {
              const next = e.target.value as ScheduleEvery;
              const day =
                (next === "week" && form.day > 6) || (next === "month" && form.day < 1) ? 1 : form.day;
              touch({ every: next, day });
            }}
          >
            <option value="none">No timer</option>
            <option value="hour">Every hour (weekdays 8:00–18:00)</option>
            <option value="day">Every day</option>
            <option value="weekday">Every weekday</option>
            <option value="week">Every week</option>
            <option value="month">Every month</option>
          </select>

          {form.every === "week" && (
            <select
              aria-label="Day of week"
              className="mon-select"
              value={Math.min(6, Math.max(0, form.day))}
              onChange={(e) => touch({ day: Number(e.target.value) })}
            >
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          )}

          {form.every === "month" && (
            <select
              aria-label="Day of month"
              className="mon-select"
              value={Math.max(1, Math.min(28, form.day))}
              onChange={(e) => touch({ day: Number(e.target.value) })}
            >
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  Day {d}
                </option>
              ))}
            </select>
          )}

          {form.every !== "none" && form.every !== "hour" && (
            <Input
              aria-label="Check time"
              type="time"
              value={form.time}
              className="w-[132px]"
              onChange={(e) => touch({ time: e.target.value || "08:00" })}
            />
          )}

          {form.every !== "none" && (
            <select
              aria-label="Timezone"
              className="mon-select"
              value={form.timezone}
              onChange={(e) => touch({ timezone: e.target.value })}
            >
              {tzChoices.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      <div className="mt-1.5 flex gap-3 flex-wrap">
        {CHANGE_SOURCES.filter(([, , hideOnDocOnly]) => !docOnly || !hideOnDocOnly).map(([src, label]) => (
          <CheckItem
            key={src}
            checked={form.onChanges.includes(src)}
            onChange={() => toggleList("onChanges", src)}
            label={label}
          />
        ))}
      </div>

      <div className="mt-1 flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs text-[var(--muted-text)]">
          {formatChecksEstimate(estimatedMonthly, form.onChanges)}
        </span>
        <label className="flex items-center gap-2 text-xs text-[var(--muted-text)]">
          <span>Max checks/day</span>
          <Input
            type="number"
            min={1}
            max={48}
            value={form.dailyLimit}
            onChange={(e) => touch({ dailyLimit: Number(e.target.value) })}
            className="w-[70px] h-[30px]"
          />
        </label>
      </div>
    </FieldRow>
  );
}

type MonitorRecipientsFieldProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  spacePeople: Person[];
  toggleList: <T>(key: "onChanges" | "tellPeople", item: T) => void;
};

function MonitorRecipientsField({ form, touch, spacePeople, toggleList }: MonitorRecipientsFieldProps) {
  return (
    <FieldRow label="Who to tell">
      <div className="flex gap-3 flex-wrap">
        <CheckItem
          type="radio"
          name="mon-tell"
          checked={form.tell === "people"}
          onChange={() => touch({ tell: "people" })}
          label="Selected people"
        />
        <CheckItem
          type="radio"
          name="mon-tell"
          checked={form.tell === "everyone"}
          onChange={() => touch({ tell: "everyone" })}
          label="Everyone in this space"
        />
      </div>

      {form.tell === "people" && spacePeople.length > 0 && (
        <div className="mt-1 flex gap-3 flex-wrap">
          {spacePeople.map((p) => (
            <CheckItem
              key={p.principal_id}
              checked={form.tellPeople.includes(p.principal_id)}
              onChange={() => toggleList("tellPeople", p.principal_id)}
              label={p.display_name}
            />
          ))}
        </div>
      )}

      <CheckItem
        className="mt-1.5"
        checked={form.postInRoom}
        onChange={(v) => touch({ postInRoom: v })}
        label="Also post alerts in the conversation"
      />
    </FieldRow>
  );
}

type MonitorFormActionsProps = {
  mode: "create" | "edit";
  onClose: () => void;
  form: FormState;
  saving: boolean;
  estimatedMonthly: number;
};

function MonitorFormActions({ mode, onClose, form, saving, estimatedMonthly }: MonitorFormActionsProps) {
  return (
    <div className="flex items-center justify-between gap-2.5 flex-wrap px-[18px] py-3 border-t border-[var(--line)] bg-[var(--panel)] shrink-0">
      <span className="text-xs text-[var(--muted-text)]">
        {mode === "edit"
          ? "Existing history stays for unchanged names."
          : formatChecksEstimate(estimatedMonthly, form.onChanges)}
      </span>
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="ghost" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="accent" disabled={saving}>
          {saving && <Loader2 size={13} className="animate-spin" />}
          {mode === "edit" ? "Save changes" : "Start watching"}
        </Button>
      </div>
    </div>
  );
}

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

function useMonitorDrafting({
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

type MonitorFormFieldsProps = {
  mode: "create" | "edit";
  fixedSpaceId: string | undefined;
  sourceMessageId: string | null;
  memberSpaces: Space[];
  form: FormState;
  setForm: Dispatch<SetStateAction<FormState>>;
  tzChoices: string[];
  userTouchedRef: RefObject<boolean>;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  error: string;
  spaceId: string;
  requestText: string;
  setRequestText: Dispatch<SetStateAction<string>>;
  monitorDrafting: ReturnType<typeof useMonitorDrafting>;
  cleanSubjects: string[];
  cleanFigures: { name: string; note: string }[];
  missingName: (c: ConditionDraftRow, field: "subject" | "figure") => string;
  docOnly: boolean;
  estimatedMonthly: number;
  toggleList: <T>(key: "onChanges" | "tellPeople", item: T) => void;
};

function MonitorFormFields({
  mode,
  fixedSpaceId,
  sourceMessageId,
  memberSpaces,
  form,
  setForm,
  tzChoices,
  userTouchedRef,
  touch,
  error,
  spaceId,
  requestText,
  setRequestText,
  monitorDrafting,
  cleanSubjects,
  cleanFigures,
  missingName,
  docOnly,
  estimatedMonthly,
  toggleList,
}: MonitorFormFieldsProps) {
  const { draft, draftBusy, draftError, spacePeople, runDraft, changeSpace, renamingRef, followRename } =
    monitorDrafting;

  return (
    <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto px-[18px] py-4">
      {mode === "create" && !sourceMessageId && (
        <MonitorSourceField
          userTouchedRef={userTouchedRef}
          spaceId={spaceId}
          requestText={requestText}
          setRequestText={setRequestText}
          draftBusy={draftBusy}
          runDraft={runDraft}
        />
      )}

      {draftBusy ? (
        <DraftingNotice />
      ) : (
        (draft || draftError) && (
          <DraftResultNotice
            userTouchedRef={userTouchedRef}
            spaceId={spaceId}
            monitorDrafting={monitorDrafting}
          />
        )
      )}

      {mode === "create" && !fixedSpaceId && (
        <MonitorSpaceField memberSpaces={memberSpaces} spaceId={spaceId} changeSpace={changeSpace} />
      )}

      <FieldRow label="Monitor name" htmlFor="mon-name">
        <Input
          id="mon-name"
          value={form.name}
          maxLength={120}
          onChange={(e) => touch({ name: e.target.value })}
          placeholder="Northwind covenant headroom"
        />
      </FieldRow>

      <MonitorSubjectsField form={form} touch={touch} renamingRef={renamingRef} followRename={followRename} />

      <MonitorFiguresField form={form} touch={touch} renamingRef={renamingRef} followRename={followRename} />

      <MonitorConditionsField
        form={form}
        touch={touch}
        cleanSubjects={cleanSubjects}
        cleanFigures={cleanFigures}
        missingName={missingName}
      />

      <MonitorScheduleField
        form={form}
        tzChoices={tzChoices}
        touch={touch}
        docOnly={docOnly}
        estimatedMonthly={estimatedMonthly}
        toggleList={toggleList}
      />

      <MonitorRecipientsField form={form} touch={touch} spacePeople={spacePeople} toggleList={toggleList} />

      {mode === "edit" && (
        <CheckItem
          checked={form.restartBaseline}
          onChange={(v) => setForm((p) => ({ ...p, restartBaseline: v }))}
          label='Reset starting baseline (compare "since start" rules from now on)'
        />
      )}

      {error && (
        <div className="alert-box" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function MonitorFormModal({
  open,
  mode,
  me,
  spaces = [],
  fixedSpaceId,
  initialSpaceId,
  initialRequest = "",
  sourceMessageId = null,
  autoDraft = false,
  existing = null,
  onClose,
  onSaved,
}: MonitorFormModalProps) {
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const resolveSpaceId = () =>
    fixedSpaceId || existing?.space_id || initialSpaceId || pickDefaultSpace(memberSpaces);
  const [form, setForm] = useState<FormState>(() => buildInitialForm(mode, existing, me));
  const tzChoices = useMemo(
    () => (TIMEZONES.includes(form.timezone) ? TIMEZONES : [form.timezone, ...TIMEZONES]),
    [form.timezone],
  );
  const userTouchedRef = useRef(false);
  const touch = (updater: Partial<FormState> | ((prev: FormState) => FormState)) => {
    userTouchedRef.current = true;
    setForm((prev) => (typeof updater === "function" ? updater(prev) : { ...prev, ...updater }));
  };
  const [error, setError] = useState("");
  const [spaceId, setSpaceId] = useState(resolveSpaceId);
  const [requestText, setRequestText] = useState(initialRequest);
  const monitorDrafting = useMonitorDrafting({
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
  });
  const { draft } = monitorDrafting;
  const [saving, setSaving] = useState(false);
  if (!open) return null;
  const cleanSubjects = form.subjects.map((s) => s.trim()).filter(Boolean);
  const cleanFigures = form.figures
    .map((f) => ({ name: f.name.trim(), note: f.note.trim() }))
    .filter((f) => f.name);
  const missingName = (c: ConditionDraftRow, field: "subject" | "figure") => {
    if (field === "figure" && c.type === "new_document") return "";
    const names = field === "subject" ? cleanSubjects : cleanFigures.map((f) => f.name);
    return c[field] && !names.some((n) => n.toLowerCase() === c[field].toLowerCase()) ? c[field] : "";
  };
  const docOnly = cleanFigures.length === 0 && form.conditions.every((c) => c.type === "new_document");
  const estimatedMonthly = docOnly ? 0 : CHECKS_PER_MONTH[form.every];
  const toggleList = <T,>(key: "onChanges" | "tellPeople", item: T) =>
    touch((prev) => {
      const list = prev[key] as unknown as T[];
      return { ...prev, [key]: list.includes(item) ? list.filter((x) => x !== item) : [...list, item] };
    });
  const handleSubmit = useMonitorSubmit({
    mode,
    me,
    sourceMessageId,
    existing,
    onSaved,
    form,
    spaceId,
    draft,
    setError,
    setSaving,
    cleanSubjects,
    cleanFigures,
    missingName,
    docOnly,
  });
  return (
    <MonitorDialog
      open={open}
      onClose={onClose}
      title={mode === "edit" ? "Edit monitor" : "Set up a monitor"}
    >
      <form className="flex min-h-0 flex-1 flex-col overflow-hidden" onSubmit={(e) => void handleSubmit(e)}>
        <MonitorFormFields
          mode={mode}
          fixedSpaceId={fixedSpaceId}
          sourceMessageId={sourceMessageId}
          memberSpaces={memberSpaces}
          form={form}
          setForm={setForm}
          tzChoices={tzChoices}
          userTouchedRef={userTouchedRef}
          touch={touch}
          error={error}
          spaceId={spaceId}
          requestText={requestText}
          setRequestText={setRequestText}
          monitorDrafting={monitorDrafting}
          cleanSubjects={cleanSubjects}
          cleanFigures={cleanFigures}
          missingName={missingName}
          docOnly={docOnly}
          estimatedMonthly={estimatedMonthly}
          toggleList={toggleList}
        />

        <MonitorFormActions
          mode={mode}
          onClose={onClose}
          form={form}
          saving={saving}
          estimatedMonthly={estimatedMonthly}
        />
      </form>
    </MonitorDialog>
  );
}
