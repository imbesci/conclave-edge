import { type Metric, type WidgetForm, EMPTY_FORM, specFromForm } from "@/lib/widgets/widget-form";
import type { WidgetLayout, SourceField, WidgetDraft } from "@/lib/widgets/widget-types";

export function draftFromLayout(look: WidgetLayout, fields: SourceField[]): WidgetDraft {
  const figures: Metric[] = [
    { op: "sum", field: "exposure" },
    { op: "sum", field: "limit" },
    { op: "used", field: "" },
    { op: "count", field: "" },
  ];
  const form: WidgetForm = {
    ...EMPTY_FORM,
    block: look.block,
    metrics: figures.slice(0, look.block === "table" ? look.figures : 1),
    split: look.groups ? EMPTY_FORM.split : "",
    every: look.series_by ?? EMPTY_FORM.every,
    lastDays: look.last_days ?? EMPTY_FORM.lastDays,
    compareDays: look.compare_days ?? 0,
    limit: look.limit,
  };
  return {
    title: "",
    spec: specFromForm(form, fields),
    size: look.size,
    refresh_minutes: look.refresh_minutes,
  };
}
