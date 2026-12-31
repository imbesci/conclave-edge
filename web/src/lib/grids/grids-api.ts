import type {
  GridQuestion,
  GridSummary,
  GridDetail,
  GridRowsPage,
  GridRow,
  GridColumn,
  GridCellDetail,
  QuestionSet,
  RoomFilesPage,
  BgUploadResponse,
  ZipUploadResult,
  FileTextWindow,
  FileTextState,
} from "@/lib/grids/grid-types";
import { type ExcelExportResult, exportExcelFile } from "../http/downloads";
import { req, qs, enc, reqForm } from "../http/request";

type QuestionSetBody = {
  name: string;
  description: string;
  questions: GridQuestion[];
  space_id: string | null;
};
type UploadOpts = { skipKnown?: boolean; postMessage?: boolean; signal?: AbortSignal };

export const gridsApi = {
  listGrids: (spaceId?: string, limit = 60) =>
    req<GridSummary[]>("GET", `/api/grids${qs({ limit, space_id: spaceId })}`),
  createGrid: (
    spaceId: string,
    body: { title: string; questions: GridQuestion[]; from_set_ids?: string[]; artifact_ids?: string[] },
  ) =>
    req<{ grid_id: string; space_id: string; title: string; files_too_old: number }>(
      "POST",
      `/api/spaces/${enc(spaceId)}/grids`,
      body,
    ),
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
      `/api/grids/${enc(gridId)}/rows`,
      { artifact_ids },
    ),
  removeRow: (gridId: string, rowId: string) =>
    req<{ removed: boolean }>("DELETE", `/api/grids/${enc(gridId)}/rows/${enc(rowId)}`),
  addColumns: (gridId: string, questions: GridQuestion[], from_set_ids: string[] = []) =>
    req<{ column_ids: string[] }>("POST", `/api/grids/${enc(gridId)}/columns`, { questions, from_set_ids }),
  patchColumn: (gridId: string, columnId: string, question: GridQuestion) =>
    req<{ column: GridColumn; should_ask_again: boolean }>(
      "PATCH",
      `/api/grids/${enc(gridId)}/columns/${enc(columnId)}`,
      { question },
    ),
  removeColumn: (gridId: string, columnId: string) =>
    req<{ removed: boolean }>("DELETE", `/api/grids/${enc(gridId)}/columns/${enc(columnId)}`),
  orderColumns: (gridId: string, column_ids: string[]) =>
    req<{ ok: boolean }>("POST", `/api/grids/${enc(gridId)}/columns/order`, { column_ids }),
  askAgain: (
    gridId: string,
    body: {
      row_ids?: string[];
      column_ids?: string[];
      only?: "all" | "failed" | "flagged" | "not_stated";
      replace_corrections?: boolean;
    },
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
      action: "correct" | "confirm" | "withdraw";
      stated?: boolean;
      value?: string | string[];
      reason?: string;
      answer_id?: string;
      agent_answer_id?: string;
      source?: { quote: string; page: number | null };
    },
  ) =>
    req<{ rows: GridRow[] }>("POST", `/api/grids/${enc(gridId)}/cells/${enc(rowId)}/${enc(columnId)}`, body),
  exportExcel: (gridId: string, save = true): Promise<ExcelExportResult> =>
    exportExcelFile(`/api/grids/${enc(gridId)}/export?save=${save ? "true" : "false"}`, "review-grid.xlsx"),

  listQuestionSets: () => req<QuestionSet[]>("GET", "/api/question-sets"),
  createQuestionSet: (body: QuestionSetBody) => req<QuestionSet>("POST", "/api/question-sets", body),
  updateQuestionSet: (setId: string, body: QuestionSetBody) =>
    req<QuestionSet>("PUT", `/api/question-sets/${enc(setId)}`, body),
  deleteQuestionSet: (setId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/question-sets/${enc(setId)}`),

  listRoomFiles: (
    spaceId: string,
    opts?: { q?: string; state?: string; usable?: boolean; limit?: number; offset?: number },
  ) =>
    req<RoomFilesPage>(
      "GET",
      `/api/spaces/${enc(spaceId)}/files${qs({
        q: opts?.q,
        state: opts?.state,
        usable: opts?.usable || undefined,
        limit: opts?.limit,
        offset: opts?.offset,
      })}`,
    ),
  knownFiles: (spaceId: string, sha256s: string[]) =>
    req<{ known: { sha256: string; artifact_id: string; name: string }[] }>(
      "POST",
      `/api/spaces/${enc(spaceId)}/files/known`,
      { sha256s },
    ),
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
    req<{ state: FileTextState; error: string; notice: string }>(
      "POST",
      `/api/spaces/${enc(spaceId)}/files/${enc(artifactId)}/read-again`,
    ),
};
