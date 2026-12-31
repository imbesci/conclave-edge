import type { Space } from "../api";

export function defaultSpaceId(spaces: Space[]): string {
  const open = spaces.filter((s) => s.member && !s.archived_at);
  return (open.find((s) => s.kind === "personal") ?? open[0])?.space_id ?? "";
}
