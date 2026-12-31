import type { SwimlaneHandoff } from "@/components/affectui/swimlane/swimlane-types";
import { nestSteps } from "../steps/nested-steps";
import { phaseWords } from "../steps/phase-words";
import { createBarBuilders } from "@/lib/runs/swimlane/bars";
import { createBranchBuilder, type Branch } from "@/lib/runs/swimlane/branches";
import { createBurstTiming, type Burst, type Part, thoughtBefore } from "@/lib/runs/swimlane/bursts";
import { buildLanes } from "@/lib/runs/swimlane/lanes";
import type { RunSwimlaneInput, RunSwimlane, Fraction } from "@/lib/runs/swimlane/swimlane-input";
import {
  FITTED_WIDTH,
  LIVE_SCALES,
  AHEAD_WIDTH,
  AHEAD_SHARE,
  LABEL_PADDING,
  LABEL_CHAR,
  SAME,
} from "@/lib/runs/swimlane/swimlane-look";
import {
  known,
  startMs,
  parseMs,
  asks,
  isBusy,
  isOpen,
  LONG_THINK,
  makeWait,
  WAITS_FOR_ANSWER,
  WAITS,
  oneLine,
} from "@/lib/runs/swimlane/waits";

export function buildRunSwimlane(input: RunSwimlaneInput): RunSwimlane {
  const {
    rootTaskId,
    steps,
    subagents = [],
    draft,
    runStatus,
    hasPendingApproval = false,
    files = [],
  } = input;
  const live = runStatus === "running";
  const fittedWidth = Math.max(120, input.fittedWidth ?? FITTED_WIDTH);
  const pendingFor = new Set(live ? input.pendingApprovalTaskIds : []);
  const items = nestSteps(steps, rootTaskId, subagents);

  const heard = known([
    ...steps.flatMap((s) => [startMs(s), parseMs(s.endedAt)]),
    ...subagents.flatMap((s) => [s.queued_at, s.started_at, s.ended_at].map(parseMs)),
  ]);
  const wallMs = input.nowMs ?? Date.now();
  const saidOffsetMs = input.clockOffsetMs ?? draft?.serverClockOffsetMs ?? 0;
  const offsetMs = live && heard.length ? Math.max(saidOffsetMs, Math.max(...heard) - wallMs) : saidOffsetMs;
  const serverNowMs = wallMs + offsetMs;
  const originMs =
    parseMs(draft?.started_at) ??
    parseMs(input.startedAt) ??
    (heard.length ? Math.min(...heard) : serverNowMs);
  const at = (ms: number) => Math.max(0, (ms - originMs) / 1000);
  const atTime = (iso?: string) => {
    const ms = parseMs(iso);
    return ms === undefined ? undefined : at(ms);
  };
  const endedMs = live ? undefined : parseMs(input.endedAt);
  const wallSec = endedMs !== undefined && endedMs >= originMs ? at(endedMs) : undefined;
  const finishedSec = wallSec ?? Math.max(0, (input.durationMs ?? 0) / 1000);
  const elapsed = Math.max(live ? at(serverNowMs) : finishedSec, ...heard.map(at));
  const scale = live ? LIVE_SCALES.find(([upTo]) => elapsed <= upTo)?.[1] : undefined;
  const isFitted = scale === undefined;
  const ahead = !live ? 0 : scale ? AHEAD_WIDTH / scale : Math.max(3, elapsed * AHEAD_SHARE);
  const span = Math.max(1, elapsed + ahead);
  const pixelsPerSecond = scale ?? fittedWidth / span;
  const leastSec = (LABEL_PADDING + 10 * LABEL_CHAR) / pixelsPerSecond;

  const { burstsOf, stepsStatus } = createBurstTiming(runStatus, live, at, atTime);
  const { stepsPart, barOf, roomFor, barsOf, joined } = createBarBuilders(
    files,
    pixelsPerSecond,
    stepsStatus,
  );

  const branchOf = createBranchBuilder({
    rootTaskId,
    runStatus,
    files,
    live,
    pendingFor,
    at,
    atTime,
    elapsed,
    leastSec,
  });

  const ownSteps = items.flatMap((i) => (i.kind === "group" ? i.group.steps : []));
  const bursts = burstsOf(ownSteps, 0);
  const branches: Branch[] = [];
  {
    let listed = 0;
    for (const item of items) {
      if (item.kind === "group") listed += item.group.steps.length;
      else {
        const before = bursts.filter((b) => b.steps.some((s) => ownSteps.indexOf(s) < listed));
        const last = before[before.length - 1];
        branches.push(branchOf(item.run, last ? (Number.isFinite(last.end) ? last.end : last.start) : 0));
      }
    }
  }

  const working = branches.filter((b) => b.status === "running");
  const blocked = live ? branches.filter((b) => b.status === "waiting") : [];
  const leadWaits =
    live &&
    (pendingFor.has(rootTaskId) ||
      ownSteps.some((s) => s.status === "waiting") ||
      ((hasPendingApproval || pendingFor.size > 0) && blocked.length === 0));
  const leadAsks = leadWaits && asks(ownSteps);
  const leadBusy = bursts.some((b) => b.end === Infinity);
  const speaking = ["token", "thinking", "writing"].includes(draft?.phase ?? "");
  const anyWaits = leadWaits || blocked.length > 0;
  const waiting =
    anyWaits &&
    working.length === 0 &&
    !blocked.some((b) => isBusy(b.run.steps, Boolean(b.run.taskId && pendingFor.has(b.run.taskId)))) &&
    !isBusy(ownSteps, leadWaits) &&
    (leadWaits || !speaking);

  const allOver = branches.length > 0 && branches.every((b) => !isOpen(b.status));
  const joinedAt = allOver ? Math.max(...branches.map((b) => b.over)) : Infinity;
  const openAt = (t: number) => branches.some((b) => b.spawn <= t + SAME && t < b.over - SAME);
  const quietSec = draft?.updatedAt ? (wallMs - draft.updatedAt) / 1000 : 0;
  const answering =
    draft?.phase === "token" || Boolean(draft?.text) ? "Writing answer" : "Synthesizing answer";

  type Mark = { t: number; burst?: Burst; spawn?: true; join?: true };
  const marks: Mark[] = [
    ...bursts.map((burst): Mark => ({ t: burst.start, burst })),
    ...branches.map((b): Mark => ({ t: b.spawn, spawn: true })),
    ...(allOver && (live || runStatus === "done") ? [{ t: joinedAt, join: true } as Mark] : []),
  ].sort((a, b) => a.t - b.t);

  const laneEnd = live ? Infinity : Math.max(elapsed, ...marks.map((m) => m.burst?.end ?? m.t));
  const parts: Part[] = [];
  const push = (part: Part) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === "coordinate" && part.kind === "coordinate") last.end = part.end;
    else if (part.end - part.start > SAME) parts.push(part);
  };
  const between = (id: string, start: number, end: number, next: Mark | undefined): Part => {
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

  let cursor = 0;
  marks.forEach((mark, i) => {
    const next = marks[i + 1];
    const until = next ? Math.max(next.t, cursor) : laneEnd;
    if (mark.t - cursor > SAME) {
      push(between(i === 0 ? "start" : `gap${i}`, cursor, mark.t, mark));
      cursor = mark.t;
    }
    if (mark.burst) {
      const burst = mark.burst;
      const id = burst.steps[0]!.id;
      const start = cursor;
      if (burst.end === Infinity) {
        push({ ...stepsPart(burst, id, Infinity), start });
        cursor = Infinity;
        return;
      }
      const room = roomFor(barOf([stepsPart(burst, id, burst.end)], rootTaskId));
      const stops = Math.max(burst.end, Math.min(start + room, until));
      const quiet = until - burst.end;
      if (!next && live) {
        const now = Math.max(elapsed, burst.end);
        if (now - start >= room) {
          push({ ...stepsPart(burst, id, stops), start });
          push(between("phase", stops, Infinity, undefined));
        } else push({ ...between("phase", start, Infinity, undefined), id, steps: burst.steps });
        cursor = Infinity;
      } else if (!next) {
        const answered =
          runStatus === "done" &&
          !openAt(stops) &&
          quiet >= Math.max(1.5, leastSec) &&
          until - stops >= leastSec;
        push({ ...stepsPart(burst, id, answered ? stops : Math.max(until, start + 0.6)), start });
        if (answered)
          push({
            id: "answer",
            kind: "answer",
            start: stops,
            end: until,
            label: "Answered",
            steps: [],
            status: "done",
          });
        cursor = until;
      } else if (quiet >= LONG_THINK && until - stops >= leastSec) {
        push({ ...stepsPart(burst, id, stops), start });
        push(between(`${id}:after`, stops, until, next));
        cursor = until;
      } else {
        push({ ...stepsPart(burst, id, until), start });
        cursor = until;
      }
      return;
    }
    if (cursor === Infinity || until - cursor <= SAME) return;
    if (mark.join) {
      if (until === Infinity) push(between("phase", cursor, Infinity, undefined));
      else if (next) push(between(`joined${i}`, cursor, until, next));
      else {
        push({
          id: "answer",
          kind: "answer",
          start: cursor,
          end: Math.max(cursor + 1, until),
          label: "Synthesizing answer",
          steps: [],
          status: "done",
        });
      }
    } else push(between(`spawn${i}`, cursor, until, next));
    cursor = until;
  });
  if (marks.length === 0) {
    if (live) push(between("phase", 0, Infinity, undefined));
    else {
      push({
        id: "answer",
        kind: "answer",
        start: 0,
        end: Math.max(1, finishedSec),
        steps: [],
        label: runStatus === "failed" ? "Failed" : runStatus === "cancelled" ? "Stopped" : "Answered",
        status: runStatus === "done" ? "done" : "error",
      });
    }
  }

  const leadPills = joined(barsOf(parts, rootTaskId));
  const openPill = leadPills.filter((p) => p.end === Infinity).pop();
  if (openPill && (waiting || leadWaits) && openPill.status !== "paused")
    makeWait(openPill, leadAsks ? WAITS_FOR_ANSWER : WAITS);

  const handoffs: SwimlaneHandoff[] = [];
  const lanes = buildLanes({ rootTaskId, runStatus, live, branches, leadPills, handoffs });
  const tasks = [...leadPills, ...branches.flatMap((b) => b.pills)];
  const handoffsMetric: Fraction | undefined =
    branches.length > 0
      ? { completed: branches.filter((b) => b.status === "done").length, total: branches.length }
      : undefined;

  const openSec = isFitted ? Math.max(1, leastSec) : 1;
  const lastEnd = Math.max(1, ...tasks.map((t) => (Number.isFinite(t.end) ? t.end : t.start + openSec)));
  const runtimeSeconds = live ? Math.floor(elapsed) : (wallSec ?? Math.max(finishedSec, lastEnd));
  const totalDuration = Math.max(lastEnd, live ? elapsed + ahead : finishedSec);
  const waitingCount = blocked.length + (leadWaits ? 1 : 0);

  return {
    title: oneLine(input.prompt) || "Agent run",
    subtitle:
      !live || waiting
        ? undefined
        : anyWaits
          ? working.length > 0
            ? `${waitingCount} ${leadAsks ? "waiting" : "waiting for approval"} · ${working.length} active`
            : blocked.length > 0
              ? `${blocked.length} ${blocked.length === 1 ? "subtask" : "subtasks"} waiting for approval`
              : leadAsks
                ? WAITS_FOR_ANSWER
                : WAITS
          : branches.length > 1 && working.length > 0
            ? `${working.length} of ${branches.length} subtasks active`
            : undefined,
    status: live ? (waiting ? "paused" : "running") : runStatus === "done" ? "done" : "error",
    asks: leadAsks,
    statusLabel: live
      ? waiting
        ? "waiting"
        : "running"
      : runStatus === "done"
        ? "done"
        : runStatus === "failed"
          ? "failed"
          : "stopped",
    lanes,
    tasks,
    handoffs,
    startedAt: originMs - offsetMs,
    currentTime: elapsed,
    totalDuration,
    runtimeSeconds,
    fitToWidth: isFitted,
    pixelsPerSecond: scale,
    handoffsMetric,
    activeLaneId:
      live && !leadBusy && working.length > 0
        ? working.reduce((a, b) => (b.spawn >= a.spawn ? b : a)).laneId
        : rootTaskId,
  };
}
