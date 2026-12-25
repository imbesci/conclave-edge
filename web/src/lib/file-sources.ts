import { req } from "./api";

export type FileSource = {
  source_id: string;
  kind: "microsoft" | "folder";
  name: string;
  /** Signed in, or no sign-in needed. */
  connected: boolean;
  account: string;
};
export type SourceItem = {
  at: string;
  name: string;
  folder: boolean;
  size: number | null;
  changed: string | null;
  where: string;
  /** Why it can't be brought in, or "". */
  problem: string;
};
export type AdminFileSource = {
  source_id: string;
  kind: "microsoft" | "folder";
  name: string;
  settings: { tenant_id?: string; client_id?: string; path?: string };
  allowed_groups: string[];
  enabled: boolean;
  has_secret: boolean;
  people: number;
  problem: string;
};
export type AdminFileSources = {
  sources: AdminFileSource[];
  groups: { group_id: string; display_name: string }[];
  redirect_uri: string;
  folders_allowed: boolean;
};
export type FileSourceForm = {
  kind: "microsoft" | "folder";
  name: string;
  tenant_id: string;
  client_id: string;
  client_secret: string | null;
  path: string;
  allowed_groups: string[];
  enabled: boolean;
};
export type BroughtIn = { artifact_id: string; name: string; already_here?: boolean };

const id = encodeURIComponent;

export const sourcesApi = {
  mine: () => req<FileSource[]>("GET", "/api/file-sources"),
  items: (sourceId: string, at: string, q = "", more = "", signal?: AbortSignal) =>
    req<{ items: SourceItem[]; more: string | null }>(
      "GET",
      `/api/file-sources/${id(sourceId)}/items?${new URLSearchParams({ at, q, more })}`,
      undefined,
      signal,
    ),
  connect: (sourceId: string) => req<{ url: string }>("POST", `/api/file-sources/${id(sourceId)}/connect`),
  finish: (state: string, code: string) =>
    req<{ source_id: string; name: string }>("POST", "/api/file-sources/finish", { state, code }),
  disconnect: (sourceId: string) => req("DELETE", `/api/file-sources/${id(sourceId)}/connection`),
  bringIn: (spaceId: string, sourceId: string, at: string, how: { post_message: boolean; skip_known: boolean; background: boolean }) =>
    req<BroughtIn>("POST", `/api/spaces/${id(spaceId)}/files/from-source`, { source_id: sourceId, at, ...how }),
  admin: () => req<AdminFileSources>("GET", "/api/admin/file-sources"),
  add: (form: FileSourceForm) => req<{ source_id: string }>("POST", "/api/admin/file-sources", form),
  save: (sourceId: string, form: FileSourceForm) => req("PUT", `/api/admin/file-sources/${id(sourceId)}`, form),
  remove: (sourceId: string) => req("DELETE", `/api/admin/file-sources/${id(sourceId)}`),
};

const CHANNEL = "conclave-file-sign-in";

/** The name of the small window people sign in to Microsoft in. */
export const SIGN_IN_WINDOW = "conclave-sign-in";

/** Tells the window the sign-in was started from that it is done. */
export function announceSignIn(sourceId: string): void {
  const c = new BroadcastChannel(CHANNEL);
  c.postMessage(sourceId);
  c.close();
}

export function onSignIn(done: (sourceId: string) => void): () => void {
  const c = new BroadcastChannel(CHANNEL);
  c.onmessage = (e) => done(String(e.data));
  return () => c.close();
}
