import { observeServerTime } from "@/lib/http/server-clock";
import { authHeaders } from "@/lib/http/session";
import { extractTraceId } from "@/lib/interface/telemetry";

export const enc = encodeURIComponent;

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
  } catch {}
  return new ApiError(r.status, message, rawDetail, traceId);
}

export async function req<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers = authHeaders();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!r.headers?.get("age")) observeServerTime(r.headers?.get("date"), Date.now(), { exact: false });
  if (!r.ok) throw await parseApiError(r);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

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
