const W3C_RE = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i;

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
