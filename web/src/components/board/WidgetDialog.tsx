import {
  ArrowLeft,
  ChartColumn,
  ChartLine,
  ChartPie,
  Hash,
  Inbox,
  LayoutTemplate,
  MessageSquare,
  Plug,
  Plus,
  SlidersHorizontal,
  Table2,
  X,
  type LucideIcon,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { SegmentedControl } from "@/components/affectui/segmented-control";
import {
  draftFromLayout,
  EMPTY_FORM,
  formFromSpec,
  metricKey,
  metricLabel,
  OPS,
  type SourceField,
  specFromForm,
  widgetsApi,
  type Block,
  type FormFilter,
  type Metric,
  type OriginDraft,
  type Row,
  type Widget,
  type WidgetDraft,
  type WidgetForm,
  type WidgetOrigin,
  type WidgetShare,
  type WidgetSize,
  type WidgetSources,
  type WidgetSpec,
} from "@/lib/widgets";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/primitives";
import { WidgetBlock } from "./WidgetBlock";

const BLOCKS: { id: Block; label: string; icon: LucideIcon }[] = [
  { id: "number", label: "Number", icon: Hash },
  { id: "table", label: "Table", icon: Table2 },
  { id: "bar", label: "Bars", icon: ChartColumn },
  { id: "line", label: "Line", icon: ChartLine },
  { id: "donut", label: "Donut", icon: ChartPie },
];
export const SIZES: { value: WidgetSize; label: string }[] = [
  { value: "s", label: "Small" },
  { value: "m", label: "Medium" },
  { value: "l", label: "Wide" },
];
const REFRESH = [
  { value: 15, label: "Every 15 minutes" },
  { value: 60, label: "Every hour" },
  { value: 1440, label: "Once a day" },
];
const FILTER_OPS: { op: FormFilter["op"]; label: string; for: "text" | "number" }[] = [
  { op: "eq", label: "is", for: "text" },
  { op: "neq", label: "is not", for: "text" },
  { op: "contains", label: "contains", for: "text" },
  { op: "gt", label: "is more than", for: "number" },
  { op: "lt", label: "is less than", for: "number" },
];
const PERIODS = [30, 90, 365, 1095];
const PERIOD_LABELS: Record<number, string> = { 30: "30 days", 90: "3 months", 365: "Year", 1095: "3 years" };
const COMPARE: [number, string][] = [
  [0, "Nothing"],
  [1, "Yesterday"],
  [7, "7 days earlier"],
  [30, "30 days earlier"],
  [365, "A year earlier"],
];

const iconOf = (spec: WidgetSpec): LucideIcon =>
  spec.type === "inbox"
    ? Inbox
    : spec.type === "recent"
      ? MessageSquare
      : (BLOCKS.find((b) => b.id === spec.block)?.icon ?? Hash);

type UseWidgetOffersOptions = {
  open: boolean;
  widget: Widget | null;
  from: WidgetOrigin | undefined;
  shareId: string | undefined;
  sources: WidgetSources | null;
  setSources: Dispatch<SetStateAction<WidgetSources | null>>;
  setProblem: Dispatch<SetStateAction<string>>;
  setDraft: Dispatch<SetStateAction<WidgetDraft | null>>;
  setNotes: Dispatch<SetStateAction<string[]>>;
  setShare: Dispatch<SetStateAction<WidgetShare | undefined>>;
};

function useWidgetOffers({
  open,
  widget,
  from,
  shareId,
  sources,
  setSources,
  setProblem,
  setDraft,
  setNotes,
  setShare,
}: UseWidgetOffersOptions) {
  useEffect(() => {
    if (!open) return;
    setProblem("");
    setShare(undefined);
    setNotes([]);
    setDraft(
      widget && {
        title: widget.title,
        spec: widget.spec,
        size: widget.size,
        refresh_minutes: widget.refresh_minutes,
      },
    );
    widgetsApi
      .sources()
      .then(setSources)
      .catch((err) => setProblem((err as Error).message || "Couldn't load what there is to show."));
  }, [open, widget]);
  const pickShared = (s: WidgetShare, fields: WidgetSources["fields"]) => {
    if (!s.content || s.kind === "board") return;
    setShare(s);
    setNotes([
      s.kind === "layout"
        ? `${s.requested_by_name} shared how this looks. Choose what yours shows.`
        : `Shared by ${s.requested_by_name}. It reads with your own access, so your figures can differ from theirs.`,
    ]);
    setDraft(s.kind === "layout" ? draftFromLayout(s.content!, fields) : s.content);
  };
  const browsing = open && !widget && !from;
  const [shared, setShared] = useState<WidgetShare[] | null>(null);
  useEffect(() => {
    if (!browsing) return;
    let live = true;
    setShared(null);
    widgetsApi
      .sharedWithMe()
      .then(async (r) =>
        shareId && !r.some((s) => s.share_id === shareId)
          ? [...(await widgetsApi.sharedWithMe(shareId)), ...r]
          : r,
      )
      .then((r) => live && setShared(r))
      .catch(() => live && setShared([]));
    return () => {
      live = false;
    };
  }, [browsing, shareId]);
  useEffect(() => {
    if (!browsing || !shareId || !shared || !sources) return;
    const found = shared.find((s) => s.share_id === shareId);
    if (found) pickShared(found, sources.fields);
    else setProblem("This widget isn't shared with you, or not any more.");
  }, [browsing, shareId, shared, sources]);
  const origin = from && JSON.stringify(from);
  const pick = (offer: OriginDraft) => {
    if (offer.problem !== undefined) return;
    const { title, spec, size, refresh_minutes } = offer;
    setNotes(offer.notes);
    setDraft({ title, spec, size, refresh_minutes });
  };
  const [offers, setOffers] = useState<OriginDraft[] | null>(null);
  useEffect(() => {
    if (!open || !origin) return;
    let live = true;
    setOffers(null);
    setNotes([]);
    widgetsApi
      .drafts(JSON.parse(origin) as WidgetOrigin)
      .then(({ drafts }) => {
        if (!live) return;
        const usable = drafts.filter((d) => d.problem === undefined);
        setOffers([...usable, ...drafts.filter((d) => d.problem !== undefined)]);
        if (!drafts.length)
          setProblem("You can't open the figures behind this answer, so they can't go on your Home page.");
        else if (usable.length === 1) pick(usable[0]!);
      })
      .catch(
        (err) =>
          live && setProblem((err as Error).message || "Couldn't look up the figures behind this answer."),
      );
    return () => {
      live = false;
    };
  }, [open, origin]);
  return { pickShared, shared, origin, pick, offers };
}

type WidgetGalleryProps = {
  sources: WidgetSources;
  setDraft: Dispatch<SetStateAction<WidgetDraft | null>>;
  busy: boolean;
  save: (d: WidgetDraft) => Promise<void>;
};

function WidgetGallery({ sources, setDraft, busy, save }: WidgetGalleryProps) {
  return (
    <div className="widget-gallery">
      <button
        type="button"
        onClick={() =>
          setDraft({
            title: "",
            spec: specFromForm(EMPTY_FORM, sources.fields),
            size: "m",
            refresh_minutes: 15,
          })
        }
      >
        <SlidersHorizontal size={16} />
        <strong>Build your own</strong>
        <span>Pick the records, the figures and how to show them.</span>
      </button>
      {sources.presets.map((p) => {
        const Icon = iconOf(p.spec);
        return (
          <button
            key={p.key}
            type="button"
            disabled={busy}
            onClick={() => void save({ title: p.title, spec: p.spec, size: p.size, refresh_minutes: 15 })}
          >
            <Icon size={16} />
            <strong>{p.title}</strong>
            <span>{p.description}</span>
          </button>
        );
      })}
    </div>
  );
}

export function WidgetDialog({
  open,
  onOpenChange,
  widget = null,
  from,
  shareId,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  widget?: Widget | null;
  from?: WidgetOrigin;
  shareId?: string;
  onSave: (draft: WidgetDraft, share?: WidgetShare) => Promise<boolean>;
}) {
  const [sources, setSources] = useState<WidgetSources | null>(null);
  const [problem, setProblem] = useState("");
  const [draft, setDraft] = useState<WidgetDraft | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [share, setShare] = useState<WidgetShare>();
  const { pickShared, shared, origin, pick, offers } = useWidgetOffers({
    open,
    widget,
    from,
    shareId,
    sources,
    setSources,
    setProblem,
    setDraft,
    setNotes,
    setShare,
  });
  const [busy, setBusy] = useState(false);
  const save = async (d: WidgetDraft) => {
    setBusy(true);
    try {
      if (await onSave(d, share)) onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  const title = widget ? "Edit widget" : from ? "Add to Home" : draft ? "New widget" : "Add a widget";
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      className={draft?.spec.type === "data" ? "!max-w-[920px]" : "!max-w-[720px]"}
      formId="widget-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!draft) return;
        if (!draft.title.trim()) return void toast.error("Give the widget a name.");
        void save({ ...draft, title: draft.title.trim() });
      }}
      footer={
        draft ? (
          <>
            {!widget && !(origin && offers?.length === 1) && (
              <Button
                variant="ghost"
                className="mr-auto"
                onClick={() => (setDraft(null), setNotes([]), setShare(undefined))}
              >
                <ArrowLeft size={14} /> Back
              </Button>
            )}
            <Button onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="default" disabled={busy || !sources}>
              {widget ? "Save" : "Add to Home"}
            </Button>
          </>
        ) : undefined
      }
    >
      {problem && (
        <div className="alert-box" role="alert">
          {problem}
        </div>
      )}
      {!problem && (!sources || (origin && !offers)) && <div className="lbl">Loading…</div>}
      {notes.length > 0 && draft && <div className="lbl mb-3">{notes.join(" ")}</div>}
      {sources && !draft && offers && offers.length > 0 && (
        <>
          <p className="lbl mb-3">
            {offers.every((o) => o.problem !== undefined)
              ? "This can't go on your Home page."
              : "Which figures do you want to keep an eye on?"}
          </p>
          <div className="widget-gallery">
            {offers.map((o) =>
              o.problem !== undefined ? (
                <button key={o.object_ref} type="button" disabled>
                  <span>{o.about}</span>
                  <span>{o.problem}</span>
                </button>
              ) : (
                <button key={o.object_ref} type="button" onClick={() => pick(o)}>
                  <strong>{o.title}</strong>
                  <span>{o.about}</span>
                </button>
              ),
            )}
          </div>
        </>
      )}
      {sources && !draft && !origin && shared && shared.length > 0 && (
        <>
          <h3 className="widget-gallery-title !mt-0">Shared with you</h3>
          <div className="widget-gallery" data-testid="shared-widgets">
            {shared.map((s) => (
              <button key={s.share_id} type="button" onClick={() => pickShared(s, sources.fields)}>
                {s.kind === "layout" ? <LayoutTemplate size={16} /> : <Plug size={16} />}
                <strong>{s.title}</strong>
                <span>
                  {s.kind === "layout" ? "Just the look, from" : "From"} {s.requested_by_name}
                </span>
              </button>
            ))}
          </div>
          <h3 className="widget-gallery-title">Make a new one</h3>
        </>
      )}
      {sources && !draft && !origin && (
        <WidgetGallery sources={sources} setDraft={setDraft} busy={busy} save={save} />
      )}
      {sources && draft && <WidgetFields draft={draft} onChange={setDraft} sources={sources} />}
    </Modal>
  );
}

function WidgetFields({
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

type FigureFieldsProps = {
  form: WidgetForm;
  change: (patch: Partial<WidgetForm>) => void;
  numbers: SourceField[];
  ops: { op: Metric["op"]; label: string; prefix: string }[];
  metrics: Metric[];
  setMetric: (i: number, m: Metric) => void;
  next: Metric | undefined;
};

function FigureFields({ form, change, numbers, ops, metrics, setMetric, next }: FigureFieldsProps) {
  return (
    <div className="field" role="group" aria-label="Figures">
      {form.block === "table" ? "Columns" : "Figure"}
      {metrics.map((m, i) => (
        <div key={i} className="widget-row is-tight">
          <select
            className="field-input"
            aria-label="How to work it out"
            value={m.op}
            onChange={(e) => {
              const op = e.target.value as Metric["op"];
              setMetric(i, {
                op,
                field: op === "count" || op === "used" ? "" : m.field || numbers[0]!.field,
              });
            }}
          >
            {ops.map((o) => (
              <option key={o.op} value={o.op}>
                {o.label}
              </option>
            ))}
          </select>
          {m.op !== "count" && m.op !== "used" && (
            <select
              className="field-input"
              aria-label="Figure"
              value={m.field}
              onChange={(e) => setMetric(i, { ...m, field: e.target.value })}
            >
              {numbers.map((f) => (
                <option key={f.field} value={f.field}>
                  {f.label}
                </option>
              ))}
            </select>
          )}
          {metrics.length > 1 && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove this column"
              onClick={() => change({ metrics: metrics.filter((_m, at) => at !== i) })}
            >
              <X size={14} />
            </Button>
          )}
        </div>
      ))}
      {form.block === "table" && metrics.length < 4 && next && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => change({ metrics: [...metrics, next] })}
        >
          <Plus size={13} /> Add a column
        </Button>
      )}
    </div>
  );
}

type WidgetRowFieldsProps = {
  form: WidgetForm;
  change: (patch: Partial<WidgetForm>) => void;
  sources: WidgetSources;
  texts: SourceField[];
  metrics: Metric[];
  taken: Set<string>;
};

function WidgetRowFields({ form, change, sources, texts, metrics, taken }: WidgetRowFieldsProps) {
  return (
    <div className="widget-row">
      <label className="field">
        {form.block === "table" ? "One row for each" : "Split by"}
        <select
          className="field-input"
          value={form.split}
          onChange={(e) => change({ split: e.target.value })}
        >
          {form.block === "line" && <option value="">Nothing, one line</option>}
          {texts.map((f) => (
            <option key={f.field} value={f.field}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      {form.block === "table" && metrics.length > 1 && (
        <label className="field">
          Highest first by
          <select
            className="field-input"
            value={taken.has(form.main) ? form.main : metricKey(metrics[0]!)}
            onChange={(e) => change({ main: e.target.value })}
          >
            {metrics.map((m) => (
              <option key={metricKey(m)} value={metricKey(m)}>
                {metricLabel(m, sources.fields)}
              </option>
            ))}
          </select>
        </label>
      )}
      {form.block !== "line" && (
        <label className="field">
          Show at most
          <select
            className="field-input"
            value={form.limit}
            onChange={(e) => change({ limit: Number(e.target.value) })}
          >
            {[...new Set([5, 8, 10, 20, 50, form.limit])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
          </select>
        </label>
      )}
      {form.block === "line" && (
        <>
          <label className="field">
            A point for each
            <select
              className="field-input"
              value={form.every}
              onChange={(e) => change({ every: e.target.value as WidgetForm["every"] })}
            >
              <option value="day">Day</option>
              <option value="month">Month</option>
              <option value="quarter">Quarter</option>
            </select>
          </label>
          <label className="field">
            Over the last
            <select
              className="field-input"
              value={form.lastDays}
              onChange={(e) => change({ lastDays: Number(e.target.value) })}
            >
              {[...new Set([...PERIODS, form.lastDays])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {PERIOD_LABELS[n] ?? `${n} days`}
                  </option>
                ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}

type RowLimitFieldsProps = {
  form: WidgetForm;
  change: (patch: Partial<WidgetForm>) => void;
  here: SourceField[];
  texts: SourceField[];
};

function RowLimitFields({ form, change, here, texts }: RowLimitFieldsProps) {
  return (
    <div className="field" role="group" aria-label="Only include">
      Only include
      {form.filters.map((f, i) => {
        const type = here.find((x) => x.field === f.field)?.type ?? "text";
        const set = (patch: Partial<FormFilter>) =>
          change({ filters: form.filters.map((x, at) => (at === i ? { ...x, ...patch } : x)) });
        return (
          <div key={i} className="widget-row is-tight">
            <select
              className="field-input"
              aria-label="Field"
              value={f.field}
              onChange={(e) => {
                const to = here.find((x) => x.field === e.target.value)!;
                set({
                  field: to.field,
                  ...(to.type === type ? {} : { op: to.type === "number" ? "gt" : "eq", value: "" }),
                });
              }}
            >
              {here.map((x) => (
                <option key={x.field} value={x.field}>
                  {x.label}
                </option>
              ))}
            </select>
            <select
              className="field-input"
              aria-label="Condition"
              value={f.op}
              onChange={(e) => set({ op: e.target.value as FormFilter["op"] })}
            >
              {FILTER_OPS.filter((o) => o.for === type).map((o) => (
                <option key={o.op} value={o.op}>
                  {o.label}
                </option>
              ))}
            </select>
            <input
              className="field-input"
              aria-label="Value"
              type={type === "number" ? "number" : "text"}
              step="any"
              maxLength={200}
              value={f.value}
              onChange={(e) => set({ value: e.target.value })}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove this condition"
              onClick={() => change({ filters: form.filters.filter((_x, at) => at !== i) })}
            >
              <X size={14} />
            </Button>
          </div>
        );
      })}
      {form.filters.length < 4 && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() =>
            change({ filters: [...form.filters, { field: texts[0]!.field, op: "eq", value: "" }] })
          }
        >
          <Plus size={13} />{" "}
          {form.filters.length ? "Add another condition" : "Everything you can see. Add a condition"}
        </Button>
      )}
    </div>
  );
}

function DataFields({
  form,
  change,
  sources,
}: {
  form: WidgetForm;
  change: (patch: Partial<WidgetForm>) => void;
  sources: WidgetSources;
}) {
  const here = sources.fields.filter((f) => f.kinds.includes(form.kind));
  const numbers = here.filter((f) => f.type === "number");
  const texts = here.filter((f) => f.type === "text");
  const ops = OPS.filter(
    (o) => o.op === "count" || (o.op === "used" ? form.kind === "exposure" : numbers.length > 0),
  );
  const metrics = form.block === "table" ? form.metrics : form.metrics.slice(0, 1);
  const taken = new Set(metrics.map(metricKey));

  const setBlock = (block: Block) => {
    const needsSplit = block === "bar" || block === "donut" || block === "table";
    change({
      block,
      split: needsSplit ? form.split || texts[0]?.field || "" : block === "line" ? "" : form.split,
    });
  };
  const setKind = (kind: string) => {
    const fields = sources.fields.filter((f) => f.kinds.includes(kind));
    const number = fields.find((f) => f.type === "number");
    change({
      kind,
      metrics: [number ? { op: "sum", field: number.field } : { op: "count", field: "" }],
      split:
        fields.some((f) => f.field === form.split) || !form.split
          ? form.split
          : (fields.find((f) => f.type === "text")?.field ?? ""),
      filters: form.filters.filter((x) => fields.some((f) => f.field === x.field)),
    });
  };
  const setMetric = (i: number, m: Metric) => change({ metrics: metrics.map((x, at) => (at === i ? m : x)) });
  const next = [
    ...numbers.map((f): Metric => ({ op: "sum", field: f.field })),
    { op: "count", field: "" } as Metric,
  ].find((m) => !taken.has(metricKey(m)));

  return (
    <>
      <div className="field">
        Show as
        <SegmentedControl
          aria-label="Show as"
          options={BLOCKS.map((b) => ({ value: b.id, label: b.label }))}
          value={form.block}
          onChange={setBlock}
        />
      </div>
      <label className="field">
        Records
        <select className="field-input" value={form.kind} onChange={(e) => setKind(e.target.value)}>
          {sources.kinds.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <FigureFields
        form={form}
        change={change}
        numbers={numbers}
        ops={ops}
        metrics={metrics}
        setMetric={setMetric}
        next={next}
      />
      {form.block !== "number" && (
        <WidgetRowFields
          form={form}
          change={change}
          sources={sources}
          texts={texts}
          metrics={metrics}
          taken={taken}
        />
      )}
      {form.block === "number" && (
        <label className="field">
          Compare with
          <select
            className="field-input"
            value={form.compareDays}
            onChange={(e) => change({ compareDays: Number(e.target.value) })}
          >
            {COMPARE.map(([days, label]) => (
              <option key={days} value={days}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <RowLimitFields form={form} change={change} here={here} texts={texts} />
    </>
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
