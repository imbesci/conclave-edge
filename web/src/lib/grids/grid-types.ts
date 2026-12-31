import type { EvidenceRef } from "@/lib/api";

export type AnswerType = "text" | "number" | "date" | "yes_no" | "choice" | "list";
export type FlagRuleWhen =
  "above" | "below" | "before" | "after" | "is" | "is_not" | "contains" | "not_stated";
export type FileTextState = "waiting" | "reading" | "ready" | "no_text" | "failed";
export type FlagRule = { when: FlagRuleWhen; value: string; note: string };
export type GridQuestion = {
  title: string;
  question: string;
  answer_type: AnswerType;
  unit: string;
  options: string[];
  guidance: string;
  flag_rule: FlagRule | null;
};
export type GridColumn = GridQuestion & { column_id: string };
export type QuestionSet = {
  set_id: string;
  name: string;
  description: string;
  questions: GridQuestion[];
  space_id: string | null;
  space_name: string | null;
  owner_name: string | null;
  mine: boolean;
  starter: boolean;
  updated_at?: string;
};
export type GridProgress = {
  files: number;
  files_done: number;
  files_failed: number;
  open: number;
  answered: number;
  flagged: number;
};
export type GridSummary = GridProgress & {
  grid_id: string;
  title: string;
  space_id: string;
  space_name: string;
  space_kind: "personal" | "private" | "division";
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
};
export type GridDetail = {
  grid_id: string;
  space_id: string;
  space_name: string;
  space_kind: "personal" | "private" | "division";
  title: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  columns: GridColumn[];
  progress: GridProgress;
  archived?: boolean;
  can_delete: boolean;
  can_edit: boolean;
  can_ask: boolean;
  can_save_export?: boolean;
  export_save_reason?: string;
  notice: string;
  agent_made_for?: string | null;
  limits: { files: number; questions: number };
};
export type GridCellBrief = {
  state: "queued" | "running" | "answered" | "failed" | "cancelled";
  text?: string;
  stated?: boolean;
  value?: unknown;
  confidence?: "high" | "medium" | "low";
  checked_by_person?: "correction" | "confirmation";
  check_failed?: boolean;
  where?: string;
  flag?: "" | "rule" | "agent" | "check";
  flag_reason?: string;
  error?: string;
};
export type GridRow = {
  row_id: string;
  position: number;
  artifact_id: string;
  name: string;
  kind: string;
  page_count: number | null;
  text_state: FileTextState;
  text_error?: string;
  notice?: string;
  pages_read?: number;
  cells: Record<string, GridCellBrief>;
};
export type GridRowsPage = {
  cursor: string;
  rows: GridRow[];
  progress: GridProgress;
  rows_key: string;
  columns_key: string;
};
export type GridEvidenceItem = EvidenceRef & { missing?: boolean };
export type GridAnswerRecord = {
  answer_id: string;
  attempt: number;
  kind: "agent" | "correction" | "confirmation" | "withdrawal";
  question: string;
  stated: boolean;
  value: unknown;
  display: string;
  confidence: "high" | "medium" | "low" | null;
  reasons: string[];
  evidence: GridEvidenceItem[];
  agent_flag: string;
  check_flag: string;
  created_by: string;
  created_by_name: string;
  reason: string;
  created_at: string;
};
export type GridCellDetail = {
  row: { row_id: string; artifact_id: string; name: string; kind: string; page_count: number | null };
  file: { state: FileTextState; error: string; notice: string; sections: number; pages_read: number };
  column: GridColumn;
  state: GridCellBrief["state"];
  error: string;
  flag: "" | "rule" | "agent" | "check";
  flag_reason: string;
  answer: GridAnswerRecord | null;
  agent_answer: GridAnswerRecord | null;
  history: GridAnswerRecord[];
};
export type RoomFileItem = {
  artifact_id: string;
  name: string;
  kind: string;
  size_bytes: number | null;
  page_count: number | null;
  uploaded_by: string | null;
  created_at: string;
  version: number;
  text_state: FileTextState;
  error: string;
  notice: string;
  pages_read: number;
};
export type RoomFilesPage = {
  files: RoomFileItem[];
  counts: Partial<Record<FileTextState, number>>;
  total: number;
};
export type FileTextChunk = {
  chunk_id: string;
  page: number | null;
  ord: number;
  heading: string;
  text: string;
};
export type FileTextWindow = {
  artifact_id: string;
  name: string;
  kind: string;
  page_count: number | null;
  last_page_with_text: number | null;
  state: FileTextState;
  error: string;
  notice: string;
  sections: number;
  pages_read: number;
  chunks: FileTextChunk[];
  has_before: boolean;
  has_after: boolean;
  matches: { ord: number; page: number | null; heading: string }[];
};
export type BgUploadResponse = {
  artifact_id: string;
  name: string;
  space_id: string;
  already_here?: boolean;
  text_state?: FileTextState;
  notice?: string;
};
export type ZipUploadResult = {
  uploaded: BgUploadResponse[];
  already_here: BgUploadResponse[];
  skipped: { name: string; reason: string }[];
};
