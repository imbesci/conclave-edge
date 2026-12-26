/** Data rooms, bulk uploads, saved question sets, and review grids API client. */

import { ApiError, authHeaders, req, type EvidenceRef } from "./api";

export type AnswerType = "text" | "number" | "date" | "yes_no" | "choice" | "list";
export type FlagRuleWhen =
  | "above"
  | "below"
  | "before"
  | "after"
  | "is"
  | "is_not"
  | "contains"
  | "not_stated";

export type FileTextState = "waiting" | "reading" | "ready" | "no_text" | "failed";

export type FlagRule = {
  when: FlagRuleWhen;
  value: string;
  note: string;
};

export type GridQuestion = {
  title: string;
  question: string;
  answer_type: AnswerType;
  unit: string;
  options: string[];
  guidance: string;
  flag_rule: FlagRule | null;
};

export type GridColumn = GridQuestion & {
  column_id: string;
};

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

export type GridEvidenceItem = EvidenceRef & {
  missing?: boolean;
};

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
  row: {
    row_id: string;
    artifact_id: string;
    name: string;
    kind: string;
    page_count: number | null;
  };
  file: {
    state: FileTextState;
    error: string;
    notice: string;
    sections: number;
    pages_read: number;
  };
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

export const RULES_BY_TYPE: Record<AnswerType, { value: FlagRuleWhen; label: string; needsValue: boolean }[]> = {
  number: [
    { value: "above", label: "Above", needsValue: true },
    { value: "below", label: "Below", needsValue: true },
    { value: "not_stated", label: "Not stated", needsValue: false },
  ],
  date: [
    { value: "before", label: "Before", needsValue: true },
    { value: "after", label: "After", needsValue: true },
    { value: "not_stated", label: "Not stated", needsValue: false },
  ],
  yes_no: [
    { value: "is", label: "Answer is", needsValue: true },
    { value: "not_stated", label: "Not stated", needsValue: false },
  ],
  choice: [
    { value: "is", label: "Answer is", needsValue: true },
    { value: "is_not", label: "Answer is not", needsValue: true },
    { value: "not_stated", label: "Not stated", needsValue: false },
  ],
  text: [
    { value: "contains", label: "Contains", needsValue: true },
    { value: "not_stated", label: "Not stated", needsValue: false },
  ],
  list: [
    { value: "contains", label: "Contains", needsValue: true },
    { value: "not_stated", label: "Not stated", needsValue: false },
  ],
};

export const ANSWER_TYPE_LABELS: Record<AnswerType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  yes_no: "Yes / No",
  choice: "Choice",
  list: "List",
};

export const ALLOWED_UPLOAD_EXTS = new Set([".pdf", ".xlsx", ".docx", ".pptx", ".csv", ".md", ".txt", ".json"]);

async function parseError(r: Response): Promise<ApiError> {
  let message = r.statusText || "Request failed";
  let rawDetail: unknown;
  try {
    const d = await r.json();
    rawDetail = d.detail;
    if (typeof d.detail === "string") message = d.detail;
    else if (Array.isArray(d.detail) && d.detail[0]?.msg) message = String(d.detail[0].msg);
    else if (d.detail?.reason) message = String(d.detail.reason);
    else if (d.detail) message = JSON.stringify(d.detail);
  } catch {
    /* keep statusText */
  }
  return new ApiError(r.status, message, rawDetail);
}

export const gridsApi = {
  listGrids: (spaceId?: string, limit = 60) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (spaceId) qs.set("space_id", spaceId);
    return req<GridSummary[]>("GET", `/api/grids?${qs.toString()}`);
  },

  createGrid: (
    spaceId: string,
    body: { title: string; questions: GridQuestion[]; from_set_ids?: string[]; artifact_ids?: string[] },
  ) => req<{ grid_id: string; space_id: string; title: string; files_too_old: number }>(
    "POST",
    `/api/spaces/${encodeURIComponent(spaceId)}/grids`,
    body,
  ),

  getGrid: (gridId: string) => req<GridDetail>("GET", `/api/grids/${encodeURIComponent(gridId)}`),

  renameGrid: (gridId: string, title: string) =>
    req<{ grid_id: string; title: string }>("PATCH", `/api/grids/${encodeURIComponent(gridId)}`, { title }),

  deleteGrid: (gridId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/grids/${encodeURIComponent(gridId)}`),

  getRows: (
    gridId: string,
    opts?: { offset?: number; limit?: number; since?: string },
  ) => {
    const qs = new URLSearchParams();
    if (opts?.offset !== undefined) qs.set("offset", String(opts.offset));
    if (opts?.limit !== undefined) qs.set("limit", String(opts.limit));
    if (opts?.since !== undefined) qs.set("since", opts.since);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return req<GridRowsPage>("GET", `/api/grids/${encodeURIComponent(gridId)}/rows${suffix}`);
  },

  async loadAllRows(gridId: string): Promise<GridRowsPage> {
    const all: GridRow[] = [];
    let offset = 0;
    const pageSize = 200;
    let first: GridRowsPage | null = null;
    while (offset <= 1000) {
      const page = await gridsApi.getRows(gridId, { offset, limit: pageSize });
      if (!first) first = page;
      all.push(...page.rows);
      if (page.rows.length < pageSize) {
        return {
          cursor: first.cursor,
          rows: all,
          progress: page.progress,
          rows_key: page.rows_key,
          columns_key: page.columns_key,
        };
      }
      offset += page.rows.length;
    }
    return first!;
  },

  addRows: (gridId: string, artifact_ids: string[]) =>
    req<{ added: number; already_there: number; files_too_old: number }>(
      "POST",
      `/api/grids/${encodeURIComponent(gridId)}/rows`,
      { artifact_ids },
    ),

  removeRow: (gridId: string, rowId: string) =>
    req<{ removed: boolean }>(
      "DELETE",
      `/api/grids/${encodeURIComponent(gridId)}/rows/${encodeURIComponent(rowId)}`,
    ),

  addColumns: (gridId: string, questions: GridQuestion[], from_set_ids: string[] = []) =>
    req<{ column_ids: string[] }>("POST", `/api/grids/${encodeURIComponent(gridId)}/columns`, {
      questions,
      from_set_ids,
    }),

  patchColumn: (gridId: string, columnId: string, question: GridQuestion) =>
    req<{ column: GridColumn; should_ask_again: boolean }>(
      "PATCH",
      `/api/grids/${encodeURIComponent(gridId)}/columns/${encodeURIComponent(columnId)}`,
      { question },
    ),

  removeColumn: (gridId: string, columnId: string) =>
    req<{ removed: boolean }>(
      "DELETE",
      `/api/grids/${encodeURIComponent(gridId)}/columns/${encodeURIComponent(columnId)}`,
    ),

  orderColumns: (gridId: string, column_ids: string[]) =>
    req<{ ok: boolean }>("POST", `/api/grids/${encodeURIComponent(gridId)}/columns/order`, { column_ids }),

  askAgain: (
    gridId: string,
    body: {
      row_ids?: string[];
      column_ids?: string[];
      only?: "all" | "failed" | "flagged" | "not_stated";
      replace_corrections?: boolean;
    },
  ) =>
    req<{ asked: number; corrected_kept: number }>(
      "POST",
      `/api/grids/${encodeURIComponent(gridId)}/ask-again`,
      body,
    ),

  stopWork: (gridId: string, row_ids?: string[]) =>
    req<{ stopped: number }>(
      "POST",
      `/api/grids/${encodeURIComponent(gridId)}/stop`,
      row_ids ? { row_ids } : {},
    ),

  getCell: (gridId: string, rowId: string, columnId: string) =>
    req<GridCellDetail>(
      "GET",
      `/api/grids/${encodeURIComponent(gridId)}/cells/${encodeURIComponent(rowId)}/${encodeURIComponent(columnId)}`,
    ),

  changeCell: (
    gridId: string,
    rowId: string,
    columnId: string,
    body: {
      action: "correct" | "confirm" | "withdraw";
      stated?: boolean;
      value?: string | string[];
      reason?: string;
      /** The answer and the agent's answer the person was looking at, so nothing newer is confirmed in their name. */
      answer_id?: string;
      agent_answer_id?: string;
      /** The words in the file a correction was taken from. */
      source?: { quote: string; page: number | null };
    },
  ) =>
    req<{ rows: GridRow[] }>(
      "POST",
      `/api/grids/${encodeURIComponent(gridId)}/cells/${encodeURIComponent(rowId)}/${encodeURIComponent(columnId)}`,
      body,
    ),

  async exportExcel(
    gridId: string,
    save = true,
  ): Promise<{ filename: string; saved: boolean; savedArtifactId: string | null; saveReason: string }> {
    const r = await fetch(`/api/grids/${encodeURIComponent(gridId)}/export?save=${save ? "true" : "false"}`, {
      method: "POST",
      headers: authHeaders(),
    });
    if (!r.ok) throw await parseError(r);
    const cd = r.headers.get("content-disposition") ?? "";
    const match = /filename="([^"]+)"/.exec(cd);
    const filename = match?.[1] ?? "review-grid.xlsx";
    const savedArtifactId = r.headers.get("x-conclave-artifact-id");
    const saved = r.headers.get("x-conclave-saved") === "true" || Boolean(savedArtifactId);
    const saveReason = r.headers.get("x-conclave-save-reason") ?? "";
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement("a"), { href: url, download: filename });
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { filename, saved, savedArtifactId, saveReason };
  },

  // Question sets
  listQuestionSets: () => req<QuestionSet[]>("GET", "/api/question-sets"),

  createQuestionSet: (body: {
    name: string;
    description: string;
    questions: GridQuestion[];
    space_id: string | null;
  }) => req<QuestionSet>("POST", "/api/question-sets", body),

  updateQuestionSet: (
    setId: string,
    body: {
      name: string;
      description: string;
      questions: GridQuestion[];
      space_id: string | null;
    },
  ) => req<QuestionSet>("PUT", `/api/question-sets/${encodeURIComponent(setId)}`, body),

  deleteQuestionSet: (setId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/question-sets/${encodeURIComponent(setId)}`),

  // Room files & windowed extracted text
  listRoomFiles: (
    spaceId: string,
    opts?: { q?: string; state?: string; usable?: boolean; limit?: number; offset?: number },
  ) => {
    const qs = new URLSearchParams();
    if (opts?.q) qs.set("q", opts.q);
    if (opts?.state) qs.set("state", opts.state);
    if (opts?.usable) qs.set("usable", "true");
    if (opts?.limit !== undefined) qs.set("limit", String(opts.limit));
    if (opts?.offset !== undefined) qs.set("offset", String(opts.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return req<RoomFilesPage>("GET", `/api/spaces/${encodeURIComponent(spaceId)}/files${suffix}`);
  },

  knownFiles: (spaceId: string, sha256s: string[]) =>
    req<{ known: { sha256: string; artifact_id: string; name: string }[] }>(
      "POST",
      `/api/spaces/${encodeURIComponent(spaceId)}/files/known`,
      { sha256s },
    ),

  async uploadFileBackground(
    spaceId: string,
    file: File,
    opts?: { skipKnown?: boolean; postMessage?: boolean; signal?: AbortSignal },
  ): Promise<BgUploadResponse> {
    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("post_message", String(opts?.postMessage ?? false));
    fd.append("skip_known", String(opts?.skipKnown ?? true));
    fd.append("background", "true");
    const r = await fetch(`/api/spaces/${encodeURIComponent(spaceId)}/files`, {
      method: "POST",
      headers: authHeaders(),
      body: fd,
      signal: opts?.signal,
    });
    if (!r.ok) throw await parseError(r);
    return (await r.json()) as BgUploadResponse;
  },

  async uploadZip(
    spaceId: string,
    file: File,
    opts?: { skipKnown?: boolean; postMessage?: boolean; signal?: AbortSignal },
  ): Promise<ZipUploadResult> {
    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("skip_known", String(opts?.skipKnown ?? true));
    fd.append("post_message", String(opts?.postMessage ?? false));
    const r = await fetch(`/api/spaces/${encodeURIComponent(spaceId)}/files/zip`, {
      method: "POST",
      headers: authHeaders(),
      body: fd,
      signal: opts?.signal,
    });
    if (!r.ok) throw await parseError(r);
    return (await r.json()) as ZipUploadResult;
  },

  readFileText: (
    spaceId: string,
    artifactId: string,
    opts?: { page?: number; from_ord?: number; before_ord?: number; find?: string; limit?: number },
  ) => {
    const qs = new URLSearchParams();
    if (opts?.page !== undefined) qs.set("page", String(opts.page));
    if (opts?.from_ord !== undefined) qs.set("from_ord", String(opts.from_ord));
    if (opts?.before_ord !== undefined) qs.set("before_ord", String(opts.before_ord));
    if (opts?.find) qs.set("find", opts.find);
    if (opts?.limit !== undefined) qs.set("limit", String(opts.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return req<FileTextWindow>(
      "GET",
      `/api/spaces/${encodeURIComponent(spaceId)}/files/${encodeURIComponent(artifactId)}/text${suffix}`,
    );
  },

  readFileAgain: (spaceId: string, artifactId: string) =>
    req<{ state: FileTextState; error: string; notice: string }>(
      "POST",
      `/api/spaces/${encodeURIComponent(spaceId)}/files/${encodeURIComponent(artifactId)}/read-again`,
    ),
};

/** Compute `sha256:<hex>` for a browser File so duplicates already in the room are skipped before uploading. */
export async function sha256File(file: File): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;
  // Avoid hashing huge >80 MB files in browser memory; server still enforces skip_known while streaming.
  if (file.size > 80 * 1024 * 1024) return null;
  try {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buf);
    const bytes = new Uint8Array(digest);
    let hex = "";
    for (let i = 0; i < bytes.length; i++) hex += bytes[i]!.toString(16).padStart(2, "0");
    return `sha256:${hex}`;
  } catch {
    return null;
  }
}

/** Recursively expand dropped folders and files from a DragEvent's DataTransfer. */
export async function collectDroppedFiles(dt: DataTransfer): Promise<File[]> {
  const out: { file: File; path: string }[] = [];
  const items = Array.from(dt.items ?? []);
  const entries = items
    .map((it) => (it as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => Boolean(e));

  if (!entries.length) {
    return Array.from(dt.files ?? []);
  }

  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const f = await new Promise<File | null>((resolve) =>
        (entry as FileSystemFileEntry).file(
          (file) => resolve(file),
          () => resolve(null),
        ),
      );
      if (f && !f.name.startsWith("._") && f.name !== ".DS_Store") out.push({ file: f, path: entry.fullPath.slice(1) });
    } else if (entry.isDirectory) {
      if (entry.name === "__MACOSX") return;
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((resolve) =>
          reader.readEntries(
            (res) => resolve(res),
            () => resolve([]),
          ),
        );
        if (!batch.length) break;
        for (const child of batch) await walk(child);
      }
    }
  };

  for (const entry of entries) await walk(entry);
  return withFolderNames(out);
}

/** Files that share a name also get their folder, so they can be told apart: "Credit Agreement (Folder A).pdf". */
export function withFolderNames(files: { file: File; path: string }[]): File[] {
  const groups = new Map<string, number[]>();
  files.forEach(({ file }, i) => {
    const key = file.name.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const out = files.map((f) => f.file);
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const folders = group.map((i) => files[i]!.path.split("/").slice(0, -1));
    const deepest = Math.max(...folders.map((f) => f.length));
    let labels: string[] = [];
    for (let depth = 1; depth <= Math.max(1, deepest); depth++) {
      labels = folders.map((f) => f.slice(-depth).join(" - "));
      if (new Set(labels.map((l) => l.toLowerCase())).size === group.length) break;
    }
    group.forEach((i, n) => {
      const { file } = files[i]!;
      if (!labels[n]) return;
      const dot = file.name.lastIndexOf(".");
      const [stem, ext] = dot > 0 ? [file.name.slice(0, dot), file.name.slice(dot)] : [file.name, ""];
      out[i] = new File([file], `${stem} (${labels[n]})${ext}`, { type: file.type, lastModified: file.lastModified });
    });
  }
  return out;
}
