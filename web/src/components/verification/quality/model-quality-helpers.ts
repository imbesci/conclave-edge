export function pct(part: number, whole: number): number | null {
  if (!whole || whole <= 0) return null;
  return Math.round((part / whole) * 100);
}

export function fmtSeconds(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  return `${(ms / 1000).toFixed(1)}s`;
}

export function fmtTokens(tokens: number | null): string {
  if (tokens == null || !Number.isFinite(tokens)) return "—";
  return tokens.toLocaleString();
}

export function displayModelName(model: string): string {
  if (!model) return "Default / unrecorded";
  return model;
}
