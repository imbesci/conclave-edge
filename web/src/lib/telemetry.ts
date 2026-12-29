/**
 * Browser-side authoritative server trace-ID extractor.
 *
 * The edge API mints an authoritative server-side W3C / X-Ray-compatible trace ID for every request
 * and returns it in `X-Trace-Id` and `traceparent` response headers. The browser reads these headers
 * to attach the exact trace ID to API errors without creating unexported phantom browser parent spans.
 */

const W3C_RE = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i;

/** Extract a 32-hex authoritative trace ID from edge API response headers (`x-trace-id` or `traceparent`). */
export function extractTraceId(headers?: Headers | null): string | undefined {
  const direct = headers?.get("x-trace-id")?.trim().toLowerCase();
  if (direct && /^[0-9a-f]{32}$/.test(direct) && !/^0+$/.test(direct)) return direct;
  const tp = headers?.get("traceparent")?.trim().toLowerCase();
  if (tp) {
    const m = W3C_RE.exec(tp);
    if (m && !/^0+$/.test(m[1])) return m[1];
  }
  return undefined;
}
