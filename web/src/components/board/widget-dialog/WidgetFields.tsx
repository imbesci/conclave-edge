import { SegmentedControl } from "@/components/affectui/segmented-control";
import { formFromSpec } from "@/lib/widgets/form-from-spec";
import { specFromForm, type WidgetForm } from "@/lib/widgets/widget-form";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import {
  type Row,
  type WidgetDraft,
  type WidgetSize,
  type WidgetSources,
  type WidgetSpec,
} from "@/lib/widgets/widget-types";
import { useEffect, useMemo, useRef, useState } from "react";
import { DataFields } from "./DataFields";
import { WidgetBlock } from "../widgets/WidgetBlock";

export const SIZES: { value: WidgetSize; label: string }[] = [
  { value: "s", label: "Small" },
  { value: "m", label: "Medium" },
  { value: "l", label: "Wide" },
];
export const REFRESH = [
  { value: 15, label: "Every 15 minutes" },
  { value: 60, label: "Every hour" },
  { value: 1440, label: "Once a day" },
];
export function WidgetFields({
  draft,
  onChange,
  sources,
}: {
  draft: WidgetDraft;
  onChange: (d: WidgetDraft) => void;
  sources: WidgetSources;
}) {
  const [form, setForm] = useState<WidgetForm | null>(() => formFromSpec(draft.spec, sources.fields));
  const change = (patch: Partial<WidgetForm>) => {
    if (!form) return;
    const next = { ...form, ...patch };
    setForm(next);
    onChange({ ...draft, spec: specFromForm(next, sources.fields) });
  };
  const fields = (
    <>
      <label className="field">
        Name
        <input
          value={draft.title}
          maxLength={80}
          autoFocus
          placeholder="Such as Exposure by sector"
          onChange={(e) => onChange({ ...draft, title: e.target.value })}
        />
      </label>
      {form ? (
        <DataFields form={form} change={change} sources={sources} />
      ) : (
        draft.spec.type === "data" && (
          <p className="lbl">
            What this widget reads was set up in more detail than this form can show. You can still rename it,
            resize it and change how often it refreshes.
          </p>
        )
      )}
      <div className="widget-row">
        <div className="field">
          Size
          <SegmentedControl
            aria-label="Size"
            options={SIZES}
            value={draft.size}
            onChange={(size) => onChange({ ...draft, size })}
          />
        </div>
        {draft.spec.type === "data" && (
          <label className="field">
            Refresh
            <select
              className="field-input"
              value={draft.refresh_minutes}
              onChange={(e) => onChange({ ...draft, refresh_minutes: Number(e.target.value) })}
            >
              {REFRESH.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </>
  );
  if (draft.spec.type !== "data") return fields;
  return (
    <div className="widget-editor">
      <div>{fields}</div>
      <Preview spec={draft.spec} title={draft.title} />
    </div>
  );
}
export function Preview({ spec, title }: { spec: WidgetSpec; title: string }) {
  const [shown, setShown] = useState<{ spec: WidgetSpec; rows: Row[] | null; error: string | null } | null>(
    null,
  );
  const key = useMemo(() => JSON.stringify(spec), [spec]);
  const latest = useRef(key);
  latest.current = key;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const asked = JSON.parse(key) as WidgetSpec;
      widgetsApi
        .preview(asked)
        .then((r) => latest.current === key && setShown({ spec: asked, ...r }))
        .catch(
          (err) =>
            latest.current === key &&
            setShown({
              spec: asked,
              rows: null,
              error: (err as Error).message || "Couldn't load a preview.",
            }),
        );
    }, 600);
    return () => window.clearTimeout(timer);
  }, [key]);
  return (
    <section className="widget-preview" aria-label="Preview">
      <h3>{title.trim() || "Preview"}</h3>
      {!shown ? (
        <p className="widget-note">Loading a preview…</p>
      ) : shown.rows ? (
        <WidgetBlock spec={shown.spec} rows={shown.rows} />
      ) : (
        <p className="widget-note">{shown.error}</p>
      )}
    </section>
  );
}
