import type { Person } from "@/lib/api";

export const AVATAR_CLASSES = ["av-violet", "av-emerald", "av-amber", "av-blue", "av-rose"];

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function avatarClassFor(pid: string): string {
  const n =
    [...pid].reduce((a, c, i) => (a * 31 + c.charCodeAt(0) * (i + 1)) % 9973, 7) % AVATAR_CLASSES.length;
  return `av ${AVATAR_CLASSES[n]!}`;
}

export const nameOf = (people: Person[], id: string): string =>
  people.find((p) => p.principal_id === id)?.display_name ?? id;
