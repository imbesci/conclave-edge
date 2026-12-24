import { Loader2, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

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

type FigureDraftRow = {
  key: string;
  name: string;
  note: string;
};

let rowSeq = 1;
const nextKey = () => `r_${rowSeq++}`;

function emptyCondition(): ConditionDraftRow {
  return {
    key: nextKey(),
    type: "below",
    subject: "",
    figure: "",
    limit: "",
    margin: "",
    by: "",
    relative: false,
    since: "last",
    direction: "either",
    value: "",
  };
}

function browserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz.length <= 64) return tz;
  } catch {
    /* ignore */
  }
  return "America/New_York";
}

function conditionFromSummary(
  c: MonitorSummary["conditions"][number],
  subjects: MonitorSummary["subjects"],
  figures: MonitorSummary["figures"],
): ConditionDraftRow {
  const subName = subjects.find((s) => s.id === c.subject)?.name ?? "";
  const figName = figures.find((f) => f.id === c.figure)?.name ?? "";
  return {
    key: nextKey(),
    type: c.type,
    subject: subName,
    figure: figName,
    limit: c.limit ?? "",
    margin: c.margin ?? "",
    by: c.by ?? "",
    relative: Boolean(c.relative),
    since: c.since === "baseline" ? "baseline" : "last",
    direction: c.direction === "up" || c.direction === "down" ? c.direction : "either",
    value: c.value ?? "",
  };
}

function conditionFromProposal(c: MonitorConditionInput): ConditionDraftRow {
  return {
    key: nextKey(),
    type: c.type,
    subject: c.subject ?? "",
    figure: c.figure ?? "",
    limit: c.limit ?? "",
    margin: c.margin ?? "",
    by: c.by ?? "",
    relative: Boolean(c.relative),
    since: c.since === "baseline" ? "baseline" : "last",
    direction: c.direction === "up" || c.direction === "down" ? c.direction : "either",
    value: c.value ?? "",
  };
}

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
  const titleId = useId();
  const memberSpaces = useMemo(
    () => spaces.filter((s) => s.member && !s.archived_at),
    [spaces],
  );
  const defaultSpaceId = fixedSpaceId || existing?.space_id || initialSpaceId || pickDefaultSpace(memberSpaces);

  const [spaceId, setSpaceId] = useState(defaultSpaceId);
  const [spacePeople, setSpacePeople] = useState<Person[]>([]);
  const [requestText, setRequestText] = useState(initialRequest);

  // Draft state
  const [draft, setDraft] = useState<MonitorDraft | null>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState("");
  const userTouchedRef = useRef(false);

  // Form fields
  const [name, setName] = useState("");
  const [subjects, setSubjects] = useState<string[]>([""]);
  const [figures, setFigures] = useState<FigureDraftRow[]>([{ key: nextKey(), name: "", note: "" }]);
  const [conditions, setConditions] = useState<ConditionDraftRow[]>([emptyCondition()]);
  const [every, setEvery] = useState<ScheduleEvery>("weekday");
  const [time, setTime] = useState("08:00");
  const [day, setDay] = useState(1);
  const [timezone, setTimezone] = useState<string>(() => browserTimezone());
  const [onChanges, setOnChanges] = useState<ChangeSource[]>(["files", "documents", "data"]);
  const [tell, setTell] = useState<"people" | "everyone">("people");
  const [tellPeople, setTellPeople] = useState<string[]>([me]);
  const [postInRoom, setPostInRoom] = useState(false);
  const [dailyLimit, setDailyLimit] = useState(12);
  const [restartBaseline, setRestartBaseline] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const tzChoices = useMemo(
    () => (TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES]),
    [timezone],
  );

  // Initialize form state whenever modal opens
  useEffect(() => {
    if (!open) return;
    userTouchedRef.current = false;
    setError("");
    setDraft(null);
    setDraftError("");
    setDraftBusy(false);

    if (mode === "edit" && existing) {
      setSpaceId(existing.space_id);
      setName(existing.name);
      setSubjects(existing.subjects.map((s) => s.name));
      setFigures(
        existing.figures.map((f) => ({ key: nextKey(), name: f.name, note: f.note ?? "" })),
      );
      setConditions(
        existing.conditions.length > 0
          ? existing.conditions.map((c) => conditionFromSummary(c, existing.subjects, existing.figures))
          : [emptyCondition()],
      );
      setEvery(existing.schedule.every);
      setTime(existing.schedule.time ?? "08:00");
      setDay(existing.schedule.day ?? 1);
      setTimezone(existing.schedule.timezone || browserTimezone());
      setOnChanges(existing.on_changes);
      setTell(existing.tell);
      setTellPeople(existing.tell_people.map((p) => p.id));
      setPostInRoom(existing.post_in_room);
      setDailyLimit(existing.daily_limit);
      setRestartBaseline(false);
    } else {
      setSpaceId(fixedSpaceId || initialSpaceId || pickDefaultSpace(memberSpaces));
      setRequestText(initialRequest);
      setName("");
      setSubjects([""]);
      setFigures([{ key: nextKey(), name: "", note: "" }]);
      setConditions([emptyCondition()]);
      setEvery("weekday");
      setTime("08:00");
      setDay(1);
      setTimezone(browserTimezone());
      setOnChanges(["files", "documents", "data"]);
      setTell("people");
      setTellPeople(me ? [me] : []);
      setPostInRoom(false);
      setDailyLimit(12);
      setRestartBaseline(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, existing?.monitor_id, fixedSpaceId, initialRequest, sourceMessageId]);

  // Load members of the selected space for recipient selection
  useEffect(() => {
    if (!open || !spaceId) return;
    let alive = true;
    void api
      .space(spaceId)
      .then((detail) => {
        if (!alive) return;
        setSpacePeople(detail.people ?? []);
        const validIds = new Set((detail.people ?? []).map((p) => p.principal_id));
        setTellPeople((prev) => {
          const kept = prev.filter((id) => validIds.has(id));
          if (kept.length > 0) return kept;
          return validIds.has(me) ? [me] : detail.people?.[0] ? [detail.people[0].principal_id] : [];
        });
      })
      .catch(() => {
        if (alive) setSpacePeople([]);
      });
    return () => {
      alive = false;
    };
  }, [open, spaceId, me]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const applyProposal = (p: MonitorDraftProposal) => {
    if (p.name) setName(p.name);
    if (p.subjects && p.subjects.length > 0) setSubjects(p.subjects);
    if (p.figures) {
      setFigures(p.figures.map((f) => ({ key: nextKey(), name: f.name, note: f.note ?? "" })));
    }
    if (p.conditions && p.conditions.length > 0) {
      setConditions(p.conditions.map(conditionFromProposal));
    }
    if (p.schedule?.every) setEvery(p.schedule.every);
    if (p.schedule?.time) setTime(p.schedule.time);
    if (typeof p.schedule?.day === "number") setDay(p.schedule.day);
    if (p.on_changes) setOnChanges(p.on_changes);
  };

  const pollTimerRef = useRef<number | undefined>(undefined);
  const draftRunRef = useRef(0);
  const stopPolling = () => {
    if (pollTimerRef.current !== undefined) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = undefined;
    }
  };
  useEffect(
    () => () => {
      draftRunRef.current += 1;
      stopPolling();
    },
    [open],
  );

  const runDraft = async (sid: string, reqStr: string, msgId: string | null) => {
    if (!sid || (!reqStr.trim() && !msgId)) return;
    stopPolling();
    const run = ++draftRunRef.current;
    const stale = () => draftRunRef.current !== run;
    setDraft(null);
    setDraftBusy(true);
    setDraftError("");
    try {
      const started = await monitorsApi.createDraft(sid, {
        request: reqStr.trim(),
        message_id: msgId || undefined,
      });
      if (stale()) return;
      setDraft(started);
      if (started.status === "ready" && started.proposal) {
        setDraftBusy(false);
        if (!userTouchedRef.current) applyProposal(started.proposal);
        return;
      }
      if (started.status === "failed") {
        setDraftBusy(false);
        setDraftError(started.problem || "Suggestions aren't available right now. Fill in the form below.");
        return;
      }
      const startedAt = Date.now();
      const poll = async () => {
        try {
          const cur = await monitorsApi.getDraft(sid, started.draft_id);
          if (stale()) return;
          setDraft(cur);
          if (cur.status === "ready") {
            setDraftBusy(false);
            if (cur.proposal && !userTouchedRef.current) applyProposal(cur.proposal);
            return;
          }
          if (cur.status === "failed") {
            setDraftBusy(false);
            setDraftError(cur.problem || "Suggestions aren't available right now. Fill in the form below.");
            return;
          }
          if (Date.now() - startedAt > 45_000) {
            setDraftBusy(false);
            setDraftError("Suggestions are taking a while. You can fill in the form directly below.");
            return;
          }
          pollTimerRef.current = window.setTimeout(() => void poll(), 1200);
        } catch (err) {
          if (stale()) return;
          setDraftBusy(false);
          setDraftError((err as Error).message || "Could not load suggestions. You can still fill in the form below.");
        }
      };
      pollTimerRef.current = window.setTimeout(() => void poll(), 900);
    } catch (err) {
      if (stale()) return;
      setDraftBusy(false);
      setDraftError((err as Error).message || "Suggestions aren't available right now. Fill in the form below.");
    }
  };

  /** A suggestion was made from what its room may read, so it can't be used in another one. */
  const changeSpace = (sid: string) => {
    draftRunRef.current += 1;
    stopPolling();
    setDraft(null);
    setDraftBusy(false);
    setDraftError("");
    setSpaceId(sid);
  };

  /** Conditions name their subject and figure, so they follow while one is being renamed. */
  const renamingRef = useRef("");
  const followRename = (field: "subject" | "figure", typed: string, otherNames: string[]) => {
    const from = renamingRef.current;
    const to = typed.trim();
    if (!to) return; // cleared to type a new name: keep pointing at the old one until there is one
    renamingRef.current = to;
    if (!from || from === to || otherNames.some((n) => n.trim() === from)) return;
    setConditions((prev) => prev.map((c) => (c[field] === from ? { ...c, [field]: to } : c)));
  };

  // Trigger draft automatically when opened via "Monitor this" or quick-start bar
  useEffect(() => {
    if (!open || mode !== "create" || !autoDraft) return;
    const sid = fixedSpaceId || initialSpaceId || pickDefaultSpace(memberSpaces);
    if (!sid) return;
    if (sourceMessageId || initialRequest.trim()) {
      void runDraft(sid, initialRequest, sourceMessageId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, autoDraft, sourceMessageId, initialRequest, fixedSpaceId]);

  if (!open) return null;

  const cleanSubjects = subjects.map((s) => s.trim()).filter(Boolean);
  const cleanFigures = figures.map((f) => ({ name: f.name.trim(), note: f.note.trim() })).filter((f) => f.name);
  /** The name a condition still uses though its subject or figure was removed from the form. */
  const missingName = (c: ConditionDraftRow, field: "subject" | "figure"): string => {
    if (field === "figure" && c.type === "new_document") return "";
    const names = field === "subject" ? cleanSubjects : cleanFigures.map((f) => f.name);
    return c[field] && !names.some((n) => n.toLowerCase() === c[field].toLowerCase()) ? c[field] : "";
  };
  const docOnly = cleanFigures.length === 0 && conditions.every((c) => c.type === "new_document");
  const estimatedMonthly = docOnly ? 0 : CHECKS_PER_MONTH[every];

  const toggleChange = (src: ChangeSource) => {
    userTouchedRef.current = true;
    setOnChanges((prev) => (prev.includes(src) ? prev.filter((x) => x !== src) : [...prev, src]));
  };

  const togglePerson = (pid: string) => {
    userTouchedRef.current = true;
    setTellPeople((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!spaceId) {
      setError("Choose a space for this monitor.");
      return;
    }
    if (cleanSubjects.length === 0) {
      setError("Add at least one subject to watch (such as a company or fund name).");
      return;
    }
    if (conditions.length === 0) {
      setError("Add at least one condition.");
      return;
    }
    for (const [i, c] of conditions.entries()) {
      const gone = missingName(c, "subject") || missingName(c, "figure");
      if (gone) {
        setError(`Condition ${i + 1} is about “${gone}”, which you removed or renamed above. Choose another one for it, or remove the condition.`);
        return;
      }
    }
    const payloadConditions: MonitorConditionInput[] = conditions.map((c) => ({
      type: c.type,
      subject: c.subject || null,
      figure: c.type === "new_document" ? null : c.figure || null,
      limit: ["below", "above", "crosses"].includes(c.type) ? c.limit.trim() || null : null,
      margin: ["below", "above", "crosses"].includes(c.type) ? c.margin.trim() || null : null,
      by: c.type === "change" ? c.by.trim() || null : null,
      relative: c.type === "change" ? c.relative : false,
      since: c.type === "change" ? c.since : "last",
      direction: c.type === "change" ? c.direction : "either",
      value: c.type === "becomes" ? c.value.trim() || null : null,
    }));

    const finalName = name.trim() || cleanSubjects[0]!;
    const basePayload = {
      name: finalName,
      subjects: cleanSubjects,
      figures: cleanFigures,
      conditions: payloadConditions,
      schedule: {
        every: docOnly ? ("none" as ScheduleEvery) : every,
        time,
        day: every === "week" ? Math.min(6, Math.max(0, day)) : Math.min(28, Math.max(1, day)),
        timezone,
      },
      on_changes: onChanges,
      tell,
      tell_people: tell === "people" ? (tellPeople.length > 0 ? tellPeople : [me]) : [],
      post_in_room: postInRoom,
      daily_limit: Math.min(48, Math.max(1, Number(dailyLimit) || 12)),
    };

    setSaving(true);
    try {
      const saved =
        mode === "edit" && existing
          ? await monitorsApi.edit(existing.monitor_id, { ...basePayload, restart: restartBaseline })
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

  return (
    <div
      className="overlay"
      style={{ zIndex: 90 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="mon-modal" onSubmit={(e) => void handleSubmit(e)}>
        <div className="mon-modal-head">
          <h2 id={titleId}>{mode === "edit" ? "Edit monitor" : "Set up a monitor"}</h2>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </Button>
        </div>

        <div className="mon-modal-body">
          {/* Plain-language suggestion box (create mode) */}
          {mode === "create" && !sourceMessageId && (
            <div className="mon-field">
              <label className="mon-field-label" htmlFor="mon-request-input">
                Describe what to watch (optional)
              </label>
              <div className="mon-inline-row">
                <Input
                  id="mon-request-input"
                  value={requestText}
                  onChange={(e) => setRequestText(e.target.value)}
                  placeholder="Tell me if Northwind's headroom drops below 10%"
                  style={{ flex: "1 1 240px" }}
                />
                <Button
                  variant="secondary"
                  disabled={draftBusy || !requestText.trim() || !spaceId}
                  onClick={() => {
                    userTouchedRef.current = false;
                    void runDraft(spaceId, requestText, null);
                  }}
                >
                  {draftBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                  Suggest setup
                </Button>
              </div>
              <div className="mon-field-hint">
                Or skip straight to the form below. Suggestions never start watching until you save.
              </div>
            </div>
          )}

          {/* Draft live status / findings */}
          {(draftBusy || draft || draftError) && (
            <div className="mon-draft-box" role="status">
              {draftBusy ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Loader2 size={14} className="animate-spin shrink-0" />
                  <span>Looking up current figures and suggesting conditions… You can already edit the form below.</span>
                </div>
              ) : draftError ? (
                <div>{draftError}</div>
              ) : draft?.status === "ready" ? (
                <div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span>
                      <strong>Suggested setup ready.</strong> Review the figures and conditions below before saving.
                    </span>
                    {draft.proposal && userTouchedRef.current && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (draft.proposal) applyProposal(draft.proposal);
                        }}
                      >
                        Apply suggestion
                      </Button>
                    )}
                  </div>
                  {draft.problem && <div style={{ marginTop: 4 }}>{draft.problem}</div>}
                  {draft.readings.filter((r) => r.status === "value").length > 0 && (
                    <div className="mon-draft-readings">
                      {draft.readings
                        .filter((r) => r.status === "value")
                        .map((r, i) => (
                          <span key={`${r.subject}-${r.figure}-${i}`} className="mon-value-pill">
                            <span className="mon-value-pill-name">
                              {r.subject}: {r.figure}
                            </span>
                            <span className="mon-value-num">{r.shown}</span>
                            {r.evidence && <EvidenceLink evidence={r.evidence} context={{ spaceId }} />}
                          </span>
                        ))}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {/* Space picker (only when creating from top-level Monitors page) */}
          {mode === "create" && !fixedSpaceId && (
            <div className="mon-field">
              <label className="mon-field-label" htmlFor="mon-space">
                Space
              </label>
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
              <div className="mon-field-hint">
                Checks only read sources this space is allowed to see.
              </div>
            </div>
          )}

          {/* Monitor name */}
          <div className="mon-field">
            <label className="mon-field-label" htmlFor="mon-name">
              Monitor name
            </label>
            <Input
              id="mon-name"
              value={name}
              maxLength={120}
              onChange={(e) => {
                userTouchedRef.current = true;
                setName(e.target.value);
              }}
              placeholder="Northwind covenant headroom"
            />
          </div>

          {/* Subjects */}
          <div className="mon-field">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span className="mon-field-label">Subjects</span>
              {subjects.length < 20 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    userTouchedRef.current = true;
                    setSubjects((prev) => [...prev, ""]);
                  }}
                >
                  <Plus size={12} /> Add subject
                </Button>
              )}
            </div>
            <div className="mon-row-stack">
              {subjects.map((sub, idx) => (
                <div key={idx} className="mon-inline-row">
                  <Input
                    aria-label={`Subject ${idx + 1}`}
                    value={sub}
                    maxLength={120}
                    placeholder={idx === 0 ? "Northwind Logistics" : "Harbor Utilities"}
                    style={{ flex: "1 1 200px" }}
                    onFocus={() => {
                      renamingRef.current = sub.trim();
                    }}
                    onChange={(e) => {
                      userTouchedRef.current = true;
                      const val = e.target.value;
                      followRename("subject", val, subjects.filter((_, i) => i !== idx));
                      setSubjects((prev) => prev.map((x, i) => (i === idx ? val : x)));
                    }}
                  />
                  {subjects.length > 1 && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove subject ${idx + 1}`}
                      onClick={() => {
                        userTouchedRef.current = true;
                        setSubjects((prev) => prev.filter((_, i) => i !== idx));
                      }}
                    >
                      <Trash2 size={13} />
                    </Button>
                  )}
                </div>
              ))}
            </div>
            <div className="mon-field-hint">
              Add several companies, funds, or issuers to turn this into a watchlist.
            </div>
          </div>

          {/* Figures */}
          <div className="mon-field">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span className="mon-field-label">Figures or facts to track</span>
              {figures.length < 8 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    userTouchedRef.current = true;
                    setFigures((prev) => [...prev, { key: nextKey(), name: "", note: "" }]);
                  }}
                >
                  <Plus size={12} /> Add figure
                </Button>
              )}
            </div>
            {figures.length === 0 ? (
              <div className="mon-field-hint">
                No figures — this monitor will only watch for new documents mentioning your subjects.
              </div>
            ) : (
              <div className="mon-row-stack">
                {figures.map((fig, idx) => (
                  <div key={fig.key} className="mon-inline-row">
                    <Input
                      aria-label={`Figure ${idx + 1} name`}
                      value={fig.name}
                      maxLength={120}
                      placeholder="Covenant headroom"
                      style={{ flex: "1 1 170px" }}
                      onFocus={() => {
                        renamingRef.current = fig.name.trim();
                      }}
                      onChange={(e) => {
                        userTouchedRef.current = true;
                        const val = e.target.value;
                        followRename("figure", val, figures.filter((x) => x.key !== fig.key).map((x) => x.name));
                        setFigures((prev) => prev.map((x) => (x.key === fig.key ? { ...x, name: val } : x)));
                      }}
                    />
                    <Input
                      aria-label={`Figure ${idx + 1} note`}
                      value={fig.note}
                      maxLength={300}
                      placeholder="Optional note (facility, test, period)"
                      style={{ flex: "1 1 190px" }}
                      onChange={(e) => {
                        userTouchedRef.current = true;
                        const val = e.target.value;
                        setFigures((prev) => prev.map((x) => (x.key === fig.key ? { ...x, note: val } : x)));
                      }}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove figure ${idx + 1}`}
                      onClick={() => {
                        userTouchedRef.current = true;
                        setFigures((prev) => prev.filter((x) => x.key !== fig.key));
                      }}
                    >
                      <Trash2 size={13} />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Conditions */}
          <div className="mon-field">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span className="mon-field-label">Alert when</span>
              {conditions.length < 20 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    userTouchedRef.current = true;
                    setConditions((prev) => [...prev, emptyCondition()]);
                  }}
                >
                  <Plus size={12} /> Add condition
                </Button>
              )}
            </div>
            <div className="mon-row-stack">
              {conditions.map((c, idx) => {
                const updateCond = (patch: Partial<ConditionDraftRow>) => {
                  userTouchedRef.current = true;
                  setConditions((prev) => prev.map((x) => (x.key === c.key ? { ...x, ...patch } : x)));
                };
                return (
                  <div key={c.key} className="mon-cond-card">
                    <div className="mon-inline-row">
                      <select
                        aria-label={`Condition ${idx + 1} rule`}
                        className="mon-select"
                        value={c.type}
                        onChange={(e) => updateCond({ type: e.target.value as ConditionType })}
                      >
                        <option value="below">Drops below</option>
                        <option value="above">Rises above</option>
                        <option value="crosses">Crosses</option>
                        <option value="change">Changes by</option>
                        <option value="becomes">Becomes</option>
                        <option value="any_change">Any change</option>
                        <option value="new_document">New document mentions it</option>
                      </select>

                      {(cleanSubjects.length > 1 || missingName(c, "subject")) && (
                        <select
                          aria-label={`Condition ${idx + 1} subject`}
                          className="mon-select"
                          value={c.subject}
                          onChange={(e) => updateCond({ subject: e.target.value })}
                        >
                          <option value="">All subjects</option>
                          {missingName(c, "subject") && (
                            <option value={c.subject}>{c.subject} (no longer listed)</option>
                          )}
                          {cleanSubjects.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      )}

                      {c.type !== "new_document" && (cleanFigures.length > 1 || missingName(c, "figure")) && (
                        <select
                          aria-label={`Condition ${idx + 1} figure`}
                          className="mon-select"
                          value={c.figure}
                          onChange={(e) => updateCond({ figure: e.target.value })}
                        >
                          <option value="">All figures</option>
                          {missingName(c, "figure") && (
                            <option value={c.figure}>{c.figure} (no longer listed)</option>
                          )}
                          {cleanFigures.map((f) => (
                            <option key={f.name} value={f.name}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      )}

                      {conditions.length > 1 && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Remove condition ${idx + 1}`}
                          style={{ marginLeft: "auto" }}
                          onClick={() => {
                            userTouchedRef.current = true;
                            setConditions((prev) => prev.filter((x) => x.key !== c.key));
                          }}
                        >
                          <Trash2 size={13} />
                        </Button>
                      )}
                    </div>

                    {["below", "above", "crosses"].includes(c.type) && (
                      <div className="mon-inline-row">
                        <Input
                          aria-label={`Condition ${idx + 1} limit`}
                          value={c.limit}
                          maxLength={40}
                          placeholder="Limit (e.g. 10%, 4.5x, $250m, BB-)"
                          style={{ flex: "1 1 180px" }}
                          onChange={(e) => updateCond({ limit: e.target.value })}
                        />
                        <Input
                          aria-label={`Condition ${idx + 1} margin`}
                          value={c.margin}
                          maxLength={40}
                          placeholder="Margin (optional)"
                          style={{ flex: "0 1 165px" }}
                          onChange={(e) => updateCond({ margin: e.target.value })}
                        />
                      </div>
                    )}

                    {c.type === "change" && (
                      <div className="mon-inline-row">
                        <Input
                          aria-label={`Condition ${idx + 1} change amount`}
                          value={c.by}
                          maxLength={40}
                          placeholder="Amount (e.g. 5%, 0.25x, $10m)"
                          style={{ flex: "1 1 160px" }}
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
                        <label className="mon-checkbox">
                          <input
                            type="checkbox"
                            checked={c.relative}
                            onChange={(e) => updateCond({ relative: e.target.checked })}
                          />
                          <span>% of value</span>
                        </label>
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
          </div>

          {/* Schedule & Change Triggers */}
          <div className="mon-field">
            <span className="mon-field-label">When to check</span>
            {!docOnly && (
              <div className="mon-inline-row">
                <select
                  aria-label="Schedule frequency"
                  className="mon-select"
                  value={every}
                  onChange={(e) => {
                    userTouchedRef.current = true;
                    const next = e.target.value as ScheduleEvery;
                    // Day 15 of a month isn't a day of the week, and day 0 (Sunday) isn't one of a month.
                    if (next === "week" && day > 6) setDay(1);
                    if (next === "month" && day < 1) setDay(1);
                    setEvery(next);
                  }}
                >
                  <option value="none">No timer</option>
                  <option value="hour">Every hour (weekdays 8:00–18:00)</option>
                  <option value="day">Every day</option>
                  <option value="weekday">Every weekday</option>
                  <option value="week">Every week</option>
                  <option value="month">Every month</option>
                </select>

                {every === "week" && (
                  <select
                    aria-label="Day of week"
                    className="mon-select"
                    value={Math.min(6, Math.max(0, day))}
                    onChange={(e) => {
                      userTouchedRef.current = true;
                      setDay(Number(e.target.value));
                    }}
                  >
                    {WEEKDAYS.map((d, i) => (
                      <option key={d} value={i}>
                        {d}
                      </option>
                    ))}
                  </select>
                )}

                {every === "month" && (
                  <select
                    aria-label="Day of month"
                    className="mon-select"
                    value={Math.max(1, Math.min(28, day))}
                    onChange={(e) => {
                      userTouchedRef.current = true;
                      setDay(Number(e.target.value));
                    }}
                  >
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        Day {d}
                      </option>
                    ))}
                  </select>
                )}

                {every !== "none" && every !== "hour" && (
                  <Input
                    aria-label="Check time"
                    type="time"
                    value={time}
                    style={{ width: 132 }}
                    onChange={(e) => {
                      userTouchedRef.current = true;
                      setTime(e.target.value || "08:00");
                    }}
                  />
                )}

                {every !== "none" && (
                  <select
                    aria-label="Timezone"
                    className="mon-select"
                    value={timezone}
                    onChange={(e) => {
                      userTouchedRef.current = true;
                      setTimezone(e.target.value);
                    }}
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

            <div className="mon-check-group" style={{ marginTop: 6 }}>
              <label className="mon-checkbox">
                <input
                  type="checkbox"
                  checked={onChanges.includes("files")}
                  onChange={() => toggleChange("files")}
                />
                <span>Uploaded files & room outputs</span>
              </label>
              <label className="mon-checkbox">
                <input
                  type="checkbox"
                  checked={onChanges.includes("documents")}
                  onChange={() => toggleChange("documents")}
                />
                <span>Research documents</span>
              </label>
              {!docOnly && (
                <label className="mon-checkbox">
                  <input
                    type="checkbox"
                    checked={onChanges.includes("data")}
                    onChange={() => toggleChange("data")}
                  />
                  <span>Warehouse & client records</span>
                </label>
              )}
            </div>

            <div className="mon-inline-row" style={{ marginTop: 4, justifyContent: "space-between" }}>
              <span className="mon-field-hint">{formatChecksEstimate(estimatedMonthly, onChanges)}</span>
              <label className="mon-inline-row" style={{ fontSize: 12, color: "var(--muted-text)" }}>
                <span>Max checks/day</span>
                <Input
                  type="number"
                  min={1}
                  max={48}
                  value={dailyLimit}
                  onChange={(e) => {
                    userTouchedRef.current = true;
                    setDailyLimit(Number(e.target.value));
                  }}
                  style={{ width: 70, height: 30 }}
                />
              </label>
            </div>
          </div>

          {/* Recipients */}
          <div className="mon-field">
            <span className="mon-field-label">Who to tell</span>
            <div className="mon-check-group">
              <label className="mon-checkbox">
                <input
                  type="radio"
                  name="mon-tell"
                  checked={tell === "people"}
                  onChange={() => {
                    userTouchedRef.current = true;
                    setTell("people");
                  }}
                />
                <span>Selected people</span>
              </label>
              <label className="mon-checkbox">
                <input
                  type="radio"
                  name="mon-tell"
                  checked={tell === "everyone"}
                  onChange={() => {
                    userTouchedRef.current = true;
                    setTell("everyone");
                  }}
                />
                <span>Everyone in this space</span>
              </label>
            </div>

            {tell === "people" && spacePeople.length > 0 && (
              <div className="mon-check-group" style={{ marginTop: 4 }}>
                {spacePeople.map((p) => (
                  <label key={p.principal_id} className="mon-checkbox">
                    <input
                      type="checkbox"
                      checked={tellPeople.includes(p.principal_id)}
                      onChange={() => togglePerson(p.principal_id)}
                    />
                    <span>{p.display_name}</span>
                  </label>
                ))}
              </div>
            )}

            <label className="mon-checkbox" style={{ marginTop: 6 }}>
              <input
                type="checkbox"
                checked={postInRoom}
                onChange={(e) => {
                  userTouchedRef.current = true;
                  setPostInRoom(e.target.checked);
                }}
              />
              <span>Also post alerts in the conversation</span>
            </label>
          </div>

          {mode === "edit" && (
            <label className="mon-checkbox">
              <input
                type="checkbox"
                checked={restartBaseline}
                onChange={(e) => setRestartBaseline(e.target.checked)}
              />
              <span>Reset starting baseline (compare &ldquo;since start&rdquo; rules from now on)</span>
            </label>
          )}

          {error && (
            <div className="alert-box" role="alert">
              {error}
            </div>
          )}
        </div>

        <div className="mon-modal-foot">
          <span className="mon-field-hint">
            {mode === "edit" ? "Existing history stays for unchanged names." : formatChecksEstimate(estimatedMonthly, onChanges)}
          </span>
          <div className="mon-inline-row">
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" disabled={saving}>
              {saving && <Loader2 size={13} className="animate-spin" />}
              {mode === "edit" ? "Save changes" : "Start watching"}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
