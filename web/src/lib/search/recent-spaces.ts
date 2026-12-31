const RECENT_PREFIX = "conclave.recentSpaces.";

export function loadRecentSpaceIds(principalId: string): string[] {
  if (!principalId) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(`${RECENT_PREFIX}${principalId}`) || "null");
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, 8)
      : [];
  } catch {
    return [];
  }
}

export function recordRecentSpace(principalId: string, spaceId: string): string[] {
  if (!principalId || !spaceId) return [];
  const next = [spaceId, ...loadRecentSpaceIds(principalId).filter((id) => id !== spaceId)].slice(0, 8);
  try {
    localStorage.setItem(`${RECENT_PREFIX}${principalId}`, JSON.stringify(next));
  } catch {}
  return next;
}
