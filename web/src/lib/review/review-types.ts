import type { Message } from "@/lib/api";

export type ReviewRole = "lead" | "analyst" | "researcher" | "reviewer";
export type AudienceMode = "people" | "agent";
export type ParagraphAnchor = {
  kind: "paragraph";
  ref: string;
  quote?: string;
  start?: number;
  end?: number;
};
export type CellAnchor = { kind: "cell"; sheet?: string; range: string; quote?: string };
export type PageAnchor = {
  kind: "page";
  page: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  quote?: string;
};
export type SlideAnchor = { kind: "slide"; slide: number; shape?: string; quote?: string };
export type ChartAnchor = { kind: "chart"; series?: string; point?: string | number; quote?: string };
export type TextAnchor = { kind: "text"; quote: string; start?: number; end?: number };
export type ElementAnchor = { kind: "element"; path: string; quote?: string };
export type FileAnchor = { kind: "file"; quote?: string };
export type LegacyAnchor = {
  kind?: undefined;
  ref?: string;
  page?: number;
  quote?: string;
  [k: string]: any;
};
export type ReviewAnchor =
  | ParagraphAnchor
  | CellAnchor
  | PageAnchor
  | SlideAnchor
  | ChartAnchor
  | TextAnchor
  | ElementAnchor
  | FileAnchor
  | LegacyAnchor;
export type DocumentBlock = { ref: string; text: string; place: string };
export type TrackedChange = {
  id: string;
  kind: "insert" | "delete" | "replace" | "format";
  place: string;
  author: string;
  date: string;
  before: string;
  after: string;
  lead: string;
  trail: string;
};
export type ReviewChange = {
  comment_id: string;
  status: "applied" | "refused";
  place: string;
  before: string;
  after: string;
  reason: string;
};
export type ArtifactReview = {
  review_id: string;
  space_id: string;
  series_id: string;
  artifact_id: string;
  requested_by: string;
  requested_by_name?: string;
  role: ReviewRole;
  instruction: string;
  comment_ids: string[];
  status: "running" | "ready" | "applying" | "done" | "unchanged" | "stale" | "failed" | "cancelled";
  changes: ReviewChange[];
  not_done: { comment_id: string; reason: string }[];
  new_artifact_id: string | null;
  version?: number | null;
  new_version?: number | null;
  error: string | null;
  cancelled?: boolean;
  outcome?: string;
  created_at: string;
  updated_at: string;
};
export type SourceDocumentCandidate = {
  artifact_id: string;
  series_id: string;
  version: number;
  name: string;
  title: string;
  render_mode: string;
};
export type AddressDecision = {
  to: AudienceMode;
  role: ReviewRole | null;
  mentions: string[];
  hidden_from?: { principal_id: string; display_name: string }[];
  attachment_notice?: string;
};
export type SendResult =
  | { to: "people"; role: null; mentions: string[]; message: Message }
  | {
      to: "agent";
      role: ReviewRole;
      mentions: string[];
      run: { task_id: string; workflow_id: string; epoch: number };
    };
