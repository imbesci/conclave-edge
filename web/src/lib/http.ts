/** Shared HTTP, auth, multipart upload, download, query-string, cache-epoch, and WebSocket helpers. */

import { extractTraceId } from "./telemetry";

const USER_KEY = "conclave.user";
const BEARER_KEY = "conclave.bearer";
const GRAPH_TOKEN_KEY = "conclave.graphToken";

let cacheEpoch = 0;
const cacheClearers = new Set<() => void>();

export function getCacheEpoch(): number {
  return cacheEpoch;
}

/** Register a module cache clearer to run whenever client caches are cleared. */
export function onClearClientCaches(clear: () => void): void {
  cacheClearers.add(clear);
}

export function clearClientCaches(): void {
  cacheEpoch++;
  serverClock = undefined;
  for (const clear of cacheClearers) clear();
}

let serverClock: { offsetMs: number; exact: boolean } | undefined;

/**
 * Take note of what time the server says it is. Small differences are only the way the answer took, so they don't move
 * what is known. A `Date` header isn't `exact`: it has whole seconds. Returns the offset as it is known now.
 */
export function observeServerTime(
  said: string | null | undefined,
  clientNowMs = Date.now(),
  { exact = true }: { exact?: boolean } = {},
): number | undefined {
  const serverMs = said ? Date.parse(said) : NaN;
  if (!Number.isFinite(serverMs)) return serverClock?.offsetMs;
  const offsetMs = serverMs + (exact ? 0 : 500) - clientNowMs;
  const isBetter = exact && !serverClock?.exact;
  if (!serverClock || isBetter || Math.abs(offsetMs - serverClock.offsetMs) > (exact ? 250 : 1500)) {
    serverClock = { offsetMs, exact };
  }
  return serverClock.offsetMs;
}

/** How far the server's clock is ahead of this computer's (less than 0 if behind), or undefined before it has said. */
export const getServerClockOffsetMs = (): number | undefined => serverClock?.offsetMs;

const sessionGet = (key: string) => {
  try { return sessionStorage.getItem(key); } catch { return null; }
};
const sessionSet = (key: string, val: string | null) => {
  try {
    const clean = val?.trim() || null;
    if (clean) sessionStorage.setItem(key, clean);
    else sessionStorage.removeItem(key);
  } catch { /* ignore storage errors */ }
};

export const signedInAs = () => localStorage.getItem(USER_KEY);
export const signInAs = (who: string | null) => {
  clearClientCaches();
  if (who) localStorage.setItem(USER_KEY, who);
  else localStorage.removeItem(USER_KEY);
};
export const bearerToken = () => sessionGet(BEARER_KEY);
export const setBearerToken = (tok: string | null) => { clearClientCaches(); sessionSet(BEARER_KEY, tok); };
export const graphToken = () => sessionGet(GRAPH_TOKEN_KEY);
export const setGraphToken = (tok: string | null) => sessionSet(GRAPH_TOKEN_KEY, tok);

export function wsAuthProtocols(): string[] | null {
  const tok = bearerToken();
  if (!tok) return null;
  const gtok = graphToken();
  return gtok ? ["conclave-v1", `conclave-bearer.${tok}`, `conclave-graph.${gtok}`] : ["conclave-v1", `conclave-bearer.${tok}`];
}

export function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const tok = bearerToken();
  if (tok) {
    headers["Authorization"] = `Bearer ${tok}`;
    const gtok = graphToken();
    if (gtok) headers["X-MS-Token-AAD-Access-Token"] = gtok;
    return headers;
  }
  const who = signedInAs();
  if (who) headers["X-Conclave-User"] = who;
  return headers;
}

export const enc = encodeURIComponent;

/** Build a query string ("?a=1&b=2" or "") omitting null, undefined, and empty-string values. */
export function qs(params?: Record<string, string | number | boolean | null | undefined>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export class ApiError extends Error {
  status: number;
  detail: any;
  traceId?: string;
  constructor(status: number, message: string, detail?: any, traceId?: string) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.traceId = traceId;
  }
}

export async function parseApiError(r: Response): Promise<ApiError> {
  const traceId = extractTraceId(r.headers);
  let message = r.statusText || "Request failed";
  let rawDetail: any;
  try {
    const d = await r.json();
    rawDetail = d.detail;
    if (typeof d.detail === "string") message = d.detail;
    else if (Array.isArray(d.detail)) {
      message = d.detail
        .map((x: { loc?: unknown[]; msg?: string }) => `${x.loc?.at(-1) ?? "Input"}: ${x.msg ?? "not valid"}`)
        .join(". ");
    } else if (d.detail !== undefined) {
      message = d.detail?.reason ?? JSON.stringify(d.detail);
    }
  } catch { /* keep statusText */ }
  return new ApiError(r.status, message, rawDetail, traceId);
}

/** One JSON call to the edge API with sign-in and error handling. */
export async function req<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers = authHeaders();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  // One from a cache on the way says when it was made, not what time it is.
  if (!r.headers?.get("age")) observeServerTime(r.headers?.get("date"), Date.now(), { exact: false });
  if (!r.ok) throw await parseApiError(r);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

/** Multipart POST upload to the edge API with sign-in and ApiError parsing. */
export async function reqForm<T>(
  path: string,
  formData: FormData,
  signal?: AbortSignal,
  method: "POST" | "PATCH" = "POST",
): Promise<T> {
  const headers = authHeaders();
  const r = await fetch(path, { method, headers, body: formData, signal });
  if (!r.ok) throw await parseApiError(r);
  return (await r.json()) as T;
}

export function downloadBlob(blob: Blob, filename: string, revokeMs = 10_000): void {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), revokeMs);
}

export type ExcelExportResult = {
  filename: string;
  saved: boolean;
  savedArtifactId: string | null;
  saveReason: string;
};

/** POST an Excel export endpoint, parse Conclave save headers, and trigger browser download. */
export async function exportExcelFile(path: string, defaultFilename: string, body?: unknown): Promise<ExcelExportResult> {
  const headers = authHeaders();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(path, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw await parseApiError(r);
  const filename = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? defaultFilename;
  const savedArtifactId = r.headers.get("x-conclave-artifact-id");
  const saved = r.headers.get("x-conclave-saved") === "true" || Boolean(savedArtifactId);
  const saveReason = r.headers.get("x-conclave-save-reason") ?? "";
  downloadBlob(await r.blob(), filename);
  return { filename, saved, savedArtifactId, saveReason };
}

export type WsStreamHandlers = {
  onBeforeOpen?: (retrying: boolean) => void;
  onOpen?: (reconnected: boolean) => void;
  onMessage: (data: any) => void;
  /** Return true to stop retrying (terminal close codes). */
  onClose?: (code: number) => boolean | void;
  retryMs?: number;
  backoffFactor?: number;
  maxRetryMs?: number;
  pingOnResume?: boolean;
};

export type WsStreamHandle = {
  close: () => void;
  reconnect: () => void;
  send: (payload: unknown) => boolean;
  isConnected?: () => boolean;
};

/** Shared reconnecting WebSocket engine with auth subprotocols / dev `?as=`, backoff, and resume ping-pong. */
export function openWsStream(pathOrGetter: string | (() => string), h: WsStreamHandlers): WsStreamHandle {
  const baseRetry = h.retryMs ?? 2000;
  const factor = h.backoffFactor ?? 1;
  const maxRetry = h.maxRetryMs ?? baseRetry;
  let ws: WebSocket | undefined;
  let stopped = false;
  let retry: number | undefined;
  let unanswered: number | undefined;
  let openedOnce = false;
  let backoffMs = baseRetry;

  const send = (payload: unknown): boolean => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try { ws.send(JSON.stringify(payload)); return true; } catch { return false; }
  };

  const open = () => {
    window.clearTimeout(retry);
    window.clearTimeout(unanswered);
    retry = unanswered = undefined;
    h.onBeforeOpen?.(backoffMs > baseRetry);
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const path = typeof pathOrGetter === "function" ? pathOrGetter() : pathOrGetter;
    const wsProtos = wsAuthProtocols();
    const who = wsProtos ? null : signedInAs();
    const qsPart = who ? `${path.includes("?") ? "&" : "?"}as=${enc(who)}` : "";
    const url = `${proto}://${location.host}${path}${qsPart}`;
    const sock = wsProtos ? new WebSocket(url, wsProtos) : new WebSocket(url);
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;
      backoffMs = baseRetry;
      h.onOpen?.(openedOnce);
      openedOnce = true;
    };
    sock.onmessage = (e) => {
      if (ws !== sock) return;
      window.clearTimeout(unanswered);
      unanswered = undefined;
      try {
        const parsed = JSON.parse(e.data);
        if (h.pingOnResume && parsed?.pong) return;
        h.onMessage(parsed);
      } catch { /* ignore malformed ws frame */ }
    };
    sock.onclose = (e) => {
      if (ws !== sock) return;
      ws = undefined;
      if (stopped) return;
      if (h.onClose?.(e.code)) return;
      const wait = backoffMs;
      backoffMs = Math.min(backoffMs * factor, maxRetry);
      retry = window.setTimeout(open, wait);
    };
  };

  open();

  const back = () => {
    if (stopped || document.visibilityState !== "visible") return;
    if (retry !== undefined) return open();
    if (!ws || ws.readyState !== WebSocket.OPEN || unanswered !== undefined) return;
    if (!send({ type: "ping" })) return open();
    unanswered = window.setTimeout(() => {
      const dead = ws;
      open();
      dead?.close();
    }, 2500);
  };
  if (h.pingOnResume) {
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
  }

  return {
    send,
    isConnected: () => Boolean(ws && ws.readyState === WebSocket.OPEN),
    close() {
      stopped = true;
      if (h.pingOnResume) {
        document.removeEventListener("visibilitychange", back);
        window.removeEventListener("online", back);
      }
      window.clearTimeout(retry);
      window.clearTimeout(unanswered);
      try { ws?.close(); } catch { /* ignore */ }
      ws = undefined;
    },
    reconnect() {
      if (stopped) return;
      window.clearTimeout(retry);
      const prev = ws;
      ws = undefined;
      try { prev?.close(); } catch { /* ignore */ }
      open();
    },
  };
}
