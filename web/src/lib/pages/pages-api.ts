import { enc, qs, req } from "../api";

export type ShareStatus = "pending" | "approved" | "declined" | "cancelled" | "expired" | "revoked";
export type PageShare = {
  share_id: string;
  page_id: string;
  version: number;
  content_sha256: string;
  reason: string;
  requested_by: string;
  requested_by_name: string;
  status: ShareStatus;
  decision_reason: string;
  decided_by: string | null;
  decided_by_name: string;
  decided_at: string | null;
  created_at: string;
  ttl_hours: number;
  targets: ShareTarget[];
  can_decide?: boolean;
  title?: string;
};
export type ShareTarget = { target: string; kind: "firm" | "user" | "group" | "division"; name: string };
export type PageInfo = {
  page_id: string;
  title: string;
  description: string;
  version: number;
  content_sha256: string;
  updated_at: string;
  owner_id: string;
  owner_name: string;
  is_owner: boolean;
  archived: boolean;
  audience: "session" | "owner";
  via: "owner" | "session" | "shared" | "review";
  space_id?: string;
  space_name?: string;
  space_kind?: "personal" | "private" | "division";
  current_version?: number;
  versions?: { version: number; title: string; note: string; created_at: string }[];
  shares?: PageShare[];
  never_widens?: boolean;
  opened_by?: { principal_id: string; display_name: string; last_seen_at: string; opens: number }[];
  review?: PageShare;
  saves?: boolean;
  store?: boolean;
  frozen?: boolean;
  share_state?: "" | "pending" | "approved";
};

export type PageItems = {
  rev: number;
  me: { id: string; name: string };
  items: { key: string; value: unknown; mine: boolean; by: string; by_name: string; at: string }[] | null;
};

export const pageLink = (pageId: string) => `${window.location.origin}/a/${enc(pageId)}`;

export function audienceWords(page: PageInfo): string {
  if (page.audience === "owner" || page.space_kind === "personal") return "Only you";
  return `People in ${page.space_name}`;
}

export const pagesApi = {
  list: () => req<PageInfo[]>("GET", "/api/pages"),
  get: (id: string, shareId?: string) =>
    req<PageInfo>("GET", `/api/pages/${enc(id)}${qs({ share_id: shareId })}`),
  open: async (id: string, at: { version?: number; share_id?: string }) => {
    const { ticket } = await req<{ ticket: string }>("POST", `/api/pages/${enc(id)}/open`, at);
    return `/page-content/${enc(ticket)}`;
  },
  items: (id: string, at: { since?: number; share_id?: string } = {}) =>
    req<PageItems>("GET", `/api/pages/${enc(id)}/items${qs(at)}`),
  saveItem: (id: string, item: { key: string; value: unknown; mine: boolean }) =>
    req<{ ok: boolean }>("POST", `/api/pages/${enc(id)}/items`, item),
  publish: (
    spaceId: string,
    body: {
      artifact_id: string;
      title: string;
      page_id?: string;
      audience?: "session" | "owner";
      note?: string;
    },
  ) =>
    req<{ page_id: string; version: number; title: string }>(
      "POST",
      `/api/spaces/${enc(spaceId)}/pages`,
      body,
    ),
  change: (id: string, body: { audience?: "session" | "owner"; archived?: boolean }) =>
    req<{ page_id: string }>("PATCH", `/api/pages/${enc(id)}`, body),
  teams: () => req<{ targets: ShareTarget[] }>("GET", "/api/pages/share-targets"),
  share: (id: string, body: { version: number; targets: string[]; reason: string }) =>
    req<PageShare>("POST", `/api/pages/${enc(id)}/shares`, body),
  toCheck: () => req<PageShare[]>("GET", "/api/page-shares"),
  decide: (shareId: string, body: { allow: boolean; reviewed_sha256: string; reason: string }) =>
    req<PageShare>("POST", `/api/page-shares/${enc(shareId)}/decide`, body),
  endShare: (shareId: string) => req<PageShare>("POST", `/api/page-shares/${enc(shareId)}/end`),
};
