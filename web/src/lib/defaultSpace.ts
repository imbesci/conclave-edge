import type { Space } from "./api";

/** Where new work goes when nobody picked a room: your own space, so nothing lands in front of others by accident. */
export function defaultSpaceId(spaces: Space[]): string {
  const open = spaces.filter((s) => s.member && !s.archived_at);
  return (open.find((s) => s.kind === "personal") ?? open[0])?.space_id ?? "";
}
