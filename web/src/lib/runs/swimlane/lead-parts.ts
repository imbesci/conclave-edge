import type { Branch } from "@/lib/runs/swimlane/branches";
import type { Burst, Part } from "@/lib/runs/swimlane/bursts";
import { branchesOpenAt, createGapParts, type Mark } from "@/lib/runs/swimlane/gap-parts";
import type { RunClock } from "@/lib/runs/swimlane/run-clock";
import type { RunSwimlaneInput, SwimlaneDraft } from "@/lib/runs/swimlane/swimlane-input";
import { SAME } from "@/lib/runs/swimlane/swimlane-look";
import { isOpen, LONG_THINK } from "@/lib/runs/swimlane/waits";

export type LayOutLeadPartsOptions = {
  runStatus: RunSwimlaneInput["runStatus"];
  live: boolean;
  draft: SwimlaneDraft | undefined;
  bursts: Burst[];
  branches: Branch[];
  clock: RunClock;
  stepsPart: (burst: Burst, id: string, end: number) => Part;
  widthOf: (part: Part) => number;
};

export function layOutLeadParts(options: LayOutLeadPartsOptions): Part[] {
  const { runStatus, live, draft, bursts, branches, clock } = options;
  const { elapsed, finishedSec, wallMs } = clock;
  const allOver = branches.length > 0 && branches.every((b) => !isOpen(b.status));
  const joinedAt = allOver ? Math.max(...branches.map((b) => b.over)) : Infinity;
  const openAt = branchesOpenAt(branches);
  const between = createGapParts({ draft, wallMs, joinedAt, openAt });

  const marks: Mark[] = [
    ...bursts.map((burst): Mark => ({ t: burst.start, burst })),
    ...branches.map((b): Mark => ({ t: b.spawn, spawn: true })),
    ...(allOver && (live || runStatus === "done") ? [{ t: joinedAt, join: true } as Mark] : []),
  ].sort((a, b) => a.t - b.t);

  const laneEnd = live ? Infinity : Math.max(elapsed, ...marks.map((m) => m.burst?.end ?? m.t));
  const { parts, push } = createPartList();
  const addBurst = createBurstPlacer(options, { push, between, openAt });

  let cursor = 0;
  marks.forEach((mark, i) => {
    const next = marks[i + 1];
    const until = next ? Math.max(next.t, cursor) : laneEnd;
    if (mark.t - cursor > SAME) {
      push(between(i === 0 ? "start" : `gap${i}`, cursor, mark.t, mark));
      cursor = mark.t;
    }
    if (mark.burst) {
      cursor = addBurst(mark.burst, cursor, until, next);
      return;
    }
    if (cursor === Infinity || until - cursor <= SAME) return;
    if (!mark.join) push(between(`spawn${i}`, cursor, until, next));
    else if (until === Infinity) push(between("phase", cursor, Infinity, undefined));
    else if (next) push(between(`joined${i}`, cursor, until, next));
    else push(answerPart(cursor, Math.max(cursor + 1, until), "Synthesizing answer"));
    cursor = until;
  });
  if (marks.length === 0) {
    if (live) push(between("phase", 0, Infinity, undefined));
    else push(onlyAnswer(runStatus, finishedSec));
  }
  return parts;
}

type PlacerTools = {
  push: (part: Part) => void;
  between: ReturnType<typeof createGapParts>;
  openAt: (t: number) => boolean;
};

function createBurstPlacer(options: LayOutLeadPartsOptions, { push, between, openAt }: PlacerTools) {
  const { runStatus, live, clock, stepsPart, widthOf } = options;
  const { elapsed, leastSec } = clock;

  return (burst: Burst, start: number, until: number, next: Mark | undefined): number => {
    const id = burst.steps[0]!.id;
    if (burst.end === Infinity) {
      push({ ...stepsPart(burst, id, Infinity), start });
      return Infinity;
    }
    const room = widthOf(stepsPart(burst, id, burst.end));
    const stops = Math.max(burst.end, Math.min(start + room, until));
    const quiet = until - burst.end;
    if (!next && live) {
      const now = Math.max(elapsed, burst.end);
      if (now - start >= room) {
        push({ ...stepsPart(burst, id, stops), start });
        push(between("phase", stops, Infinity, undefined));
      } else push({ ...between("phase", start, Infinity, undefined), id, steps: burst.steps });
      return Infinity;
    }
    if (!next) {
      const answered =
        runStatus === "done" &&
        !openAt(stops) &&
        quiet >= Math.max(1.5, leastSec) &&
        until - stops >= leastSec;
      push({ ...stepsPart(burst, id, answered ? stops : Math.max(until, start + 0.6)), start });
      if (answered) push(answerPart(stops, until, "Answered"));
    } else if (quiet >= LONG_THINK && until - stops >= leastSec) {
      push({ ...stepsPart(burst, id, stops), start });
      push(between(`${id}:after`, stops, until, next));
    } else push({ ...stepsPart(burst, id, until), start });
    return until;
  };
}

function createPartList() {
  const parts: Part[] = [];
  const push = (part: Part) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === "coordinate" && part.kind === "coordinate") last.end = part.end;
    else if (part.end - part.start > SAME) parts.push(part);
  };
  return { parts, push };
}

const answerPart = (start: number, end: number, label: string): Part => ({
  id: "answer",
  kind: "answer",
  start,
  end,
  label,
  steps: [],
  status: "done",
});

const onlyAnswer = (runStatus: RunSwimlaneInput["runStatus"], finishedSec: number): Part => ({
  ...answerPart(
    0,
    Math.max(1, finishedSec),
    runStatus === "failed" ? "Failed" : runStatus === "cancelled" ? "Stopped" : "Answered",
  ),
  status: runStatus === "done" ? "done" : "error",
});
