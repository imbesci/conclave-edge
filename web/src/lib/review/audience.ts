import type { Person } from "@/lib/api";
import type { ReviewRole, AudienceMode } from "@/lib/review/review-types";

const AGENT_WORDS: Record<string, ReviewRole> = {
  agent: "lead",
  agents: "lead",
  assistant: "lead",
  lead: "lead",
  analyst: "analyst",
  researcher: "researcher",
  reviewer: "reviewer",
};
const CODE_STRIP_RE = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g;

export function previewAudience(
  text: string,
  selectedTo: AudienceMode,
  selectedRole: ReviewRole,
  spaceKind: "personal" | "private" | "division" | undefined,
  people: Person[],
): { to: AudienceMode; role: ReviewRole | null; triggeredByMention: boolean; mentions: string[] } {
  const names = new Map<string, string>();
  for (const p of people) {
    if (p.principal_id) names.set(p.principal_id.toLowerCase(), p.principal_id);
    if (p.display_name?.trim()) names.set(p.display_name.trim().toLowerCase(), p.principal_id);
  }
  const stripped = text.replace(CODE_STRIP_RE, " ");
  const words = Array.from(new Set([...names.keys(), ...Object.keys(AGENT_WORDS)])).sort(
    (a, b) => b.length - a.length,
  );
  const mentions: string[] = [];
  let calledRole: ReviewRole | null = null;
  if (words.length > 0) {
    const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const re = new RegExp(`(?<![\\w.+@/-])@(${escaped})(?![\\w@]|[.+@-]\\w)`, "gi");
    for (let m: RegExpExecArray | null; (m = re.exec(stripped)) !== null;) {
      const w = m[1]!.toLowerCase();
      const pid = names.get(w);
      if (pid) {
        if (!mentions.includes(pid)) mentions.push(pid);
      } else if (!calledRole && w in AGENT_WORDS) calledRole = AGENT_WORDS[w]!;
    }
  }
  const effectiveTo: AudienceMode = spaceKind === "personal" || calledRole !== null ? "agent" : selectedTo;
  if (effectiveTo === "people") return { to: "people", role: null, triggeredByMention: false, mentions };
  const role: ReviewRole =
    calledRole && (selectedRole === "lead" || selectedTo === "people") ? calledRole : selectedRole || "lead";
  return {
    to: "agent",
    role,
    triggeredByMention: selectedTo === "people" && calledRole !== null && spaceKind !== "personal",
    mentions,
  };
}

export function loadRoomAudience(
  me: string,
  spaceId: string,
  spaceKind: "personal" | "private" | "division" | undefined,
  memberCount: number,
): AudienceMode {
  if (spaceKind === "personal") return "agent";
  try {
    const saved = localStorage.getItem(`conclave.audience.${me}.${spaceId}`);
    if (saved === "people" || saved === "agent") return saved;
  } catch {}
  return memberCount > 1 ? "people" : "agent";
}

export function saveRoomAudience(me: string, spaceId: string, mode: AudienceMode): void {
  try {
    localStorage.setItem(`conclave.audience.${me}.${spaceId}`, mode);
  } catch {}
}
