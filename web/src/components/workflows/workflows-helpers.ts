import type { WorkflowTrigger, WorkflowAgent } from "@/lib/api";
import { type WorkflowForm, EMPTY_WORKFLOW } from "./workflows-types";

const shownTriggers = (triggers: WorkflowTrigger[]) => ({
  cron: triggers.find((t) => t.kind === "cron"),
  event: triggers.find((t) => t.kind === "event"),
});
export function formOf(wf: WorkflowAgent): WorkflowForm {
  const { cron, event } = shownTriggers(wf.triggers);
  return {
    name: wf.name,
    description: wf.description,
    scope: wf.scope,
    space_id: wf.space_id ?? "",
    division_id: wf.division_id ?? "",
    instructions: wf.instructions,
    write_policy: wf.write_policy,
    approver_mode: wf.approver_mode,
    output_mode: wf.output_mode,
    cron_expr: cron?.cron_expr ?? "",
    timezone: cron?.timezone || EMPTY_WORKFLOW.timezone,
    event_pattern: event?.event_pattern ?? "",
    source_filter: event?.source_filter ?? "",
    debounce_seconds: event?.debounce_seconds ?? 0,
  };
}
export function triggersOf(form: WorkflowForm, before: WorkflowTrigger[] = []): WorkflowTrigger[] {
  const { cron, event } = shownTriggers(before);
  const out = before.filter((t) => t !== cron && t !== event);
  if (form.cron_expr.trim()) {
    out.push({
      ...cron,
      kind: "cron",
      cron_expr: form.cron_expr.trim(),
      timezone: form.timezone.trim() || EMPTY_WORKFLOW.timezone,
    });
  }
  if (form.event_pattern.trim()) {
    out.push({
      ...event,
      kind: "event",
      event_pattern: form.event_pattern.trim(),
      source_filter: form.source_filter.trim(),
      debounce_seconds: Math.max(0, Number(form.debounce_seconds) || 0),
    });
  }
  return out;
}
