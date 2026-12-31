import type { SwimlaneHandoff } from "@/components/affectui/swimlane/swimlane-types";
import { nestSteps } from "../steps/nested-steps";
import { createBarBuilders } from "@/lib/runs/swimlane/bars";
import { createBranchBuilder } from "@/lib/runs/swimlane/branches";
import { createBurstTiming } from "@/lib/runs/swimlane/bursts";
import { findWaits } from "@/lib/runs/swimlane/find-waits";
import { buildLanes } from "@/lib/runs/swimlane/lanes";
import { layOutLeadParts } from "@/lib/runs/swimlane/lead-parts";
import { placeBranches } from "@/lib/runs/swimlane/place-branches";
import { readRunClock } from "@/lib/runs/swimlane/run-clock";
import { runStatusLabel, runSubtitle } from "@/lib/runs/swimlane/run-words";
import type { RunSwimlaneInput, RunSwimlane, Fraction } from "@/lib/runs/swimlane/swimlane-input";
import { makeWait, WAITS_FOR_ANSWER, WAITS, oneLine } from "@/lib/runs/swimlane/waits";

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
  const pendingFor = new Set(live ? input.pendingApprovalTaskIds : []);
  const items = nestSteps(steps, rootTaskId, subagents);

  const clock = readRunClock(input, live);
  const { at, atTime, elapsed, ahead, leastSec, wallSec, finishedSec, isFitted } = clock;

  const { burstsOf, stepsStatus } = createBurstTiming(runStatus, live, at, atTime);
  const { stepsPart, barOf, roomFor, barsOf, joined } = createBarBuilders(
    files,
    clock.pixelsPerSecond,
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
  const branches = placeBranches({ items, ownSteps, bursts, branchOf });

  const waits = findWaits({ rootTaskId, live, ownSteps, branches, pendingFor, hasPendingApproval, draft });
  const { working, leadWaits, leadAsks, waiting } = waits;
  const leadBusy = bursts.some((b) => b.end === Infinity);

  const parts = layOutLeadParts({
    runStatus,
    live,
    draft,
    bursts,
    branches,
    clock,
    stepsPart,
    widthOf: (part) => roomFor(barOf([part], rootTaskId)),
  });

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

  return {
    title: oneLine(input.prompt) || "Agent run",
    subtitle: runSubtitle(live, branches.length, waits),
    status: live ? (waiting ? "paused" : "running") : runStatus === "done" ? "done" : "error",
    asks: leadAsks,
    statusLabel: runStatusLabel(runStatus, waiting),
    lanes,
    tasks,
    handoffs,
    startedAt: clock.originMs - clock.offsetMs,
    currentTime: elapsed,
    totalDuration,
    runtimeSeconds,
    fitToWidth: isFitted,
    pixelsPerSecond: clock.scale,
    handoffsMetric,
    activeLaneId:
      live && !leadBusy && working.length > 0
        ? working.reduce((a, b) => (b.spawn >= a.spawn ? b : a)).laneId
        : rootTaskId,
  };
}
