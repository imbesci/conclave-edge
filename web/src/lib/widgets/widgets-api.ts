import { enc, req } from "../http/request";
import type { ShareTarget } from "@/lib/pages/pages-api";
import type {
  Board,
  WidgetSpec,
  Row,
  WidgetSources,
  WidgetOrigin,
  OriginDraft,
  WidgetDraft,
  WidgetShare,
  BoardTab,
  TeamBoard,
  BoardAsk,
} from "@/lib/widgets/widget-types";

export const boardLink = (boardId: string) => `${window.location.origin}/board/${enc(boardId)}`;
export const shareLink = (shareId: string) => `${window.location.origin}/board#${enc(shareId)}`;

export const widgetsApi = {
  board: () => req<Board>("GET", "/api/board"),
  refresh: (what: { widget_ids?: string[]; force?: boolean } = {}) =>
    req<Board>("POST", "/api/board/refresh", what),
  preview: (spec: WidgetSpec) =>
    req<{ rows: Row[] | null; error: string | null }>("POST", "/api/board/preview", { spec }),
  sources: () => req<WidgetSources>("GET", "/api/widget-sources"),
  drafts: (from: WidgetOrigin) => req<{ drafts: OriginDraft[] }>("POST", "/api/widget-drafts", from),
  add: (draft: WidgetDraft) => req<{ widget_id: string }>("POST", "/api/widgets", draft),
  change: (id: string, patch: Partial<WidgetDraft>) =>
    req<{ widget_id: string }>("PATCH", `/api/widgets/${enc(id)}`, patch),
  remove: (id: string) => req<{ ok: boolean }>("DELETE", `/api/widgets/${enc(id)}`),
  order: (widget_ids: string[]) => req<{ ok: boolean }>("PUT", "/api/board/order", { widget_ids }),
  shares: (id: string) => req<WidgetShare[]>("GET", `/api/widgets/${enc(id)}/shares`),
  share: (id: string, body: { kind: "layout" | "connected"; targets: string[]; reason: string }) =>
    req<WidgetShare>("POST", `/api/widgets/${enc(id)}/shares`, body),
  sharedWithMe: (shareId?: string) =>
    req<WidgetShare[]>("GET", `/api/widget-shares${shareId ? `?share_id=${enc(shareId)}` : ""}`),
  shareTargets: () => req<{ targets: ShareTarget[] }>("GET", "/api/widget-shares/targets"),
  toCheck: () => req<WidgetShare[]>("GET", "/api/widget-shares/to-check"),
  addShared: (shareId: string) =>
    req<{ widget_id: string }>("POST", `/api/widget-shares/${enc(shareId)}/add`),
  decide: (shareId: string, body: { allow: boolean; reviewed_sha256: string; reason: string }) =>
    req<WidgetShare>("POST", `/api/widget-shares/${enc(shareId)}/decide`, body),
  endShare: (shareId: string) => req<WidgetShare>("POST", `/api/widget-shares/${enc(shareId)}/end`),
  boards: () => req<BoardTab[]>("GET", "/api/boards"),
  teamBoard: (id: string) => req<TeamBoard>("GET", `/api/boards/${enc(id)}`),
  refreshTeamBoard: (id: string, what: { widget_ids: string[]; force?: boolean }) =>
    req<TeamBoard>("POST", `/api/boards/${enc(id)}/refresh`, what),
  askBoard: (body: BoardAsk, id?: string) =>
    req<WidgetShare>("POST", id ? `/api/boards/${enc(id)}` : "/api/boards", body),
  keepFromBoard: (id: string, widgetId: string) =>
    req<{ widget_id: string }>("POST", `/api/boards/${enc(id)}/widgets/${enc(widgetId)}/add`),
};
