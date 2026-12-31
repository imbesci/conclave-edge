import type { ShareStatus, ShareTarget } from "@/lib/pages/pages-api";

export type Block = "number" | "table" | "bar" | "line" | "donut";
export type MeasureOp =
  "sum" | "avg" | "weighted_avg" | "min" | "max" | "count" | "count_distinct" | "median";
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
  due: boolean;
};
export type Board = { widgets: Widget[]; max_widgets: number };
export type SourceField = { field: string; label: string; type: "number" | "text"; kinds: string[] };
export type Preset = { key: string; title: string; description: string; size: WidgetSize; spec: WidgetSpec };
export type WidgetSources = {
  kinds: { kind: string; label: string }[];
  fields: SourceField[];
  presets: Preset[];
};
export type WidgetDraft = { title: string; spec: WidgetSpec; size: WidgetSize; refresh_minutes: number };
export type WidgetOrigin = { message_id?: string; task_id?: string; object_ref?: string };
export type OriginDraft = { object_ref: string; about: string } & (
  (WidgetDraft & { notes: string[]; problem?: undefined }) | { problem: string }
);

export type WidgetLayout = {
  block: Block;
  size: WidgetSize;
  refresh_minutes: number;
  figures: number;
  groups: number;
  limit: number;
  series_by: WidgetQuery["series_by"] | null;
  last_days: number | null;
  compare_days: number | null;
};
export type WidgetShare = {
  share_id: string;
  widget_id: string;
  title: string;
  content_sha256: string;
  reason: string;
  status: ShareStatus;
  requested_by: string;
  requested_by_name: string;
  decision_reason: string;
  decided_by: string | null;
  decided_by_name: string;
  decided_at: string | null;
  created_at: string;
  targets: ShareTarget[];
} & (
  | { kind: "layout"; content?: WidgetLayout }
  | { kind: "connected"; content?: WidgetDraft }
  | {
      kind: "board";
      board_id: string;
      content?: BoardContent;
      replaces?: { title: string; content: BoardContent; hidden?: number; targets: ShareTarget[] } | null;
    }
);
export type BoardContent = { widgets: (WidgetDraft & { source: string })[] };
export type BoardTab = { board_id: string; title: string; live: boolean };
export type TeamBoard = BoardTab & {
  is_owner: boolean;
  owner_name: string;
  widgets: Widget[];
  left_out: number;
  share_id: string | null;
  targets: ShareTarget[];
  sources: { source: string; title: string }[];
  waiting: WidgetShare | null;
};
export type BoardAsk = { title: string; widget_ids: string[]; targets: string[]; reason: string };
