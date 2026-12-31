import type { PlaybookDiff } from "./playbooks";

export type ArtifactRenderMode =
  | "chart"
  | "html"
  | "svg"
  | "mermaid"
  | "markdown"
  | "docx"
  | "xlsx"
  | "pptx"
  | "pdf"
  | "image"
  | "csv"
  | "json"
  | "text"
  | "file";

export type Artifact = {
  artifact_id: string;
  series_id?: string;
  version?: number;
  parent_artifact_id?: string | null;
  name: string;
  title?: string;
  kind: string;
  render_mode?: ArtifactRenderMode | string;
  mime_type?: string;
  content_sha256?: string;
  inline_content?: string | null;
  size_bytes: number | null;
  created_at: string;
  task_id: string | null;
  uploaded_by?: string | null;
  page_count?: number | null;
  epoch?: number;
  can_remove?: boolean;
  removed?: boolean;
  meta?: Record<string, any>;
};

export type ScannedLine = [string, number, number, number, number];

export type ArtifactVersion = {
  artifact_id: string;
  version: number;
  title: string;
  name: string;
  kind: string;
  render_mode: string;
  size_bytes: number | null;
  epoch: number;
  task_id: string | null;
  uploaded_by: string | null;
  created_at: string;
  meta?: Record<string, any>;
};

export type ArtifactComment = {
  comment_id: string;
  artifact_id: string;
  series_id?: string;
  version?: number;
  space_id: string;
  epoch: number;
  author: string;
  author_name?: string;
  anchor: Record<string, any>;
  body: string;
  status: "open" | "resolved";
  parent_comment_id?: string | null;
  mentions?: string[];
  edited_at?: string | null;
  deleted_at?: string | null;
  settled_by_artifact_id?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
  replies?: ArtifactComment[];
};

export type ChunkRow = { chunk_id: string; page: number | null; ord: number; heading: string; text: string };

export type ArtifactDetail = {
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  chunks: ChunkRow[];
  comments: ArtifactComment[];
};

export type UploadedFile = {
  artifact_id: string;
  space_id: string;
  epoch: number;
  name: string;
  kind: string;
  size_bytes: number;
  page_count: number | null;
  chunk_count: number;
  meta: Record<string, any>;
  uploaded_by: string;
  message_id: string | null;
};

export type FilePreview = {
  artifact_id: string;
  space_id: string;
  epoch: number;
  name: string;
  kind: string;
  size_bytes: number | null;
  page_count: number | null;
  uploaded_by: string | null;
  meta: Record<string, any>;
  created_at: string;
  chunks: ChunkRow[];
};

export type DiffRow = {
  kind: "equal" | "replace" | "insert" | "delete";
  left_line: number | null;
  right_line: number | null;
  left_text: string;
  right_text: string;
  left_page: number | null;
  right_page: number | null;
  left_chunk_id: string | null;
  right_chunk_id: string | null;
};

export type DiffHunk = {
  left_start: number;
  right_start: number;
  left_page: number | null;
  right_page: number | null;
  rows: DiffRow[];
};

export type DiffResult = {
  kind: "files" | "playbook_runs";
  space_id?: string;
  playbook_id?: string;
  playbook_name?: string;
  playbook_slug?: string;
  left: Record<string, any>;
  right: Record<string, any>;
  identical: boolean;
  truncated?: boolean;
  hunks_truncated?: boolean;
  no_text?: boolean;
  stats: { added: number; removed: number; changed: number; total_hunks: number };
  metric_diff: PlaybookDiff;
  hunks: DiffHunk[];
};
