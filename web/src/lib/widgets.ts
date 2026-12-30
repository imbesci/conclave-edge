import { enc, req } from "./api";
import type { ShareStatus, ShareTarget } from "./pages";
import { exactNumber, fieldLabel } from "./utils";

/** A widget is a recipe: which question to ask of a data source, and which block shows the answer. It holds no code. */
export type Block = "number" | "table" | "bar" | "line" | "donut";
export type MeasureOp = "sum" | "avg" | "weighted_avg" | "min" | "max" | "count" | "count_distinct" | "median";
export type WidgetFilter = { field: string; op: string; value: unknown };
export type WidgetQuery = {
  kind: string;
  measures: { name: string; op: MeasureOp; field?: string; weight_field?: string }[];
  filters?: WidgetFilter[];
  group_by?: string[];
  ratios?: { name: string; numerator: string; denominator: string }[];
  share_of_total?: string[];
  having?: { measure: string; op: string; value: unknown }[];
  sort_by?: { field: string; direction?: "asc" | "desc" }[];
  limit?: number;
  series_by?: "day" | "month" | "quarter";
  last_days?: number;
  compare_days?: number;
};
export type WidgetSpec = {
  type: "data" | "inbox" | "recent";
  block?: Block;
  query?: WidgetQuery;
  value?: string;
  labels?: Record<string, string>;
  percent?: string[];
};
export type WidgetSize = "s" | "m" | "l";
export type Row = Record<string, string | number | boolean | null>;
export type Widget = {
  widget_id: string;
  title: string;
  spec: WidgetSpec;
  size: WidgetSize;
  refresh_minutes: number;
  rows: Row[] | null;
  fetched_at: string | null;
  error: string | null;
  /** Its data is older than it should be, so it is worth reading again. */
  due: boolean;
};
export type Board = { widgets: Widget[]; max_widgets: number };
export type SourceField = { field: string; label: string; type: "number" | "text"; kinds: string[] };
export type Preset = { key: string; title: string; description: string; size: WidgetSize; spec: WidgetSpec };
export type WidgetSources = { kinds: { kind: string; label: string }[]; fields: SourceField[]; presets: Preset[] };
export type WidgetDraft = { title: string; spec: WidgetSpec; size: WidgetSize; refresh_minutes: number };
/** The answer, or the one source of it, that a widget is made from. */
export type WidgetOrigin = { message_id?: string; task_id?: string; object_ref?: string };
/** One question behind an answer as a widget, or why it can't be one. `notes` say where it differs from the answer. */
export type OriginDraft = { object_ref: string; about: string } & ((WidgetDraft & { notes: string[]; problem?: undefined }) | { problem: string });

/** How a widget looks. It names no records, figures or conditions. */
export type WidgetLayout = {
  block: Block; size: WidgetSize; refresh_minutes: number; figures: number; groups: number; limit: number;
  series_by: WidgetQuery["series_by"] | null; last_days: number | null; compare_days: number | null;
};
/** `layout` is only how it looks. `connected` is the question it asks as well, which somebody else approves first. */
export type WidgetShare = {
  share_id: string; widget_id: string; title: string; content_sha256: string; reason: string; status: ShareStatus;
  requested_by: string; requested_by_name: string; decision_reason: string; decided_by: string | null; decided_by_name: string;
  decided_at: string | null; created_at: string; targets: ShareTarget[];
} & (
  | { kind: "layout"; content?: WidgetLayout }
  | { kind: "connected"; content?: WidgetDraft }
  /** `replaces` is what people see of the board now. */
  | { kind: "board"; board_id: string; content?: BoardContent; replaces?: { title: string; content: BoardContent; /** Widgets on it that whoever checks this may not read. */ hidden?: number; targets: ShareTarget[] } | null }
);
/** `source` is the widget on its owner's Home that this one was taken from. */
export type BoardContent = { widgets: (WidgetDraft & { source: string })[] };
export type BoardTab = { board_id: string; title: string; /** Somebody checked it, so its people can open it. */ live: boolean };
/** A board people open together. Everybody has their own copies of its widgets, with their own figures. */
export type TeamBoard = BoardTab & {
  is_owner: boolean; owner_name: string; widgets: Widget[]; /** How many this person may not have. */ left_out: number;
  /** Only for who may stop sharing it. */
  share_id: string | null;
  /** Only for its owner. */
  targets: ShareTarget[]; sources: { source: string; title: string }[]; waiting: WidgetShare | null;
};
export type BoardAsk = { title: string; widget_ids: string[]; targets: string[]; reason: string };

export const boardLink = (boardId: string) => `${window.location.origin}/board/${enc(boardId)}`;
export const shareLink = (shareId: string) => `${window.location.origin}/board#${enc(shareId)}`;

export const widgetsApi = {
  board: () => req<Board>("GET", "/api/board"),
  refresh: (what: { widget_ids?: string[]; force?: boolean } = {}) => req<Board>("POST", "/api/board/refresh", what),
  preview: (spec: WidgetSpec) => req<{ rows: Row[] | null; error: string | null }>("POST", "/api/board/preview", { spec }),
  sources: () => req<WidgetSources>("GET", "/api/widget-sources"),
  drafts: (from: WidgetOrigin) => req<{ drafts: OriginDraft[] }>("POST", "/api/widget-drafts", from),
  add: (draft: WidgetDraft) => req<{ widget_id: string }>("POST", "/api/widgets", draft),
  change: (id: string, patch: Partial<WidgetDraft>) => req<{ widget_id: string }>("PATCH", `/api/widgets/${enc(id)}`, patch),
  remove: (id: string) => req<{ ok: boolean }>("DELETE", `/api/widgets/${enc(id)}`),
  order: (widget_ids: string[]) => req<{ ok: boolean }>("PUT", "/api/board/order", { widget_ids }),
  shares: (id: string) => req<WidgetShare[]>("GET", `/api/widgets/${enc(id)}/shares`),
  share: (id: string, body: { kind: "layout" | "connected"; targets: string[]; reason: string }) =>
    req<WidgetShare>("POST", `/api/widgets/${enc(id)}/shares`, body),
  /** The latest ones, or the one a link names. */
  sharedWithMe: (shareId?: string) => req<WidgetShare[]>("GET", `/api/widget-shares${shareId ? `?share_id=${enc(shareId)}` : ""}`),
  shareTargets: () => req<{ targets: ShareTarget[] }>("GET", "/api/widget-shares/targets"),
  toCheck: () => req<WidgetShare[]>("GET", "/api/widget-shares/to-check"),
  addShared: (shareId: string) => req<{ widget_id: string }>("POST", `/api/widget-shares/${enc(shareId)}/add`),
  decide: (shareId: string, body: { allow: boolean; reviewed_sha256: string; reason: string }) =>
    req<WidgetShare>("POST", `/api/widget-shares/${enc(shareId)}/decide`, body),
  endShare: (shareId: string) => req<WidgetShare>("POST", `/api/widget-shares/${enc(shareId)}/end`),
  boards: () => req<BoardTab[]>("GET", "/api/boards"),
  teamBoard: (id: string) => req<TeamBoard>("GET", `/api/boards/${enc(id)}`),
  refreshTeamBoard: (id: string, what: { widget_ids: string[]; force?: boolean }) => req<TeamBoard>("POST", `/api/boards/${enc(id)}/refresh`, what),
  /** Ask for a new board, or a change to one, to be checked. */
  askBoard: (body: BoardAsk, id?: string) => req<WidgetShare>("POST", id ? `/api/boards/${enc(id)}` : "/api/boards", body),
  keepFromBoard: (id: string, widgetId: string) => req<{ widget_id: string }>("POST", `/api/boards/${enc(id)}/widgets/${enc(widgetId)}/add`),
};

// ------------------------------------------------------------------ showing an answer
export type Column = { key: string; label: string; kind: "text" | "number" | "percent" };

export function columnsOf(spec: WidgetSpec): Column[] {
  const q = spec.query;
  if (!q) return [];
  const label = (key: string) => spec.labels?.[key] ?? fieldLabel(key);
  const amount = (key: string): Column => ({ key, label: label(key), kind: spec.percent?.includes(key) ? "percent" : "number" });
  return [
    ...(q.series_by ? [{ key: "period", label: { day: "Day", month: "Month", quarter: "Quarter" }[q.series_by], kind: "text" as const }] : []),
    ...(q.group_by ?? []).map((key): Column => ({ key, label: label(key), kind: "text" })),
    ...q.measures.flatMap((m): Column[] => [
      amount(m.name),
      ...(q.compare_days ? [{ key: `${m.name}_change`, label: `Change, ${q.compare_days === 1 ? "1 day" : `${q.compare_days} days`}`, kind: "number" as const }] : []),
    ]),
    ...(q.ratios ?? []).map((r) => amount(r.name)),
    ...(q.share_of_total ?? []).map((m): Column => ({ key: `${m}_share`, label: `${label(m)}, share`, kind: "percent" })),
  ];
}

const round = (v: number, digits: number) => Number(v.toFixed(digits));

export function formatAmount(value: unknown, kind: Column["kind"] = "number"): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (kind === "percent") return `${exactNumber(round(value * 100, 1))}%`;
  const abs = Math.abs(value);
  return exactNumber(round(value, abs >= 1000 ? 0 : 2)).replace("-", "−");
}

/** The large number of a card: long ones are cut short, as the exact one is a hover away. */
export function formatBig(value: unknown, kind: Column["kind"]): string {
  if (typeof value !== "number" || kind === "percent" || Math.abs(value) < 1e6) return formatAmount(value, kind);
  const [size, letter] = Math.abs(value) >= 1e9 ? [1e9, "B"] : [1e6, "M"];
  return `${formatAmount(round(value / size, 2))}${letter}`;
}

/** What the start of a day, month or quarter is called. */
export function periodLabel(period: unknown, by: WidgetQuery["series_by"]): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(period ?? ""));
  if (!m) return String(period ?? "");
  const [, year, month, day] = m;
  if (by === "quarter") return `Q${Math.ceil(Number(month) / 3)} ${year}`;
  const at = new Date(Number(year), Number(month) - 1, Number(day));
  // Browsers differ on a two-digit year ("Apr 26" would read as a day), so the year is put on here.
  if (by === "month") return `${at.toLocaleDateString("en-US", { month: "short" })} ’${String(at.getFullYear()).slice(2)}`;
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** A line split by a group: one row for each period, one column for each of the groups that are largest at the end. */
export function pivot(rows: Row[], group: string, value: string, most = 6): { data: Row[]; names: string[] } {
  const last = new Map<string, number>();
  const inOrder = [...rows].sort((a, b) => String(a.period).localeCompare(String(b.period)));
  for (const r of inOrder) last.set(String(r[group] ?? "None"), Math.abs(Number(r[value] ?? 0)));
  const names = [...last].sort((a, b) => b[1] - a[1]).slice(0, most).map(([n]) => n);
  const byPeriod = new Map<string, Row>();
  for (const r of rows) {
    const period = String(r.period ?? "");
    const at = names.indexOf(String(r[group] ?? "None"));
    if (at < 0) continue;
    const row = byPeriod.get(period) ?? { period };
    row[`g${at}`] = r[value] ?? null;
    byPeriod.set(period, row);
  }
  return { data: [...byPeriod.values()].sort((a, b) => String(a.period).localeCompare(String(b.period))), names };
}

export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

// ------------------------------------------------------------------ the form that makes a widget
/** `used` is exposure as a share of the limit. */
export type Metric = { op: "sum" | "avg" | "max" | "min" | "count" | "used"; field: string };
export type FormFilter = { field: string; op: "eq" | "neq" | "contains" | "gt" | "lt"; value: string };
export type WidgetForm = {
  block: Block;
  kind: string;
  metrics: Metric[];
  /** The metric rows are sorted by. The first one when it isn't among them. */
  main: string;
  split: string;
  every: "day" | "month" | "quarter";
  lastDays: number;
  compareDays: number;
  filters: FormFilter[];
  limit: number;
};

export const EMPTY_FORM: WidgetForm = {
  block: "bar", kind: "exposure", metrics: [{ op: "sum", field: "exposure" }], main: "", split: "sector",
  every: "month", lastDays: 365, compareDays: 0, filters: [], limit: 10,
};

export const OPS: { op: Metric["op"]; label: string; prefix: string }[] = [
  { op: "sum", label: "Total", prefix: "total" },
  { op: "avg", label: "Average", prefix: "average" },
  { op: "max", label: "Highest", prefix: "highest" },
  { op: "min", label: "Lowest", prefix: "lowest" },
  { op: "count", label: "Number of records", prefix: "" },
  { op: "used", label: "Share of the limit used", prefix: "" },
];

export const metricKey = (m: Metric): string =>
  m.op === "count" ? "records" : m.op === "used" ? "used" : `${OPS.find((o) => o.op === m.op)!.prefix}_${m.field}`;

export function metricLabel(m: Metric, fields: SourceField[]): string {
  if (m.op === "count") return "Records";
  if (m.op === "used") return "Limit used";
  const name = fields.find((f) => f.field === m.field)?.label ?? fieldLabel(m.field);
  return m.op === "sum" ? name : `${OPS.find((o) => o.op === m.op)!.label} ${/^P&L/.test(name) ? name : name.toLowerCase()}`;
}

export function specFromForm(form: WidgetForm, fields: SourceField[]): WidgetSpec {
  const metrics = form.block === "table" ? form.metrics : form.metrics.slice(0, 1);
  // The share of a limit is worked out from both totals, so those are asked for too.
  const wanted = metrics.flatMap((m): Metric[] => (m.op === "used" ? [{ op: "sum", field: "exposure" }, { op: "sum", field: "limit" }] : [m]));
  const seen = new Map(wanted.map((m) => [metricKey(m), m]));
  const used = metrics.some((m) => m.op === "used");
  const keys = metrics.map(metricKey);
  const main = keys.includes(form.main) ? form.main : keys[0]!;
  const labels: Record<string, string> = Object.fromEntries([...seen].map(([key, m]) => [key, metricLabel(m, fields)]));
  if (used) labels.used = "Limit used";
  const split = form.block === "number" ? "" : form.split;
  const filters = form.filters
    .filter((f) => f.value.trim())
    .map((f): WidgetFilter => {
      const number = fields.find((x) => x.field === f.field)?.type === "number" ? Number(f.value.replace(/[,\s]/g, "")) : NaN;
      return { field: f.field, op: f.op, value: Number.isNaN(number) ? f.value.trim() : number };
    });
  const query: WidgetQuery = {
    kind: form.kind,
    measures: [...seen].map(([name, m]) => ({ name, op: m.op as MeasureOp, ...(m.op === "count" ? {} : { field: m.field }) })),
    ...(filters.length ? { filters } : {}),
    ...(split ? { group_by: [split] } : {}),
    ...(used ? { ratios: [{ name: "used", numerator: "total_exposure", denominator: "total_limit" }] } : {}),
    ...(form.block === "line" ? { series_by: form.every, last_days: form.lastDays, limit: 100 }
      : split ? { sort_by: [{ field: main }], ...(form.limit === 10 ? {} : { limit: form.limit }) } : {}),
    ...(form.block === "number" && form.compareDays ? { compare_days: form.compareDays } : {}),
  };
  return { type: "data", block: form.block, query, value: main, labels, ...(used ? { percent: ["used"] } : {}) };
}

/** The form that makes this widget, or null when it says something the form has no place for. */
export function formFromSpec(spec: WidgetSpec, fields: SourceField[]): WidgetForm | null {
  const q = spec.query;
  if (spec.type !== "data" || !spec.block || !q) return null;
  const used = Boolean(q.ratios?.length);
  const metrics: Metric[] = q.measures.map((m) => ({ op: m.op as Metric["op"], field: m.field ?? "" }));
  const form: WidgetForm = {
    block: spec.block,
    kind: q.kind,
    metrics: used ? [...(spec.block === "table" ? metrics : []), { op: "used", field: "" }] : metrics,
    main: spec.value ?? "",
    split: q.group_by?.[0] ?? "",
    every: q.series_by ?? "month",
    lastDays: q.last_days ?? 365,
    compareDays: q.compare_days ?? 0,
    filters: (q.filters ?? []).map((f) => ({ field: f.field, op: f.op as FormFilter["op"], value: String(f.value) })),
    limit: q.limit ?? 10,
  };
  if (metrics.some((m) => !OPS.some((o) => o.op === m.op))) return null;
  const own = inFormWords(spec);
  form.main = own.value ?? "";
  return same(specFromForm(form, fields), own) ? form : null;
}

/** The same widget with its columns named the way the form does. Agents and answers have names of their own for them. */
function inFormWords(spec: WidgetSpec): WidgetSpec {
  const q = spec.query!;
  const names = new Map(q.measures.map((m) => [m.name, metricKey({ op: m.op as Metric["op"], field: m.field ?? "" })]));
  const ratios = (q.ratios ?? []).map((r) => ({ numerator: names.get(r.numerator) ?? r.numerator, denominator: names.get(r.denominator) ?? r.denominator, name: r.name }));
  if (ratios.length === 1 && ratios[0]!.numerator === "total_exposure" && ratios[0]!.denominator === "total_limit") {
    names.set(ratios[0]!.name, "used");
    ratios[0]!.name = "used";
  }
  const word = (name: string) => names.get(name) ?? name;
  const value = word(spec.value ?? q.measures[0]!.name);
  const sorted = q.sort_by?.length ? q.sort_by.map((s) => ({ ...s, field: word(s.field) }))
    : q.group_by?.length && !q.series_by ? [{ field: word(q.measures[0]!.name) }] : [];
  return {
    ...spec, value, percent: spec.percent?.map(word),
    query: { ...q, measures: q.measures.map((m) => ({ ...m, name: word(m.name) })), ratios, sort_by: sorted, limit: spec.block === "line" ? 100 : q.limit },
  };
}

function same(a: WidgetSpec, b: WidgetSpec): boolean {
  const plain = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(plain);
    if (!v || typeof v !== "object") return v;
    return Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))
      .filter(([k, x]) => !(Array.isArray(x) && !x.length) && !(k === "direction" && x === "desc") && !(k === "limit" && x === 10) && k !== "labels")
      .map(([k, x]) => [k, plain(x)]));
  };
  return JSON.stringify(plain(a)) === JSON.stringify(plain(b));
}

// ------------------------------------------------------------------ sharing
/** A widget that looks like the one that was shared. What it shows is a first guess for its new owner to change. */
export function draftFromLayout(look: WidgetLayout, fields: SourceField[]): WidgetDraft {
  const figures: Metric[] = [
    { op: "sum", field: "exposure" }, { op: "sum", field: "limit" }, { op: "used", field: "" }, { op: "count", field: "" },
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
  return { title: "", spec: specFromForm(form, fields), size: look.size, refresh_minutes: look.refresh_minutes };
}

const OP_WORDS: Record<string, string> = {
  eq: "is", neq: "is not", in: "is one of", not_in: "is none of", between: "is between", gt: "is more than", gte: "is at least",
  lt: "is less than", lte: "is at most", contains: "contains",
};
const MEASURE_WORDS: Record<MeasureOp, string> = {
  sum: "Total", avg: "Average", weighted_avg: "Average", min: "Lowest", max: "Highest", median: "Median",
  count: "Number of records", count_distinct: "Number of different values in",
};

/** Everything a widget asks for, in words, for somebody who checks it. It reads the question itself, not the names its owner chose. */
export function describeSpec(spec: WidgetSpec, sources: Pick<WidgetSources, "kinds" | "fields">): { label: string; value: string }[] {
  const q = spec.query;
  if (!q) return [];
  const fieldName = (key: string) => sources.fields.find((f) => f.field === key)?.label ?? fieldLabel(key);
  const inText = (key: string) => (/^P&L/.test(fieldName(key)) ? fieldName(key) : fieldName(key).toLowerCase());
  const words = new Map<string, string>();
  for (const m of q.measures) {
    const by = m.weight_field ? `, weighted by ${inText(m.weight_field)}` : "";
    words.set(m.name, `${MEASURE_WORDS[m.op]}${m.field && m.op !== "count" ? ` ${inText(m.field)}` : ""}${by}`);
  }
  const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
  for (const r of q.ratios ?? []) words.set(r.name, `${words.get(r.numerator) ?? r.numerator} divided by ${lower(words.get(r.denominator) ?? r.denominator)}`);
  for (const m of q.share_of_total ?? []) words.set(`${m}_share`, `${words.get(m) ?? m}, as a share of the whole`);
  const word = (key: string) => words.get(key) ?? (key === "period" ? "Date" : fieldName(key));
  // "Exposure" for "Total exposure" says the same. Any other name might not, so it is shown.
  const shown = (key: string) => {
    const name = spec.labels?.[key];
    const same = !name || [word(key), word(key).replace(/^Total /, "")].some((w) => w.toLowerCase() === name.toLowerCase());
    return same ? word(key) : `${word(key)} (named “${name}”)`;
  };
  const values = (v: unknown, op: string) => (Array.isArray(v) ? v.join(op === "between" ? " and " : ", ") : typeof v === "boolean" ? (v ? "yes" : "no") : String(v));
  const condition = (name: string, op: string, v: unknown) =>
    op === "is_empty" ? `${name} ${v === false ? "is filled in" : "is empty"}` : `${name} ${OP_WORDS[op] ?? op} ${values(v, op)}`;
  const only = [
    ...(q.filters ?? []).map((f) => condition(fieldName(f.field), f.op, f.value)),
    ...(q.having ?? []).map((h) => condition(word(h.measure), h.op, h.value)),
  ];
  const rows: [string, string][] = [
    ["Records", sources.kinds.find((k) => k.kind === q.kind)?.label ?? q.kind],
    ["Figures", [...words.keys()].map(shown).join("\n")],
    ["Split by", (q.group_by ?? []).map(shown).join(", ")],
    ["Only include", only.join("\n") || "Everything its reader can see"],
    ["Over time", q.series_by ? `Each ${q.series_by}, over the last ${q.last_days ?? 365} days` : ""],
    ["Compared with", q.compare_days ? `${q.compare_days} ${q.compare_days === 1 ? "day" : "days"} earlier` : ""],
    ["Sorted by", (q.sort_by ?? []).map((s) => `${word(s.field)}, ${s.direction === "asc" ? "lowest" : "highest"} first`).join("\n")],
    ["Shows at most", q.group_by?.length || q.series_by ? `${q.limit ?? 10} rows` : ""],
  ];
  return rows.filter(([, value]) => value).map(([label, value]) => ({ label, value }));
}
