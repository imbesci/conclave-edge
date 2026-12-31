import { phaseWords } from "../steps/phase-words";
import type { Branch } from "@/lib/runs/swimlane/branches";
import { type Burst, type Part, thoughtBefore } from "@/lib/runs/swimlane/bursts";
import { isSpeaking } from "@/lib/runs/swimlane/find-waits";
import type { SwimlaneDraft } from "@/lib/runs/swimlane/swimlane-input";
import { SAME } from "@/lib/runs/swimlane/swimlane-look";

export type Mark = { t: number; burst?: Burst; spawn?: true; join?: true };

export type GapPartsOptions = {
  draft: SwimlaneDraft | undefined;
  wallMs: number;
  joinedAt: number;
  openAt: (t: number) => boolean;
};

export const branchesOpenAt = (branches: Branch[]) => (t: number) =>
  branches.some((b) => b.spawn <= t + SAME && t < b.over - SAME);

export function createGapParts({ draft, wallMs, joinedAt, openAt }: GapPartsOptions) {
  const speaking = isSpeaking(draft);
  const quietSec = draft?.updatedAt ? (wallMs - draft.updatedAt) / 1000 : 0;
  const answering =
    draft?.phase === "token" || Boolean(draft?.text) ? "Writing answer" : "Synthesizing answer";

  return (id: string, start: number, end: number, next: Mark | undefined): Part => {
    const open = end === Infinity;
    if (openAt(start)) {
      const label = open ? (speaking ? phaseWords(draft, quietSec) : "Coordinating") : "Delegated work";
      return { id, kind: "coordinate", start, end, label, steps: [], status: open ? "active" : "done" };
    }
    if (open) {
      const label =
        start >= joinedAt - SAME && draft?.phase !== "writing" ? answering : phaseWords(draft, quietSec);
      return { id, kind: "now", start, end, label, steps: [], status: "active" };
    }
    const label = next?.burst
      ? thoughtBefore(next.burst.steps)
      : next?.spawn
        ? "Planned subtasks"
        : "Reasoning";
    return { id, kind: "think", start, end, label, steps: [], status: "done" };
  };
}
