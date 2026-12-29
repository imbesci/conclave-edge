/** Data rooms, bulk uploads, saved question sets, and review grids API client. */

import { enc, exportExcelFile, qs, req, reqForm, type EvidenceRef, type ExcelExportResult } from "./api";

export type AnswerType = "text" | "number" | "date" | "yes_no" | "choice" | "list";
export type FlagRuleWhen = "above" | "below" | "before" | "after" | "is" | "is_not" | "contains" | "not_stated";
export type FileTextState = "waiting" | "reading" | "ready" | "no_text" | "failed";
export type FlagRule = { when: FlagRuleWhen; value: string; note: string };
export type GridQuestion = {
  title: string; question: string; answer_type: AnswerType; unit: string;
  options: string[]; guidance: string; flag_rule: FlagRule | null;
};
export type GridColumn = GridQuestion & { column_id: string };
export type QuestionSet = {
  set_id: string; name: string; description: string; questions: GridQuestion[];
  space_id: string | null; space_name: string | null; owner_name: string | null;
  mine: boolean; starter: boolean; updated_at?: string;
};
export type GridProgress = {
  files: number; files_done: number; files_failed: number; open: number; answered: number; flagged: number;
};
export type GridSummary = GridProgress & {
  grid_id: string; title: string; space_id: string; space_name: string;
  space_kind: "personal" | "private" | "division"; created_by: string;
  created_by_name: string; created_at: string; updated_at: string;
};
export type GridDetail = {
  grid_id: string; space_id: string; space_name: string; space_kind: "personal" | "private" | "division";
  title: string; created_by: string; created_at: string; updated_at: string; columns: GridColumn[];
  progress: GridProgress; archived?: boolean; can_delete: boolean; can_edit: boolean; can_ask: boolean;
  can_save_export?: boolean; export_save_reason?: string; notice: string;
  agent_made_for?: string | null; // whom an agent set it up for
  limits: { files: number; questions: number };
};
export type GridCellBrief = {
  state: "queued" | "running" | "answered" | "failed" | "cancelled";
  text?: string; stated?: boolean; value?: unknown; confidence?: "high" | "medium" | "low";
  checked_by_person?: "correction" | "confirmation"; check_failed?: boolean; where?: string;
  flag?: "" | "rule" | "agent" | "check"; flag_reason?: string; error?: string;
};
export type GridRow = {
  row_id: string; position: number; artifact_id: string; name: string; kind: string;
  page_count: number | null; text_state: FileTextState; text_error?: string;
  notice?: string; pages_read?: number; cells: Record<string, GridCellBrief>;
};
export type GridRowsPage = {
  cursor: string; rows: GridRow[]; progress: GridProgress; rows_key: string; columns_key: string;
};
export type GridEvidenceItem = EvidenceRef & { missing?: boolean };
export type GridAnswerRecord = {
  answer_id: string; attempt: number; kind: "agent" | "correction" | "confirmation" | "withdrawal";
  question: string; stated: boolean; value: unknown; display: string;
  confidence: "high" | "medium" | "low" | null; reasons: string[]; evidence: GridEvidenceItem[];
  agent_flag: string; check_flag: string; created_by: string; created_by_name: string;
  reason: string; created_at: string;
};
export type GridCellDetail = {
  row: { row_id: string; artifact_id: string; name: string; kind: string; page_count: number | null };
  file: { state: FileTextState; error: string; notice: string; sections: number; pages_read: number };
  column: GridColumn; state: GridCellBrief["state"]; error: string;
  flag: "" | "rule" | "agent" | "check"; flag_reason: string;
  answer: GridAnswerRecord | null; agent_answer: GridAnswerRecord | null; history: GridAnswerRecord[];
};
export type RoomFileItem = {
  artifact_id: string; name: string; kind: string; size_bytes: number | null; page_count: number | null;
  uploaded_by: string | null; created_at: string; version: number; text_state: FileTextState;
  error: string; notice: string; pages_read: number;
};
export type RoomFilesPage = {
  files: RoomFileItem[]; counts: Partial<Record<FileTextState, number>>; total: number;
};
export type FileTextChunk = { chunk_id: string; page: number | null; ord: number; heading: string; text: string };
export type FileTextWindow = {
  artifact_id: string; name: string; kind: string; page_count: number | null;
  last_page_with_text: number | null; state: FileTextState; error: string; notice: string;
  sections: number; pages_read: number; chunks: FileTextChunk[]; has_before: boolean; has_after: boolean;
  matches: { ord: number; page: number | null; heading: string }[];
};
export type BgUploadResponse = {
  artifact_id: string; name: string; space_id: string; already_here?: boolean;
  text_state?: FileTextState; notice?: string;
};
export type ZipUploadResult = {
  uploaded: BgUploadResponse[]; already_here: BgUploadResponse[]; skipped: { name: string; reason: string }[];
};

const NOT_STATED = { value: "not_stated" as const, label: "Not stated", needsValue: false };
const CONTAINS = { value: "contains" as const, label: "Contains", needsValue: true };
export const RULES_BY_TYPE: Record<AnswerType, { value: FlagRuleWhen; label: string; needsValue: boolean }[]> = {
  number: [{ value: "above", label: "Above", needsValue: true }, { value: "below", label: "Below", needsValue: true }, NOT_STATED],
  date: [{ value: "before", label: "Before", needsValue: true }, { value: "after", label: "After", needsValue: true }, NOT_STATED],
  yes_no: [{ value: "is", label: "Answer is", needsValue: true }, NOT_STATED],
  choice: [{ value: "is", label: "Answer is", needsValue: true }, { value: "is_not", label: "Answer is not", needsValue: true }, NOT_STATED],
  text: [CONTAINS, NOT_STATED],
  list: [CONTAINS, NOT_STATED],
};
export const ANSWER_TYPE_LABELS: Record<AnswerType, string> = {
  text: "Text", number: "Number", date: "Date", yes_no: "Yes / No", choice: "Choice", list: "List",
};
export const ALLOWED_UPLOAD_EXTS = new Set([".pdf", ".xlsx", ".docx", ".pptx", ".potx", ".csv", ".md", ".txt", ".json"]);

type QuestionSetBody = { name: string; description: string; questions: GridQuestion[]; space_id: string | null };
type UploadOpts = { skipKnown?: boolean; postMessage?: boolean; signal?: AbortSignal };

export const gridsApi = {
  listGrids: (spaceId?: string, limit = 60) =>
    req<GridSummary[]>("GET", `/api/grids${qs({ limit, space_id: spaceId })}`),
  createGrid: (spaceId: string, body: { title: string; questions: GridQuestion[]; from_set_ids?: string[]; artifact_ids?: string[] }) =>
    req<{ grid_id: string; space_id: string; title: string; files_too_old: number }>("POST", `/api/spaces/${enc(spaceId)}/grids`, body),
  getGrid: (gridId: string) => req<GridDetail>("GET", `/api/grids/${enc(gridId)}`),
  renameGrid: (gridId: string, title: string) =>
    req<{ grid_id: string; title: string }>("PATCH", `/api/grids/${enc(gridId)}`, { title }),
  deleteGrid: (gridId: string) => req<{ deleted: boolean }>("DELETE", `/api/grids/${enc(gridId)}`),
  getRows: (gridId: string, opts?: { offset?: number; limit?: number; since?: string }) => {
    const sp = new URLSearchParams();
    if (opts?.offset !== undefined) sp.set("offset", String(opts.offset));
    if (opts?.limit !== undefined) sp.set("limit", String(opts.limit));
    if (opts?.since !== undefined) sp.set("since", opts.since);
    const s = sp.toString();
    return req<GridRowsPage>("GET", `/api/grids/${enc(gridId)}/rows${s ? `?${s}` : ""}`);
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
        return { cursor: first.cursor, rows: all, progress: page.progress, rows_key: page.rows_key, columns_key: page.columns_key };
      }
      offset += page.rows.length;
    }
    return first!;
  },
  addRows: (gridId: string, artifact_ids: string[]) =>
    req<{ added: number; already_there: number; files_too_old: number }>("POST", `/api/grids/${enc(gridId)}/rows`, { artifact_ids }),
  removeRow: (gridId: string, rowId: string) =>
    req<{ removed: boolean }>("DELETE", `/api/grids/${enc(gridId)}/rows/${enc(rowId)}`),
  addColumns: (gridId: string, questions: GridQuestion[], from_set_ids: string[] = []) =>
    req<{ column_ids: string[] }>("POST", `/api/grids/${enc(gridId)}/columns`, { questions, from_set_ids }),
  patchColumn: (gridId: string, columnId: string, question: GridQuestion) =>
    req<{ column: GridColumn; should_ask_again: boolean }>("PATCH", `/api/grids/${enc(gridId)}/columns/${enc(columnId)}`, { question }),
  removeColumn: (gridId: string, columnId: string) =>
    req<{ removed: boolean }>("DELETE", `/api/grids/${enc(gridId)}/columns/${enc(columnId)}`),
  orderColumns: (gridId: string, column_ids: string[]) =>
    req<{ ok: boolean }>("POST", `/api/grids/${enc(gridId)}/columns/order`, { column_ids }),
  askAgain: (
    gridId: string,
    body: { row_ids?: string[]; column_ids?: string[]; only?: "all" | "failed" | "flagged" | "not_stated"; replace_corrections?: boolean },
  ) => req<{ asked: number; corrected_kept: number }>("POST", `/api/grids/${enc(gridId)}/ask-again`, body),
  stopWork: (gridId: string, row_ids?: string[]) =>
    req<{ stopped: number }>("POST", `/api/grids/${enc(gridId)}/stop`, row_ids ? { row_ids } : {}),
  getCell: (gridId: string, rowId: string, columnId: string) =>
    req<GridCellDetail>("GET", `/api/grids/${enc(gridId)}/cells/${enc(rowId)}/${enc(columnId)}`),
  changeCell: (
    gridId: string,
    rowId: string,
    columnId: string,
    body: {
      action: "correct" | "confirm" | "withdraw"; stated?: boolean; value?: string | string[]; reason?: string;
      /** The answer and the agent's answer the person was looking at, so nothing newer is confirmed in their name. */
      answer_id?: string; agent_answer_id?: string;
      /** The words in the file a correction was taken from. */
      source?: { quote: string; page: number | null };
    },
  ) => req<{ rows: GridRow[] }>("POST", `/api/grids/${enc(gridId)}/cells/${enc(rowId)}/${enc(columnId)}`, body),
  exportExcel: (gridId: string, save = true): Promise<ExcelExportResult> =>
    exportExcelFile(`/api/grids/${enc(gridId)}/export?save=${save ? "true" : "false"}`, "review-grid.xlsx"),

  // Question sets
  listQuestionSets: () => req<QuestionSet[]>("GET", "/api/question-sets"),
  createQuestionSet: (body: QuestionSetBody) => req<QuestionSet>("POST", "/api/question-sets", body),
  updateQuestionSet: (setId: string, body: QuestionSetBody) =>
    req<QuestionSet>("PUT", `/api/question-sets/${enc(setId)}`, body),
  deleteQuestionSet: (setId: string) => req<{ deleted: boolean }>("DELETE", `/api/question-sets/${enc(setId)}`),

  // Room files & windowed extracted text
  listRoomFiles: (spaceId: string, opts?: { q?: string; state?: string; usable?: boolean; limit?: number; offset?: number }) =>
    req<RoomFilesPage>(
      "GET",
      `/api/spaces/${enc(spaceId)}/files${qs({
        q: opts?.q, state: opts?.state, usable: opts?.usable || undefined, limit: opts?.limit, offset: opts?.offset,
      })}`,
    ),
  knownFiles: (spaceId: string, sha256s: string[]) =>
    req<{ known: { sha256: string; artifact_id: string; name: string }[] }>("POST", `/api/spaces/${enc(spaceId)}/files/known`, { sha256s }),
  uploadFileBackground(spaceId: string, file: File, opts?: UploadOpts): Promise<BgUploadResponse> {
    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("post_message", String(opts?.postMessage ?? false));
    fd.append("skip_known", String(opts?.skipKnown ?? true));
    fd.append("background", "true");
    return reqForm<BgUploadResponse>(`/api/spaces/${enc(spaceId)}/files`, fd, opts?.signal);
  },
  uploadZip(spaceId: string, file: File, opts?: UploadOpts): Promise<ZipUploadResult> {
    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("skip_known", String(opts?.skipKnown ?? true));
    fd.append("post_message", String(opts?.postMessage ?? false));
    return reqForm<ZipUploadResult>(`/api/spaces/${enc(spaceId)}/files/zip`, fd, opts?.signal);
  },
  readFileText: (
    spaceId: string,
    artifactId: string,
    opts?: { page?: number; from_ord?: number; before_ord?: number; find?: string; limit?: number },
  ) => req<FileTextWindow>("GET", `/api/spaces/${enc(spaceId)}/files/${enc(artifactId)}/text${qs(opts)}`),
  readFileAgain: (spaceId: string, artifactId: string) =>
    req<{ state: FileTextState; error: string; notice: string }>("POST", `/api/spaces/${enc(spaceId)}/files/${enc(artifactId)}/read-again`),
};

/** Compute `sha256:<hex>` for a browser File so duplicates already in the room are skipped before uploading. */
export async function sha256File(file: File): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle || file.size > 80 * 1024 * 1024) return null;
  try {
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
    let hex = "";
    for (let i = 0; i < bytes.length; i++) hex += bytes[i]!.toString(16).padStart(2, "0");
    return `sha256:${hex}`;
  } catch { return null; }
}

/** Recursively expand dropped folders and files from a DragEvent's DataTransfer. */
export async function collectDroppedFiles(dt: DataTransfer): Promise<File[]> {
  const out: { file: File; path: string }[] = [];
  const entries = Array.from(dt.items ?? [])
    .map((it) => (it as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => Boolean(e));
  if (!entries.length) return Array.from(dt.files ?? []);

  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const f = await new Promise<File | null>((res) =>
        (entry as FileSystemFileEntry).file(res, () => res(null)),
      );
      if (f && !f.name.startsWith("._") && f.name !== ".DS_Store") out.push({ file: f, path: entry.fullPath.slice(1) });
    } else if (entry.isDirectory && entry.name !== "__MACOSX") {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((res) => reader.readEntries(res, () => res([])));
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
