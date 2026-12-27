import { describe, expect, it } from "vitest";

import { MIN_TASK_WIDTH } from "@/components/affectui/agent-swimlane-card";
import type { StreamDraft } from "./api";
import type { RunStep, SubagentInfo } from "./run-steps";
import { buildRunSwimlane, oneLine, type RunSwimlane, type RunSwimlaneInput } from "./swimlane-adapter";

const T0 = Date.parse("2026-12-26T10:00:00.000Z");
const iso = (sec: number) => new Date(T0 + sec * 1000).toISOString();

const draftOf = (over: Partial<StreamDraft> = {}): StreamDraft => ({
  task_id: "root", role: "lead", text: "", thinking: "", activities: [], steers: [], seq: 0, started_at: iso(0), ...over,
});
/** A step from `from` to `to` seconds into the run, or still going. */
const step = (id: string, tool: string, from: number, to?: number, over: Partial<RunStep> = {}): RunStep => ({
  id, tool, label: id, taskId: "root", status: to === undefined ? "running" : "done",
  startedAt: iso(from), endedAt: to === undefined ? undefined : iso(to), ...over,
});
const handOver = (id: string, child: string | undefined, title: string, from: number, to?: number, over: Partial<RunStep> = {}) =>
  step(id, "delegate.subagent", from, to, { childTaskId: child, title, label: title, queuedAt: iso(from), ...over });
const own = (child: string, id: string, tool: string, from: number, to?: number, over: Partial<RunStep> = {}) =>
  step(id, tool, from, to, { taskId: child, parentTaskId: "root", role: "subagent", ...over });

function build(over: Partial<RunSwimlaneInput> & { now?: number }): RunSwimlane {
  const { now = 10, ...input } = over;
  const got = buildRunSwimlane({ rootTaskId: "root", steps: [], runStatus: "running", nowMs: T0 + now * 1000, ...input });
  // True of every run: no connector hangs loose, every id is its own, every lane has a bar, and nothing starts before the run.
  const ids = got.tasks.map((t) => t.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(got.handoffs.filter((h) => !ids.includes(h.fromTaskId) || !ids.includes(h.toTaskId))).toEqual([]);
  for (const lane of got.lanes) expect(got.tasks.some((t) => t.laneId === lane.id), lane.name).toBe(true);
  for (const t of got.tasks) {
    expect(t.start).toBeGreaterThanOrEqual(0);
    expect(t.end).toBeGreaterThan(t.start);
  }
  // Nobody sees what we call the agents among ourselves.
  const words = JSON.stringify([got.subtitle, got.lanes.map((l) => [l.name, l.role]), got.tasks.map((t) => t.label)]);
  expect(words).not.toMatch(/\b(Lead|Coordinator|Assistant|Subagents?|Analyst|Researcher|Reviewer)\b/i);
  return got;
}
const on = (got: RunSwimlane, lane: string) => got.tasks.filter((t) => t.laneId === lane);
const links = (got: RunSwimlane) => got.handoffs.map((h) => [h.id, h.fromTaskId, h.toTaskId, h.status]);

describe("title", () => {
  it("is the prompt on one line, cut between words", () => {
    expect(build({ prompt: "  Compare\n\n Q4   leverage " }).title).toBe("Compare Q4 leverage");
    const long = build({ prompt: "Summarize the key financial highlights, risks, and open questions across the files" }).title;
    expect(long).toBe("Summarize the key financial highlights, risks, and open…");
    expect(long.length).toBeLessThanOrEqual(56);
    expect(build({ prompt: "  " }).title).toBe("Agent run");
    expect(oneLine(`${"x".repeat(8)}😀 more`, 10)).toBe(`${"x".repeat(8)}…`);
  });
});

describe("a live run of one agent", () => {
  it("shows what the agent is at before its first step", () => {
    const got = build({ draft: draftOf({ phase: "thinking" }), now: 4 });
    expect(got.lanes).toMatchObject([{ id: "root", name: "Agent", tone: "blue", glyph: "plus", status: "active" }]);
    expect(got.lanes[0]!.role).toBeUndefined();
    expect(got.tasks).toMatchObject([{ label: "Reasoning", start: 0, end: Infinity, status: "active" }]);
    expect(got).toMatchObject({ status: "running", startedAt: T0, runtimeSeconds: 4, handoffs: [], activeLaneId: "root", progress: 0 });
    expect(got.totalDuration).toBeGreaterThan(4);
    expect(got.subtitle).toBeUndefined();
    const writing = build({ draft: draftOf({ phase: "writing", writing: { tool: "sandbox.python", lines: 40 } }) });
    expect(writing.tasks[0]!.label).toBe("Writing code · 40 lines");
  });

  it("leaves the open step open, and never speaks of handoffs", () => {
    const got = build({
      draft: draftOf({ phase: "activity" }),
      steps: [step("a", "store1.query", 1, 3), step("b", "sandbox.python", 5)],
      now: 9,
    });
    expect(got.tasks).toMatchObject([
      { id: "root:a", label: "Searched the warehouse", start: 1, end: 3, status: "done", source: "store1" },
      { id: "root:b", label: "Running Python", start: 5, end: Infinity, status: "active", source: "sandbox" },
    ]);
    expect(got.handoffsMetric).toBeUndefined();
    expect(got.metrics!.map((m) => [m.label, m.value])).toEqual([["Runtime", "9 s"], ["Steps", "1/2"]]);
    expect(got).toMatchObject({ stepsMetric: { completed: 1, total: 2 }, progress: 50 });
  });

  it("says what goes on between two steps, and is never done before its end", () => {
    const got = build({ draft: draftOf({ phase: "token" }), steps: [step("a", "docs.search", 1, 6)], now: 9 });
    expect(got.tasks.map((t) => [t.label, t.start, t.end])).toEqual([["Searched research", 1, 6], ["Writing", 6, Infinity]]);
    expect(got.stepsMetric).toEqual({ completed: 1, total: 1 });
    expect(got.progress).toBe(50);
  });

  it("is paused while it waits for a person", () => {
    const waits = build({ steps: [step("a", "actions.send", 1, undefined, { status: "waiting" })] });
    expect(waits).toMatchObject({ status: "paused", subtitle: "Waiting for approval", tasks: [{ label: "Waiting for approval", status: "paused", end: Infinity }] });
    const asked = build({ hasPendingApproval: true, steps: [step("a", "docs.read", 1, 2)] });
    expect(asked).toMatchObject({ status: "paused", tasks: [{}, { label: "Waiting for approval", status: "paused" }] });
    expect(build({ hasPendingApproval: true, runStatus: "done" }).status).toBe("done");
  });

  it("places steps without times one after the other, and names the files they used", () => {
    const bare = (id: string, tool: string, args?: string): RunStep => ({ id, tool, label: id, status: "done", taskId: "root", args });
    const got = build({
      draft: draftOf(),
      steps: [bare("a", "room_files.read", "artifact_id=art_1"), bare("b", "sandbox.python")],
      files: [{ artifact_id: "art_1", name: "q4.pdf", kind: "pdf", size_bytes: 1, created_at: iso(0), task_id: null }],
    });
    expect(got.tasks[0]).toMatchObject({ start: 0, end: 0.6, meta: "q4.pdf" });
    expect(got.tasks[1]).toMatchObject({ start: 0.6, end: 1.2 });
  });
});

describe("a live run with subagents", () => {
  const info = (task_id: string, title: string, status: string, over: Partial<SubagentInfo> = {}): SubagentInfo => ({ task_id, title, status, ...over });

  it("gives each its lane, and links it to the lead's hand-over even when that came first", () => {
    const got = build({
      draft: draftOf({ phase: "activity" }),
      steps: [
        handOver("d1", "one", "Build Q4 Credit Deck", 4),
        handOver("d2", "two", "Check covenants", 4),
        handOver("d3", undefined, "Read filings", 4, undefined, { status: "queued", startedAt: undefined }),
        own("one", "a1", "docs.search", 6, 8),
        own("one", "a2", "sandbox.python", 9),
      ],
      subagents: [info("one", "Build Q4 Credit Deck", "running"), info("two", "Check covenants", "running", { brief: "Check every\ncovenant" })],
      now: 12,
    });
    expect(got.lanes.map((l) => [l.id, l.name, l.role, l.parentId, l.tone, l.glyph, l.status])).toEqual([
      ["root", "Agent", undefined, undefined, "blue", "plus", "active"],
      ["d1", "Build Q4 Credit Deck", "Subtask", "root", "purple", "bridge", "active"],
      ["d2", "Check covenants", "Subtask", "root", "emerald", "funnel", "active"],
      ["d3", "Read filings", "Subtask", "root", "amber", "diamond", "idle"],
    ]);
    const [dispatch, now] = on(got, "root");
    expect(dispatch).toMatchObject({ id: "root:dispatch", label: "Delegated work", start: 3.5, status: "done" });
    expect(now).toMatchObject({ label: "Coordinating", end: Infinity, status: "active" });
    expect(on(got, "d1").map((t) => [t.label, t.start, t.end, t.source])).toEqual([
      ["Searched research", 6, 8, "docs"],
      ["Running Python", 9, Infinity, "sandbox"],
    ]);
    expect(on(got, "d2")).toMatchObject([{ id: "subpill:d2", label: "Check every covenant", start: 4, end: Infinity, status: "active" }]);
    expect(on(got, "d3")).toMatchObject([{ label: "Queued for slot", start: 4, end: Infinity, status: "pending" }]);
    expect(links(got)).toEqual([
      ["out:d1", "root:dispatch", "d1:a1", "active"],
      ["out:d2", "root:dispatch", "subpill:d2", "active"],
      ["out:d3", "root:dispatch", "subpill:d3", "pending"],
    ]);
    expect(got).toMatchObject({
      status: "running", subtitle: "2 of 3 subtasks active", activeLaneId: "d1", metrics: undefined,
      handoffsMetric: { completed: 0, total: 3 }, stepsMetric: { completed: 1, total: 2 },
    });
  });

  it("starts them from the lead's latest step, and takes them back in", () => {
    const steps = [
      step("s", "store1.query", 1, 3),
      handOver("d1", "one", "One", 5, 20),
      handOver("d2", "two", "Two", 5, 16, { status: "failed", error: "No access" }),
      handOver("d3", "three", "Three", 5, 18),
      own("one", "a1", "docs.read", 6, 19),
      own("two", "b1", "docs.read", 6, 15),
      own("three", "c1", "docs.read", 6, 17),
    ];
    const got = build({ draft: draftOf({ phase: "thinking" }), steps, now: 24 });
    expect(on(got, "root").map((t) => [t.id, t.label, t.start])).toEqual([
      ["root:s", "Searched the warehouse", 1],
      ["root:phase", "Synthesizing answer", 20],
    ]);
    expect(links(got)).toEqual([
      ["out:d1", "root:s", "d1:a1", "done"],
      ["in:d1", "d1:a1", "root:phase", "done"],
      ["out:d2", "root:s", "d2:b1", "error"],
      ["in:d2", "d2:b1", "root:phase", "error"],
      ["out:d3", "root:s", "d3:c1", "done"],
      ["in:d3", "d3:c1", "root:phase", "done"],
    ]);
    expect(got.handoffs.map((h) => h.sourceAnchor)).toEqual(["auto", "end", "auto", "end", "auto", "end"]);
    expect(got.handoffs[0]!.atTime).toBe(5);
    expect(got).toMatchObject({ handoffsMetric: { completed: 2, total: 3 }, activeLaneId: "root" });
    expect(got.lanes.map((l) => l.status)).toEqual(["active", "done", "error", "done"]);
    const answering = build({ draft: draftOf({ phase: "token", text: "The" }), steps, now: 24 });
    expect(answering.tasks.find((t) => t.id === "root:phase")!.label).toBe("Writing answer");
    // A step after them is what they lead to.
    const onward = build({ draft: draftOf(), steps: [...steps, step("e", "artifacts.create", 21)], now: 24 });
    expect(links(onward).filter(([id]) => id!.startsWith("in:")).map((l) => l[2])).toEqual(["root:e", "root:e", "root:e"]);
  });

  it("shows how long one waited for its turn", () => {
    const got = build({
      draft: draftOf(),
      steps: [
        handOver("d1", "one", "One", 9, undefined, { queuedAt: iso(2) }),
        own("one", "a1", "docs.read", 10),
      ],
      now: 12,
    });
    expect(on(got, "d1").map((t) => [t.label, t.start, t.end, t.status])).toEqual([
      ["Queued", 2, 9, "pending"],
      ["Reading 1 source", 10, Infinity, "active"],
    ]);
    expect(links(got)[0]).toEqual(["out:d1", "root:dispatch", "d1:queued", "active"]);
  });

  it("goes on while one of them waits for a person, and is paused when nothing else does", () => {
    const waits = handOver("d2", "two", "Two", 2, undefined, { status: "waiting" });
    const steps = [handOver("d1", "one", "One", 2), own("one", "a1", "docs.read", 3), waits, handOver("d3", "three", "Three", 2)];
    const got = build({ draft: draftOf({ phase: "activity" }), steps, now: 12 });
    expect(got).toMatchObject({ status: "running", subtitle: "1 waiting for approval · 2 active", activeLaneId: "d1" });
    expect(on(got, "d2")).toMatchObject([{ label: "Waiting for approval", status: "paused", end: Infinity }]);
    expect(on(got, "root").at(-1)).toMatchObject({ label: "Coordinating", status: "active" });

    // Only the approval says so: the step that waits still seems to run.
    const told = build({
      draft: draftOf(), steps: steps.slice(0, 2).concat(handOver("d3", "three", "Three", 2)), now: 12,
      hasPendingApproval: true, pendingApprovalTaskIds: ["one"],
    });
    expect(told).toMatchObject({ status: "running", subtitle: "1 waiting for approval · 1 active" });
    expect(on(told, "d1")).toMatchObject([{ label: "Waiting for approval", meta: "Reading 1 source", status: "paused" }]);

    // The agent itself goes on.
    const writes = build({ draft: draftOf({ phase: "thinking" }), steps: [waits], now: 12 });
    expect(writes).toMatchObject({ status: "running", subtitle: "1 subtask waiting for approval" });
    expect(on(writes, "root").at(-1)).toMatchObject({ label: "Reasoning", status: "active" });

    // It is the agent that waits, and a subtask that goes on.
    const lead = build({ draft: draftOf(), steps: steps.slice(0, 2), pendingApprovalTaskIds: ["root"], now: 12 });
    expect(lead).toMatchObject({ status: "running", subtitle: "1 waiting for approval · 1 active" });
    expect(on(lead, "root").at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused" });

    // One that waits at one step while it is at another isn't standing still.
    const both = [handOver("d1", "one", "One", 2), own("one", "a1", "docs.read", 3), own("one", "a2", "actions.send", 3, undefined, { status: "waiting" })];
    expect(build({ draft: draftOf(), steps: both, now: 12 }).status).toBe("running");

    for (const blocked of [
      build({ draft: draftOf({ phase: "activity" }), steps: [waits], now: 12 }),
      build({ draft: draftOf(), steps: steps.slice(0, 2), pendingApprovalTaskIds: ["one"], now: 12 }),
    ]) {
      expect(blocked).toMatchObject({ status: "paused", subtitle: "Waiting for approval", currentTime: 12 });
      expect(on(blocked, "root").at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused" });
    }
  });

  it("shows that one works between two of its steps", () => {
    const steps = [handOver("d1", "one", "One", 1), own("one", "a1", "docs.read", 2, 5)];
    const got = build({ draft: draftOf(), steps, now: 9 });
    expect(on(got, "d1").map((t) => [t.id, t.label, t.start, t.end, t.status])).toEqual([
      ["d1:a1", "Read 1 source", 2, 5, "done"],
      ["d1:thinking", "Working", 5, Infinity, "active"],
    ]);
    expect(on(build({ draft: draftOf(), steps: [...steps, own("one", "a2", "sandbox.python", 6)], now: 9 }), "d1")).toHaveLength(2);
    const waits = build({ draft: draftOf(), steps, pendingApprovalTaskIds: ["one"], now: 9 });
    expect(on(waits, "d1").at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused", end: Infinity });
  });

  it("keeps one on the same lane when its turn comes, and when the step that started it is no longer listed", () => {
    const lane = (over: Partial<RunSwimlaneInput>) => build({ draft: draftOf(), now: 9, ...over }).lanes[1]!.id;
    const line = handOver("d1", undefined, "One", 1, undefined, { status: "queued", startedAt: undefined });
    const started = [handOver("d1", "one", "One", 4, undefined, { queuedAt: iso(1) }), own("one", "a1", "docs.read", 5)];
    expect(lane({ steps: [line] })).toBe("d1");
    expect(lane({ steps: started })).toBe("d1");
    expect(lane({ steps: started.slice(1), subagents: [info("one", "One", "running", { spawned_from_step_id: "d1" })] })).toBe("d1");
    // Two that name the same step still have a lane each.
    const twice = [info("one", "One", "failed", { spawned_from_step_id: "d1" }), info("two", "Two", "running")];
    const again = build({ steps: [own("one", "a1", "docs.read", 2, 3), handOver("d1", "two", "Two", 4)], subagents: twice, now: 9 });
    expect(new Set(again.lanes.map((l) => l.id)).size).toBe(3);
  });

  it("takes one back into what the agent does next, not into what it was at already", () => {
    const back = [handOver("d1", "one", "One", 1, 8), own("one", "a1", "docs.read", 2, 8)];
    const during = step("m", "sandbox.python", 4);
    const busy = build({ draft: draftOf(), steps: [...back, during], now: 12 });
    expect(links(busy).map((l) => l[0])).toEqual(["out:d1"]);
    const next = build({ draft: draftOf(), steps: [...back, { ...during, status: "done", endedAt: iso(9) }, step("n", "artifacts.create", 10)], now: 12 });
    expect(links(next)[1]).toEqual(["in:d1", "d1:a1", "root:n", "done"]);
  });

  it("takes its times from the draft rather than from the page, also when this clock is behind", () => {
    const steps = [step("a", "docs.read", 30)];
    expect(build({ draft: draftOf({ started_at: iso(20) }), startedAt: iso(0), steps, now: 40 }).tasks[0]!.start).toBe(10);
    expect(build({ startedAt: iso(10), steps, now: 40 }).tasks[0]!.start).toBe(20);
    expect(build({ steps, now: 40 })).toMatchObject({ startedAt: T0 + 30_000, tasks: [{ start: 0 }] });
    const behind = build({ draft: draftOf(), steps, now: -60 });
    expect(behind.totalDuration).toBeGreaterThan(30);
  });

  /** What the card makes of `startedAt`, by this computer's clock. */
  const playhead = (got: RunSwimlane, now: number) => (T0 + now * 1000 - got.startedAt) / 1000;

  it.each([["ahead", 300], ["behind", -300]])("isn't misled by a clock that is five minutes %s", (_, skew) => {
    const steps = [step("a", "docs.read", 1, 30), step("b", "sandbox.python", 32)];
    const now = 40 + skew;
    for (const got of [
      build({ draft: draftOf(), steps, now, clockOffsetMs: -skew * 1000 }),
      build({ draft: draftOf({ serverClockOffsetMs: -skew * 1000 }), steps, now }),
    ]) {
      expect(got).toMatchObject({ runtimeSeconds: 40, currentTime: 40, totalDuration: 43 });
      expect(playhead(got, now)).toBe(40);
    }
  });

  it("isn't at 0:00 on a clock that is behind when nobody said by how much", () => {
    const got = build({ draft: draftOf(), steps: [step("a", "docs.read", 1, 30), step("b", "sandbox.python", 32)], now: -260 });
    expect(got).toMatchObject({ runtimeSeconds: 32, currentTime: 32, totalDuration: 35 });
    expect(playhead(got, -260)).toBe(32);
  });

  it("counts the steps that are no longer listed", () => {
    const got = build({
      draft: draftOf(),
      steps: [handOver("d1", "one", "One", 1), own("one", "a9", "docs.read", 5)],
      subagents: [info("one", "One", "running", { step_count: 60 })],
    });
    expect(got.stepsMetric).toEqual({ completed: 59, total: 60 });
  });
});

describe("the scale", () => {
  const at = (now: number, fittedWidth?: number) => build({ draft: draftOf(), steps: [step("a", "docs.read", 0)], now, fittedWidth });

  it("shrinks bit by bit as a live run gets longer, to what the thread or room has room for", () => {
    const scales = Array.from({ length: 300 }, (_, i) => at(i).pixelsPerSecond!);
    expect([scales[0], scales.at(-1)]).toEqual([22, 4]);
    scales.slice(1).forEach((pps, i) => expect(scales[i]! - pps, `at ${i}s`).toBeLessThan(1));
    expect(at(57).pixelsPerSecond).toBe(10);
    expect(at(57, 320).pixelsPerSecond).toBeCloseTo(320 / 60);
    expect(at(57).fitToWidth).toBe(false);
  });

  it("never makes a canvas of hours", () => {
    for (const sec of [30, 599, 605, 3600, 8 * 3600]) {
      const got = at(sec);
      expect(got.fitToWidth, `${sec}s`).toBe(got.totalDuration > 600);
      if (!got.fitToWidth) expect(got.totalDuration * got.pixelsPerSecond!).toBeLessThanOrEqual(2400);
    }
    // A night's wait for approval: the bar for it has its least width, and all of it is in view.
    const night = 8 * 3600;
    const got = build({ draft: draftOf(), steps: [step("a", "docs.read", 1, night - 5)], hasPendingApproval: true, now: night });
    expect(got).toMatchObject({ fitToWidth: true, status: "paused", runtimeSeconds: night });
    const wait = got.tasks.at(-1)!;
    expect(((got.totalDuration - wait.start) / got.totalDuration) * 600).toBeGreaterThan(MIN_TASK_WIDTH * 0.9);
  });

  it("fits finished runs", () => {
    expect(build({ runStatus: "done", durationMs: 8000 })).toMatchObject({ fitToWidth: true, pixelsPerSecond: undefined });
  });
});

describe("a saved run", () => {
  const steps = [
    handOver("d1", "one", "One", 2, 20),
    handOver("d2", "two", "Two", 2, 12),
    own("one", "a1", "docs.read", 3, 19),
  ];

  it("is all closed, and ends with the answer", () => {
    const got = build({ steps, startedAt: iso(0), runStatus: "done", durationMs: 31_400, now: 9999 });
    expect(got.tasks.every((t) => Number.isFinite(t.end) && t.status === "done")).toBe(true);
    expect(on(got, "root").map((t) => [t.label, t.start, t.end])).toEqual([
      ["Delegated work", 1.5, 2.8],
      ["Synthesizing answer", 20, 31.4],
    ]);
    expect(on(got, "d2")).toMatchObject([{ id: "subpill:d2", label: "Two", start: 2, end: 12 }]);
    expect(links(got).map((l) => l[0])).toEqual(["out:d1", "in:d1", "out:d2", "in:d2"]);
    expect(got).toMatchObject({
      status: "done", subtitle: undefined, runtimeSeconds: 31.4, totalDuration: 31.4, progress: 100,
      handoffsMetric: { completed: 2, total: 2 }, stepsMetric: { completed: 1, total: 1 },
    });
  });

  it("closes what it never heard the end of the way the run ended", () => {
    const open = [handOver("d1", "one", "One", 2), own("one", "a1", "docs.read", 3), step("s", "sandbox.python", 4)];
    const done = build({ steps: open, startedAt: iso(0), runStatus: "done" });
    expect([...done.tasks.map((t) => t.status), ...done.lanes.map((l) => l.status)].every((s) => s === "done")).toBe(true);
    for (const [runStatus, subtitle] of [["failed", "Failed"], ["cancelled", "Stopped"]] as const) {
      const got = build({ steps: open, startedAt: iso(0), runStatus });
      expect(got).toMatchObject({ status: "error", subtitle });
      expect(got.lanes.map((l) => l.status)).toEqual(["error", "error"]);
      expect(got.tasks.every((t) => Number.isFinite(t.end))).toBe(true);
      expect(got.tasks.some((t) => t.label === "Synthesizing answer")).toBe(false);
    }
  });

  it("took as long as from its start to its end, not only what the model needed", () => {
    const long = [step("a", "docs.read", 1, 10), step("b", "actions.send", 10, 3600)];
    const got = build({ steps: long, startedAt: iso(0), endedAt: iso(3605), runStatus: "done", durationMs: 20_000 });
    expect(got).toMatchObject({ runtimeSeconds: 3605, totalDuration: 3605 });
    expect(got.metrics![0]!.value).toBe("1h 00m");
    // Without a time for its end, or with one that can't be, it is at least as long as its steps.
    for (const endedAt of [undefined, null, "soon", iso(-5)]) {
      expect(build({ steps: long, startedAt: iso(0), endedAt, runStatus: "done", durationMs: 20_000 }).runtimeSeconds).toBe(3600);
    }
  });

  it("ends with the answer, also after the agent's own last step", () => {
    const got = build({ steps: [step("a", "docs.read", 1, 6)], startedAt: iso(0), endedAt: iso(20), runStatus: "done" });
    expect(got.tasks.map((t) => [t.label, t.start, t.end, t.status])).toEqual([
      ["Read 1 source", 1, 6, "done"],
      ["Answered", 6, 20, "done"],
    ]);
    const brief = { steps: [step("a", "docs.read", 1, 19)], startedAt: iso(0), endedAt: iso(20) };
    expect(build({ ...brief, runStatus: "done" }).tasks).toHaveLength(1);
    expect(build({ steps: [step("a", "docs.read", 1, 6)], startedAt: iso(0), endedAt: iso(20), runStatus: "failed" }).tasks).toHaveLength(1);
  });

  it("shows a bar for one that took no steps", () => {
    expect(build({ runStatus: "done", durationMs: 8000 })).toMatchObject({ tasks: [{ label: "Answered", start: 0, end: 8, status: "done" }] });
    expect(build({ runStatus: "cancelled" })).toMatchObject({ tasks: [{ label: "Stopped", status: "error" }], progress: 0 });
  });
});
