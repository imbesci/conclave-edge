import { invalidateSpaceMonitors } from "@/lib/monitors/room-monitors";
import { monitorsApi } from "@/lib/monitors/monitors-api";
import {
  type MonitorSummary,
  type MonitorDraft,
  type MonitorConditionInput,
  type ScheduleEvery,
} from "@/lib/monitors/monitor-types";
import type { Dispatch, SetStateAction } from "react";
import type { FormState, ConditionDraftRow } from "../monitor-form-types";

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
export function useMonitorSubmit({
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
