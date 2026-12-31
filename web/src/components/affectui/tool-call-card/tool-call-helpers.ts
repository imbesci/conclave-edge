export function formatMs(ms?: number | null, live = false): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "";
  if (!live && ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  if (ms < 60000) return `${(Math.floor(ms / 100) / 10).toFixed(1)}s`;
  const s = Math.floor(ms / 1000);
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(s / 3600);
  return h < 24
    ? `${h}h ${String(Math.floor(s / 60) % 60).padStart(2, "0")}m`
    : `${Math.floor(h / 24)}d ${h % 24}h`;
}
