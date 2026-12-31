import { expect, it } from "vitest";

import type { StreamActivity, TaskStep } from "../../api";
import { nestSteps, type SubagentInfo, subagentTitle } from "./nested-steps";
import { elapsedWords, phaseWords } from "./phase-words";
import { mergeSteps, fromActivity, fromTaskStep, type RunStep } from "./run-step";

it("says how long in words that stay short", () => {
  expect([42, 185, 3725].map(elapsedWords)).toEqual(["42s", "3m 05s", "1h 02m"]);
});

it("says what the agent is at", () => {
  expect(phaseWords(undefined)).toBe("Working");
  expect(phaseWords({ phase: "activity" }, 60)).toBe("Working");
  expect(phaseWords({ phase: "thinking" })).toBe("Reasoning");
  expect(phaseWords({ phase: "thinking" }, 8)).toBe("Preparing the next step");
  expect(phaseWords({ phase: "writing", writing: { tool: "sandbox.python", lines: 1 } })).toBe(
    "Writing code",
  );
  expect(phaseWords({ phase: "writing", writing: { tool: "sandbox.python", lines: 18, chars: 740 } })).toBe(
    "Writing code · 18 lines · 740 chars",
  );
  expect(phaseWords({ phase: "writing", writing: { tool: "sandbox.python", lines: 42, chars: 2560 } })).toBe(
    "Writing code · 42 lines · 2.5 KB",
  );
  expect(phaseWords({ phase: "writing", writing: { tool: "docs.search", lines: 0 } })).toBe(
    "Preparing the next step",
  );
});

const [T0, T1, T2, T3, T4] = [0, 1, 2, 3, 4].map((s) => `2026-12-26T10:00:0${s}.000Z`);
const title = "Build Q4 Credit Deck";
const live = (step_id: string, over: Partial<StreamActivity> = {}): StreamActivity => ({
  step_id,
  tool: "docs.read",
  label: step_id,
  role: "subagent",
  status: "done",
  agent_task_id: "one",
  parent_task_id: "root",
  ...over,
});
const lead = {
  tool: "delegate.subagent",
  role: "lead",
  agent_task_id: "root",
  parent_task_id: null,
  child_task_id: "one",
};
const saved = (stepId: string, over: Partial<TaskStep> = {}): TaskStep => ({
  stepId,
  rootTaskId: "root",
  taskId: "one",
  role: "subagent",
  tool: "docs.read",
  label: stepId,
  replaySafe: true,
  status: "done",
  ...over,
});
const runOf = (steps: RunStep[], info?: SubagentInfo) => {
  const [item] = nestSteps(steps, "root", info && [info]);
  if (item?.kind !== "subagent") throw new Error("no subagent");
  return item.run;
};

it("places a subagent on a time line, live and once it is saved", () => {
  const place = {
    spawnedFromStepId: "d1",
    queuedAt: T0,
    startedAt: T1,
    firstStepId: "a",
    lastStepId: "b",
    title,
  };
  const steps = [
    live("d1", { ...lead, label: title, title, status: "running", queued_at: T0, started_at: T1 }),
    live("a", { title, started_at: T2, ended_at: T3 }),
    live("b", { title, started_at: T3, status: "running" }),
  ].map(fromActivity);
  const going = runOf(steps);
  expect(going).toMatchObject(place);
  expect(going.endedAt).toBeUndefined();
  expect(going.steps[0]).toMatchObject({ startedAt: T2, endedAt: T3 });

  const info = {
    task_id: "one",
    status: "done",
    title,
    first_step_id: "0",
    last_step_id: "c",
    queued_at: T0,
    started_at: T1,
    ended_at: T4,
  };
  expect(runOf(steps, info)).toMatchObject({ ...place, endedAt: T4 });
  expect(runOf(steps.slice(0, 1), info)).toMatchObject({
    ...place,
    endedAt: T4,
    firstStepId: "0",
    lastStepId: "c",
  });
  expect(runOf(steps.slice(1), { ...info, spawned_from_step_id: "d1" })).toMatchObject({
    title,
    spawnedFromStepId: "d1",
    startedAt: T1,
  });

  const kept = [
    saved("d1", {
      tool: "delegate.subagent",
      role: "lead",
      taskId: "root",
      childTaskId: "one",
      label: title,
      title,
      createdAt: T0,
      startedAt: T1,
      endedAt: T4,
    }),
    saved("a", { createdAt: T2, startedAt: T2, endedAt: T3 }),
    saved("b", { createdAt: T3, startedAt: T3, endedAt: T4 }),
  ].map(fromTaskStep);
  expect(runOf(kept)).toMatchObject({
    ...place,
    endedAt: T4,
    steps: [
      { startedAt: T2, endedAt: T3 },
      { startedAt: T3, endedAt: T4 },
    ],
  });
});

it("calls a subagent what the lead did, from wherever that is known", () => {
  const step = (over: Partial<RunStep>) => ({
    ...fromActivity(live("d1", { ...lead, status: "running" })),
    label: "Delegate to subagent",
    ...over,
  });
  const info = { task_id: "one", status: "running", title: "From the run" };
  expect(runOf([step({ title, label: title })], info).title).toBe(title);
  expect(runOf([step({})], info).title).toBe("From the run");
  expect(runOf([step({ label: title })]).title).toBe(title);
  expect(runOf([step({})]).title).toBe("Subtask");
  expect(runOf([step({ tool: "delegate.researcher", label: "Delegate to researcher" })]).title).toBe(
    "Research",
  );
  expect(subagentTitle("subagent")).toBe("Subtask");
});

it("keeps the title and times of a saved step when a live one leaves them out", () => {
  const before = fromTaskStep(saved("d1", { status: "running", title, createdAt: T0, startedAt: T1 }));
  const [after] = mergeSteps([before], [fromActivity(live("d1", { ended_at: T4 }))]);
  expect(after).toMatchObject({ status: "done", title, queuedAt: T0, startedAt: T1, endedAt: T4 });
  const [renamed] = mergeSteps([before], [fromActivity(live("d1", { title: "Something else" }))]);
  expect(renamed!.title, "the first one stands").toBe(title);
});

it("still knows a subagent's first step when the live run starts over after an approval", () => {
  const before = [
    saved("d1", {
      tool: "delegate.subagent",
      role: "lead",
      taskId: "root",
      childTaskId: "one",
      title,
      status: "waiting",
      createdAt: T0,
      startedAt: T0,
    }),
    saved("a", { createdAt: T1, startedAt: T1, endedAt: T2 }),
    saved("b", { status: "waiting", createdAt: T2, startedAt: T2 }),
  ].map(fromTaskStep);
  const since = [
    live("d1", { ...lead, title, status: "running", started_at: T0 }),
    live("b", { status: "done", started_at: T2, ended_at: T3 }),
    live("c", { status: "running", started_at: T3 }),
  ].map(fromActivity);
  const info = {
    task_id: "one",
    status: "running",
    first_step_id: "b",
    last_step_id: "c",
    step_count: 2,
    started_at: T0,
  };
  const run = runOf(mergeSteps(before, since), info);
  expect(run).toMatchObject({
    firstStepId: "a",
    lastStepId: "c",
    stepCount: 3,
    startedAt: T0,
    status: "running",
  });
  expect(run.steps.map((s) => s.id)).toEqual(["a", "b", "c"]);
});

it("keeps the card of a subagent that fails before it has a task", () => {
  const line = {
    tool: "delegate.subagent",
    role: "lead",
    taskId: "root",
    label: title,
    title,
    argsPreview: "Make it",
    createdAt: T0,
  };
  const queued = fromTaskStep(saved("d1", { ...line, status: "queued" }));
  const failed = fromTaskStep(
    saved("d1", {
      ...line,
      status: "failed",
      error: "allowed_tools names tools you don't have: x.",
      startedAt: T1,
      endedAt: T1,
    }),
  );
  const card = { id: "d1", title, brief: "Make it", taskId: undefined, stepCount: 0 };
  expect(runOf([queued])).toMatchObject({ ...card, status: "queued" });
  expect(runOf([failed])).toMatchObject({ ...card, status: "failed", error: failed.error, endedAt: T1 });
  expect(nestSteps([failed, { ...failed, id: "d2" }], "root").map((i) => [i.kind, i.id])).toEqual([
    ["subagent", "d1"],
    ["subagent", "d2"],
  ]);
  expect(nestSteps([{ ...failed, title: undefined }], "root").map((i) => i.kind)).toEqual(["group"]);
});

it("shows saved runs from before steps had titles and times", () => {
  const old = [
    saved("d1", {
      tool: "delegate.researcher",
      role: "lead",
      taskId: "root",
      childTaskId: "one",
      label: "Delegate to researcher",
      createdAt: T0,
    }),
    saved("a", { role: "researcher", createdAt: T1 }),
  ];
  const run = runOf(old.map(fromTaskStep));
  expect(run).toMatchObject({
    title: "Research",
    status: "done",
    queuedAt: T0,
    firstStepId: "a",
    lastStepId: "a",
  });
  expect([run.startedAt, run.endedAt]).toEqual([undefined, undefined]);
  const told = old.map((s, i) => fromTaskStep({ ...s, startedAt: s.createdAt, endedAt: [T3, T2][i] }));
  expect(runOf(told)).toMatchObject({ startedAt: T0, endedAt: T3, steps: [{ startedAt: T1, endedAt: T2 }] });
});

it("tells apart the steps of two agents that count alike, and knows the lead's without its name on them", () => {
  const before = [
    saved("s1", { taskId: "root", status: "running" }),
    saved("s1", { taskId: "one", status: "running" }),
  ].map(fromTaskStep);
  const since = [
    { ...fromActivity(live("s1", { status: "done" })), taskId: undefined, parentTaskId: undefined },
    { ...fromActivity(live("s1", { status: "running" })), taskId: "two" },
  ];
  expect(mergeSteps(before, since, "root").map((s) => [s.taskId, s.id, s.status])).toEqual([
    ["root", "s1", "done"],
    ["one", "s1", "running"],
    ["two", "s1", "running"],
  ]);
});
