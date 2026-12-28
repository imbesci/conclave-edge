import { describe, expect, it } from "vitest";

import type { StreamDraft } from "./api";
import type { RunStep, SubagentInfo } from "./run-steps";
import { buildRunSwimlane, oneLine, type RunSwimlane, type RunSwimlaneInput } from "./swimlane-adapter";

const T0 = Date.parse("2026-12-26T10:00:00.000Z");
const iso = (sec: number) => new Date(T0 + sec * 1000).toISOString();
/** How wide the time line of a run that is shown at once is, in these tests. */
const WIDTH = 438;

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

const on = (got: RunSwimlane, lane: string) => got.tasks.filter((t) => t.laneId === lane);
const bars = (got: RunSwimlane, lane = "root") => on(got, lane).map((t) => [t.label, t.start, t.end]);
const links = (got: RunSwimlane) => got.handoffs.map((h) => [h.id, h.fromTaskId, h.toTaskId, h.status]);
/** How many pixels all of a bar's label takes, as the card draws it. */
const labelWidth = (t: { label: string; source?: string }) => Math.min(208, 30 + (t.source ? 21 : 0) + t.label.length * 7.2);

function build(over: Partial<RunSwimlaneInput> & { now?: number }): RunSwimlane {
  const { now = 10, ...input } = over;
  const got = buildRunSwimlane({ rootTaskId: "root", steps: [], runStatus: "running", nowMs: T0 + now * 1000, fittedWidth: WIDTH, ...input });
  // True of every run: no connector hangs loose, every id is its own, every lane has a bar, and nothing starts before the run.
  const ids = got.tasks.map((t) => t.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(got.handoffs.filter((h) => !ids.includes(h.fromTaskId) || !ids.includes(h.toTaskId))).toEqual([]);
  for (const lane of got.lanes) expect(got.tasks.some((t) => t.laneId === lane.id), lane.name).toBe(true);
  for (const t of got.tasks) {
    expect(t.start).toBeGreaterThanOrEqual(0);
    expect(t.end).toBeGreaterThan(t.start);
  }
  // No two bars of a lane are ever at the same time: nothing is pushed onto a second row.
  for (const lane of got.lanes) {
    on(got, lane.id).forEach((t, i, all) => {
      if (i > 0) expect(t.start, `${lane.name}: ${t.label} after ${all[i - 1]!.label}`).toBeGreaterThanOrEqual(all[i - 1]!.end - 1e-6);
    });
  }
  // The agent's own lane has no holes: it starts with the run, and every bar starts where the one before it ended.
  const lead = on(got, "root");
  expect(lead[0]!.start).toBe(0);
  lead.forEach((t, i) => {
    if (i > 0) expect(t.start, `${t.label} after ${lead[i - 1]!.label}`).toBeCloseTo(lead[i - 1]!.end, 6);
  });
  // No bar there is a stub: each has room for all of its label, unless the whole run is shorter than that.
  const pps = got.pixelsPerSecond ?? (input.fittedWidth ?? WIDTH) / got.totalDuration;
  if (lead.length > 1) {
    for (const t of lead.filter((b) => Number.isFinite(b.end) && b.status !== "paused")) {
      expect((t.end - t.start) * pps, `"${t.label}" is ${Math.round((t.end - t.start) * pps)}px`).toBeGreaterThanOrEqual(labelWidth(t) * 0.97);
    }
  }
  // Nobody sees what we call the agents among ourselves.
  const words = JSON.stringify([got.subtitle, got.lanes.map((l) => [l.name, l.role]), got.tasks.map((t) => [t.label, t.meta])]);
  expect(words).not.toMatch(/\b(Lead|Coordinator|Assistant|Subagents?|Analyst|Researcher|Reviewer)\b/i);
  return got;
}

/** The steps of a real run, as they were saved: seven turns of quick calls, with the model thinking in between. */
const REAL: RunStep[] = [
  ...[0, 1, 2, 3, 4, 5].map((i) => step(`r${i}`, "room_files.read", 17.58 + i / 1000, 17.66, { args: `artifact=art_${i}` })),
  step("r6", "room_files.read", 25.77, 25.8, { args: "artifact=art_6" }),
  step("i1", "sandbox.office_inspect", 25.79, 26.33),
  step("i2", "sandbox.office_inspect", 25.79, 26.14),
  step("q1", "store1.query", 25.79, 25.89, { status: "failed", error: "No such column" }),
  step("q2", "store1.query", 25.8, 25.93),
  step("c1", "crm.search", 25.8, 25.88),
  ...[0, 1, 2, 3, 4, 5].map((i) => step(`w${i}`, i ? "store1.search" : "store1.query", 37.77 + i / 100, 37.94)),
  step("q3", "store1.query", 44.87, 44.95),
  ...[0, 1, 2, 3].map((i) => step(`l${i}`, "sandbox.load_data", 44.89 + i / 1000, 45.31, { args: `path=data/desk_${i}.csv` })),
  ...[0, 1, 2, 3].map((i) => step(`x${i}`, "store1.query", 50.58 + i / 1000, 50.74)),
  step("y0", "store1.query", 55.37, 55.47),
  step("y1", "store1.query", 55.38, 55.48),
  step("z0", "docs.search", 58.43, 58.55),
];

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
    expect(got.tasks[0]!.source).toBeUndefined();
    expect(got).toMatchObject({ status: "running", statusLabel: "running", startedAt: T0, runtimeSeconds: 4, handoffs: [], activeLaneId: "root" });
    expect(got.totalDuration).toBeGreaterThan(4);
    expect(got.subtitle).toBeUndefined();
    expect(got.handoffsMetric).toBeUndefined();
    const writing = build({ draft: draftOf({ phase: "writing", writing: { tool: "sandbox.python", lines: 40 } }) });
    expect(writing.tasks[0]!.label).toBe("Writing code · 40 lines");
  });

  it("keeps the time before the first step as a bar, once that step is there", () => {
    // What the reader saw going on from 0:00 doesn't go away when the first step comes in.
    const first = [step("a", "docs.search", 17.6, 17.7)];
    const got = build({ draft: draftOf({ phase: "thinking" }), steps: first, now: 40 });
    expect(got.tasks[0]).toMatchObject({ id: "root:start", label: "Reasoning", start: 0, end: 17.6, status: "done" });
    expect(bars(got).map((b) => b[0])).toEqual(["Reasoning", "Searched research", "Reasoning"]);
    // A long script was being written: that is what the time before it was.
    const code = build({ draft: draftOf(), steps: [step("a", "sandbox.python", 30, 31)], now: 50 });
    expect(code.tasks[0]).toMatchObject({ label: "Wrote code", start: 0, end: 30 });
  });

  it("leaves the open step open", () => {
    const got = build({
      draft: draftOf({ phase: "activity" }),
      steps: [step("a", "store1.query", 2, 3), step("b", "sandbox.python", 20)],
      now: 40,
    });
    expect(got.tasks).toMatchObject([
      { label: "Searched the warehouse", start: 0, end: 20, status: "done", source: "store1" },
      { id: "root:b", label: "Running Python", start: 20, end: Infinity, status: "active", source: "python" },
    ]);
    expect(got.handoffsMetric).toBeUndefined();
  });

  it("says what goes on after the last step, once that step has its bar", () => {
    const steps = [step("a", "docs.search", 20, 21)];
    const soon = build({ draft: draftOf({ phase: "token" }), steps, now: 24 });
    expect(bars(soon)).toEqual([["Reasoning", 0, 20], ["Writing", 20, Infinity]]);
    expect(soon.tasks[1]!.meta).toContain("Searched research");
    const later = build({ draft: draftOf({ phase: "token" }), steps, now: 45 });
    expect(bars(later).map((b) => b[0])).toEqual(["Reasoning", "Searched research", "Writing"]);
    expect(later.tasks[2]).toMatchObject({ id: "root:phase", end: Infinity, status: "active" });
  });

  it("is paused while it waits for a person", () => {
    const waits = build({ steps: [step("a", "actions.send", 1, undefined, { status: "waiting" })] });
    expect(waits).toMatchObject({ status: "paused", statusLabel: "waiting", subtitle: undefined });
    expect(waits.tasks.at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused", end: Infinity });
    const asked = build({ hasPendingApproval: true, steps: [step("a", "docs.read", 1, 2)], now: 30 });
    expect(asked).toMatchObject({ status: "paused", statusLabel: "waiting" });
    expect(asked.tasks.at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused" });
    expect(build({ hasPendingApproval: true, runStatus: "done" })).toMatchObject({ status: "done", statusLabel: "done" });
  });

  it("places steps without times one after the other, and names the files they used", () => {
    const bare = (id: string, tool: string, args?: string): RunStep => ({ id, tool, label: id, status: "done", taskId: "root", args });
    const got = build({
      draft: draftOf(),
      steps: [bare("a", "room_files.read", "artifact_id=art_1"), bare("b", "sandbox.python")],
      files: [{ artifact_id: "art_1", name: "q4.pdf", kind: "pdf", size_bytes: 1, created_at: iso(0), task_id: null }],
      now: 2,
    });
    expect(got.tasks).toHaveLength(1);
    expect(got.tasks[0]).toMatchObject({ start: 0, end: Infinity });
    expect(got.tasks[0]!.meta).toContain("q4.pdf");
  });
});

describe("the bars of a run with many quick steps", () => {
  it("are few and readable, where 32 calls would be slivers", () => {
    const got = build({ draft: draftOf({ phase: "thinking" }), steps: REAL, now: 66 });
    expect(got.lanes).toHaveLength(1);
    const lead = on(got, "root");
    expect(lead.length).toBeGreaterThanOrEqual(3);
    expect(lead.length).toBeLessThanOrEqual(6);
    expect(lead[0]).toMatchObject({ label: "Reasoning", start: 0, end: 17.58 });
    expect(lead.at(-1)).toMatchObject({ label: "Reasoning", end: Infinity, status: "active" });
    // One failed query among many that worked doesn't make a bar a failure.
    expect(lead.every((t) => t.status !== "error")).toBe(true);
  });

  it("puts the calls of one turn into one bar", () => {
    const turn = [step("a", "room_files.read", 20, 20.1), step("b", "sandbox.office_inspect", 20.02, 20.6), step("c", "store1.query", 20.03, 20.2)];
    const got = build({ draft: draftOf(), steps: turn, now: 60 });
    const withSteps = on(got, "root").filter((t) => t.source);
    expect(withSteps).toHaveLength(1);
    expect(withSteps[0]!.meta).toMatch(/Read 1 source.*Checked the file.*Searched the warehouse/);
  });

  it("keeps steps that follow each other on one row, however short they are", () => {
    // One ended at 24.8s and the next began at 25.0s: they were never at the same time.
    const got = build({ draft: draftOf(), steps: [step("a", "sandbox.python", 24, 24.8), step("b", "store1.query", 25, 25.4)], now: 60 });
    expect(new Set(on(got, "root").map((t) => t.laneId)).size).toBe(1);
  });

  it("gives long thinking a bar of its own, named after what came of it", () => {
    const steps = [step("a", "docs.search", 58.4, 58.5), step("b", "sandbox.python", 199, 201)];
    const got = build({ draft: draftOf({ phase: "thinking" }), steps, now: 240 });
    expect(bars(got).map((b) => b[0])).toEqual(["Reasoning", "Searched research", "Wrote code", "Ran Python", "Reasoning"]);
    const [, searched, wrote, ran] = on(got, "root");
    expect(searched!.start).toBe(58.4);
    expect(wrote).toMatchObject({ end: 199, status: "done" });
    expect(wrote!.source).toBeUndefined();
    expect(ran).toMatchObject({ start: 199, source: "python" });
  });

  it("puts two bars in a row that say the same together", () => {
    const steps = [step("a", "store1.query", 10, 10.2), step("b", "store1.query", 30, 30.2), step("c", "store1.query", 50, 50.2)];
    const got = build({ steps, startedAt: iso(0), endedAt: iso(52), runStatus: "done" });
    expect(bars(got).filter((b) => b[0] === "Searched the warehouse")).toHaveLength(1);
  });

  it("names a bar after the first place it searched, and says the rest in its description", () => {
    const steps = [step("a", "store1.query", 10, 10.2), step("b", "crm.search", 10.1, 10.3), step("c", "room_files.read", 10.1, 10.2)];
    const got = build({ draft: draftOf(), steps, now: 60 });
    const bar = on(got, "root").find((t) => t.source)!;
    expect(bar.label).toBe("Searched the warehouse");
    expect(bar.meta).toContain("Searched the warehouse and client notes, read 1 source");
  });
});

describe("the mark of a bar", () => {
  const files = [
    { artifact_id: "art_pdf", name: "filing.pdf", kind: "pdf", size_bytes: 1, created_at: iso(0), task_id: null },
    { artifact_id: "art_xls", name: "book.xlsx", kind: "xlsx", size_bytes: 1, created_at: iso(0), task_id: null },
  ];
  const markOf = (tool: string, args?: string) =>
    on(build({ draft: draftOf(), steps: [step("a", tool, 20, 21, { args })], files, now: 60 }), "root").find((t) => t.source)?.source;

  it("is the tool, or the kind of file it worked on", () => {
    expect(markOf("store1.query")).toBe("store1");
    expect(markOf("docs.search")).toBe("docs");
    expect(markOf("crm.search")).toBe("crm");
    expect(markOf("diagrams.create")).toBe("diagrams");
    expect(markOf("sandbox.python")).toBe("python");
    expect(markOf("sandbox.exec")).toBe("sandbox");
    expect(markOf("room_files.read", "artifact=art_pdf")).toBe("pdf");
    expect(markOf("room_files.read")).toBe("room_files");
    expect(markOf("sandbox.office_inspect", "artifact=art_xls")).toBe("excel");
    expect(markOf("sandbox.office_create", "path=out/deck.pptx")).toBe("powerpoint");
    expect(markOf("artifacts.create", "title=Memo.docx")).toBe("word");
  });

  it("isn't there for thinking, waiting and coordinating", () => {
    const got = build({ draft: draftOf(), steps: [handOver("d1", "one", "One", 20)], now: 60 });
    expect(on(got, "root").map((t) => t.source)).toEqual([undefined, undefined]);
  });
});

describe("a live run with subtasks", () => {
  const info = (task_id: string, title: string, status: string, over: Partial<SubagentInfo> = {}): SubagentInfo => ({ task_id, title, status, ...over });

  it("gives each a lane with one bar that carries its name, from when it was handed over", () => {
    const got = build({
      draft: draftOf({ phase: "activity" }),
      steps: [
        ...REAL,
        step("p", "sandbox.python", 199, 201),
        handOver("d1", "one", "Build portfolio workbook", 283),
        handOver("d2", "two", "Build executive summary deck", 283.02),
        handOver("d3", undefined, "Write outlook PDF report", 283.04, undefined, { status: "queued", startedAt: undefined }),
        // They think for a long time before their first step.
        own("one", "a1", "sandbox.seed_from_parent", 292.5, 293.1),
        own("one", "a2", "sandbox.python", 309.4),
        own("two", "b1", "sandbox.office_create", 305, 306, { args: "path=out/summary.pptx" }),
      ],
      subagents: [info("one", "Build portfolio workbook", "running"), info("two", "Build executive summary deck", "running")],
      now: 312,
    });
    expect(got.lanes.map((l) => [l.id, l.name, l.role, l.parentId, l.tone, l.glyph, l.status])).toEqual([
      ["root", "Agent", undefined, undefined, "blue", "plus", "active"],
      ["d1", "Build portfolio workbook", "Subtask", "root", "purple", "bridge", "active"],
      ["d2", "Build executive summary deck", "Subtask", "root", "emerald", "funnel", "active"],
      ["d3", "Write outlook PDF report", "Subtask", "root", "amber", "diamond", "idle"],
    ]);
    expect(on(got, "d1")).toMatchObject([
      { id: "d1:work", label: "Build portfolio workbook", start: 283, end: Infinity, status: "active", source: "excel", meta: "Running Python · 2 steps" },
    ]);
    expect(on(got, "d2")).toMatchObject([{ label: "Build executive summary deck", start: 283.02, end: Infinity, status: "active", source: "powerpoint" }]);
    expect(on(got, "d3")).toMatchObject([{ label: "Write outlook PDF report", end: Infinity, status: "pending", source: "pdf", meta: "Queued for a slot" }]);

    // No wire runs across the time a subtask thought before its first step: each bar starts where it was handed over.
    const lead = on(got, "root");
    const planned = lead.at(-2)!;
    expect(planned).toMatchObject({ label: "Planned subtasks", end: 283 });
    expect(lead.at(-1)).toMatchObject({ label: "Coordinating", start: 283, end: Infinity, status: "active" });
    expect(links(got)).toEqual([
      ["out:d1", planned.id, "d1:work", "active"],
      ["out:d2", planned.id, "d2:work", "active"],
      ["out:d3", planned.id, "d3:work", "pending"],
    ]);
    for (const h of got.handoffs) {
      expect(h.sourceAnchor).toBe("bottom");
      expect(h.atTime).toBeCloseTo(got.tasks.find((t) => t.id === h.toTaskId)!.start, 6);
    }
    expect(got).toMatchObject({
      status: "running", statusLabel: "running", subtitle: "2 of 3 subtasks active", activeLaneId: "d2",
      handoffsMetric: { completed: 0, total: 3 },
    });
  });

  it("names one after its brief when the agent gave it no name", () => {
    const got = build({
      draft: draftOf(), steps: [handOver("d1", "one", "", 20, undefined, { label: "Delegate to subagent", args: "Check every\ncovenant in the credit agreement" })], now: 60,
    });
    expect(got.lanes[1]!.name).toBe("Subtask");
    expect(on(got, "d1")[0]!.label).toBe("Check every covenant in the credit agreement");
  });

  it("takes them back into the bar the agent is at when they return", () => {
    const steps = [
      step("s", "store1.query", 1, 3),
      handOver("d1", "one", "One", 30, 90),
      handOver("d2", "two", "Two", 30, 60, { status: "failed", error: "No access" }),
      handOver("d3", "three", "Three", 30, 75),
      own("one", "a1", "docs.read", 36, 80),
      own("two", "b1", "docs.read", 36, 50),
      own("three", "c1", "docs.read", 36, 70),
    ];
    const got = build({ draft: draftOf({ phase: "thinking" }), steps, now: 110 });
    expect(bars(got)).toEqual([
      ["Searched the warehouse", 0, 14],
      ["Planned subtasks", 14, 30],
      ["Delegated work", 30, 90],
      ["Synthesizing answer", 90, Infinity],
    ]);
    // Out of the bar it was at when it handed the work over, back into the one it was at when the work returned.
    const [, planned, delegated, answer] = on(got, "root").map((t) => t.id);
    expect(links(got)).toEqual([
      ["out:d1", planned, "d1:work", "done"],
      ["in:d1", "d1:work", answer, "done"],
      ["out:d2", planned, "d2:work", "error"],
      ["in:d2", "d2:work", delegated, "error"],
      ["out:d3", planned, "d3:work", "done"],
      ["in:d3", "d3:work", delegated, "done"],
    ]);
    expect(got.handoffs.map((h) => [h.sourceAnchor, h.targetAnchor])).toEqual([
      ["bottom", undefined], ["end", "edge"], ["bottom", undefined], ["end", "edge"], ["bottom", undefined], ["end", "edge"],
    ]);
    expect(bars(got, "d1")).toEqual([["One", 30, 90]]);
    expect(on(got, "d2")).toMatchObject([{ label: "Two", start: 30, end: 60, status: "error", meta: "No access · 1 step" }]);
    expect(got).toMatchObject({ handoffsMetric: { completed: 2, total: 3 }, activeLaneId: "root" });
    expect(got.lanes.map((l) => l.status)).toEqual(["active", "done", "error", "done"]);
    const answering = build({ draft: draftOf({ phase: "token", text: "The" }), steps, now: 110 });
    expect(on(answering, "root").at(-1)!.label).toBe("Writing answer");
    // The run goes on with a step of the agent's own.
    const onward = build({ draft: draftOf(), steps: [...steps, step("e", "artifacts.create", 100, undefined, { args: "title=Memo.docx" })], now: 110 });
    expect(on(onward, "root").at(-1)).toMatchObject({ label: "Creating Memo.docx", end: Infinity, source: "word" });
  });

  it("shows how long one waited for its turn", () => {
    const got = build({
      draft: draftOf(),
      steps: [handOver("d1", "one", "One", 40, undefined, { queuedAt: iso(20) }), own("one", "a1", "docs.read", 44)],
      now: 60,
    });
    expect(on(got, "d1").map((t) => [t.label, t.start, t.end, t.status])).toEqual([
      ["Queued", 20, 40, "pending"],
      ["One", 40, Infinity, "active"],
    ]);
    expect(links(got)[0]!.slice(2)).toEqual(["d1:queued", "active"]);
    // A wait too short to read is no bar: the work starts where it was asked for.
    const brief = build({ draft: draftOf(), steps: [handOver("d1", "one", "One", 21, undefined, { queuedAt: iso(20) })], now: 60 });
    expect(bars(brief, "d1")).toEqual([["One", 20, Infinity]]);
  });

  it("says that it waits for an answer, not for an approval, when it asked a question", () => {
    const got = build({ steps: [step("a", "docs.read", 1, 2), step("b", "questions.ask", 20, undefined, { status: "waiting" })], now: 40 });
    expect(got).toMatchObject({ status: "paused", statusLabel: "waiting", asks: true });
    expect(got.tasks.at(-1)).toMatchObject({ label: "Waiting for an answer", status: "paused" });
  });

  it("goes on while one of them waits for a person, and is paused when nothing else does", () => {
    const waits = handOver("d2", "two", "Two", 2, undefined, { status: "waiting" });
    const steps = [handOver("d1", "one", "One", 2), own("one", "a1", "docs.read", 3), waits, handOver("d3", "three", "Three", 2)];
    const got = build({ draft: draftOf({ phase: "activity" }), steps, now: 12 });
    expect(got).toMatchObject({ status: "running", statusLabel: "running", subtitle: "1 waiting for approval · 2 active", activeLaneId: "d3" });
    expect(on(got, "d2")).toMatchObject([{ label: "Waiting for approval", meta: "Two", status: "paused", end: Infinity }]);
    expect(on(got, "root").at(-1)).toMatchObject({ label: "Coordinating", status: "active" });

    // It worked for a while first: its name stays on that, and the wait follows.
    const after = [handOver("d1", "one", "One", 2), own("one", "a1", "docs.read", 3, 4), own("one", "a2", "actions.send", 30, undefined, { status: "waiting" })];
    const split = build({ draft: draftOf(), steps: after, now: 40 });
    expect(on(split, "d1").map((t) => [t.label, t.start, t.end, t.status])).toEqual([
      ["One", 2, 30, "active"],
      ["Waiting for approval", 30, Infinity, "paused"],
    ]);

    // Only the approval says so: the step that waits still seems to run.
    const told = build({
      draft: draftOf(), steps: steps.slice(0, 2).concat(handOver("d3", "three", "Three", 2)), now: 12,
      hasPendingApproval: true, pendingApprovalTaskIds: ["one"],
    });
    expect(told).toMatchObject({ status: "running", subtitle: "1 waiting for approval · 1 active" });
    expect(on(told, "d1").at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused" });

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
      expect(blocked).toMatchObject({ status: "paused", statusLabel: "waiting", subtitle: undefined, currentTime: 12 });
      expect(on(blocked, "root").at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused" });
    }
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

  it("goes on with the agent's own step while a subtask is at work", () => {
    const back = [handOver("d1", "one", "One", 20, 60), own("one", "a1", "docs.read", 22, 58)];
    const busy = build({ draft: draftOf(), steps: [...back, step("m", "sandbox.python", 40)], now: 80 });
    expect(on(busy, "root").at(-1)).toMatchObject({ label: "Running Python", end: Infinity });
    expect(busy.activeLaneId).toBe("root");
    expect(links(busy).map((l) => l[0])).toEqual(["out:d1", "in:d1"]);
  });

  it("takes its times from the draft rather than from the page, also when this clock is behind", () => {
    const steps = [step("a", "docs.read", 30)];
    const startOf = (got: RunSwimlane) => got.tasks.find((t) => t.source)!.start;
    expect(build({ draft: draftOf({ started_at: iso(20) }), startedAt: iso(0), steps, now: 40 }).tasks.at(-1)!.end).toBe(Infinity);
    expect(build({ draft: draftOf({ started_at: iso(20) }), startedAt: iso(0), steps: [step("a", "docs.read", 30, 31)], now: 60 }).tasks[0]!.end).toBe(10);
    expect(build({ startedAt: iso(10), steps: [step("a", "docs.read", 30, 31)], now: 60 }).tasks[0]!.end).toBe(20);
    expect(build({ steps, now: 40 })).toMatchObject({ startedAt: T0 + 30_000 });
    expect(startOf(build({ steps, now: 40 }))).toBe(0);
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
      expect(got).toMatchObject({ runtimeSeconds: 40, currentTime: 40 });
      expect(playhead(got, now)).toBe(40);
    }
  });

  it("isn't at 0:00 on a clock that is behind when nobody said by how much", () => {
    const got = build({ draft: draftOf(), steps: [step("a", "docs.read", 1, 30), step("b", "sandbox.python", 32)], now: -260 });
    expect(got).toMatchObject({ runtimeSeconds: 32, currentTime: 32 });
    expect(playhead(got, -260)).toBe(32);
  });
});

describe("leaving a run and coming back to it", () => {
  // The room clears its live answers when it is left. Back in it, the run is put together from what the room lists
  // and what was saved, then from a snapshot of the live answer, which lists only the latest steps.
  const prompt = "Here is my whole book";
  const live = { prompt, startedAt: iso(0), draft: draftOf({ phase: "thinking" }), steps: REAL, now: 66 };
  const firstBars = (got: RunSwimlane) => on(got, "root").slice(0, 2).map((t) => [t.id, t.label, t.start, t.end, t.status]);

  it("has the same first bars from the live answer, from the saved run, and from a snapshot", () => {
    const watching = build(live);
    expect(firstBars(watching)[0]).toEqual(["root:start", "Reasoning", 0, 17.58, "done"]);
    // Back in the room, before the live answer is: only the room's word on when the run began, and its saved steps.
    const returned = build({ ...live, draft: undefined });
    // The snapshot comes in, with the steps the server still lists.
    const caughtUp = build({ ...live, draft: draftOf({ phase: "activity", started_at: iso(0) }) });
    for (const got of [returned, caughtUp]) {
      expect(firstBars(got)).toEqual(firstBars(watching));
      expect(got).toMatchObject({ startedAt: watching.startedAt, runtimeSeconds: 66, currentTime: 66 });
    }
  });

  it("has them still when the run is over", () => {
    const watching = build(live);
    // At the scale of the live run, bar for bar. At any other, the first bar still starts at 0:00 and ends where it did.
    const over = build({ prompt, startedAt: iso(0), endedAt: iso(75), steps: REAL, runStatus: "done", fittedWidth: 75 * 16, now: 9999 });
    expect(firstBars(over)).toEqual(firstBars(watching));
    expect(over).toMatchObject({ runtimeSeconds: 75, totalDuration: 75, startedAt: watching.startedAt });
    const wide = build({ prompt, startedAt: iso(0), endedAt: iso(75), steps: REAL, runStatus: "done", fittedWidth: 2000, now: 9999 });
    expect(firstBars(wide)[0]).toEqual(firstBars(watching)[0]);
    // Where there isn't the room for it, that time is the start of the first bar: it is never left out.
    const narrow = build({ prompt, startedAt: iso(0), endedAt: iso(75), steps: REAL, runStatus: "done", fittedWidth: 298, now: 9999 });
    expect(on(narrow, "root")[0]!.start).toBe(0);
  });

  it("starts at 0:00 whatever of the run is known, and never later than the run did", () => {
    // Only the latest steps are known, as in a snapshot of a long run before its saved steps are here.
    const tail = build({ ...live, steps: REAL.slice(-5) });
    expect(on(tail, "root")[0]).toMatchObject({ start: 0, label: "Reasoning" });
    // Nothing says when the run began: it is as old as its first step, not as this moment.
    const bare = build({ steps: REAL, now: 66 });
    expect(bare.startedAt).toBe(T0 + 17_580);
    expect(on(bare, "root")[0]!.start).toBe(0);
  });
});

describe("the scale", () => {
  const at = (now: number, fittedWidth?: number) => build({ draft: draftOf(), steps: [step("a", "docs.read", 0)], now, fittedWidth });

  it("of a live run is one of a few steps, by how long it has run", () => {
    expect([10, 180, 181, 480, 481, 1200, 1201, 3600].map((sec) => at(sec).pixelsPerSecond)).toEqual([16, 16, 8, 8, 4, 4, 2, 2]);
    expect(at(57)).toMatchObject({ fitToWidth: false, pixelsPerSecond: 16 });
    // The same in the thread and in the room: only a run that is shown at once is spread over what room there is.
    expect(at(57, 298).pixelsPerSecond).toBe(16);
  });

  it("lets what goes on run off the right edge, by the same width at every scale", () => {
    for (const sec of [10, 200, 600, 2000]) {
      const got = at(sec);
      expect((got.totalDuration - got.currentTime) * got.pixelsPerSecond!, `${sec}s`).toBeCloseTo(200, 6);
    }
  });

  it("never makes a canvas of hours", () => {
    for (const sec of [30, 599, 605, 3600, 3601, 8 * 3600]) {
      const got = at(sec);
      expect(got.fitToWidth, `${sec}s`).toBe(sec > 3600);
      if (!got.fitToWidth) expect(got.totalDuration * got.pixelsPerSecond!).toBeLessThanOrEqual(7400);
    }
    // A night's wait for approval: the bar for it has room for its label, and all of it is in view.
    const night = 8 * 3600;
    const got = build({ draft: draftOf(), steps: [step("a", "docs.read", 1, night - 5)], hasPendingApproval: true, now: night });
    expect(got).toMatchObject({ fitToWidth: true, pixelsPerSecond: undefined, status: "paused", runtimeSeconds: night });
    expect(got.tasks.at(-1)).toMatchObject({ label: "Waiting for approval", end: Infinity });
  });

  it("fits finished runs, to the width there is", () => {
    expect(build({ runStatus: "done", durationMs: 8000 })).toMatchObject({ fitToWidth: true, pixelsPerSecond: undefined });
    // More room, more bars: the same run is told in more detail in the room than in the thread.
    const run = { steps: REAL, startedAt: iso(0), endedAt: iso(75), runStatus: "done" as const };
    expect(on(build({ ...run, fittedWidth: 1200 }), "root").length).toBeGreaterThan(on(build({ ...run, fittedWidth: 298 }), "root").length);
  });
});

describe("a saved run", () => {
  const steps = [
    handOver("d1", "one", "One", 20, 200),
    handOver("d2", "two", "Two", 20, 120),
    own("one", "a1", "docs.read", 30, 190),
  ];

  it("is all closed, and ends with the answer", () => {
    const got = build({ steps, startedAt: iso(0), runStatus: "done", durationMs: 340_000, now: 9999 });
    expect(got.tasks.every((t) => Number.isFinite(t.end) && t.status === "done")).toBe(true);
    expect(bars(got)).toEqual([
      ["Delegated work", 0, 200],
      ["Synthesizing answer", 200, 340],
    ]);
    expect(on(got, "d2")).toMatchObject([{ id: "d2:work", label: "Two", start: 20, end: 120 }]);
    expect(links(got).map((l) => l[0])).toEqual(["out:d1", "in:d1", "out:d2", "in:d2"]);
    expect(got).toMatchObject({
      status: "done", statusLabel: "done", subtitle: undefined, runtimeSeconds: 340, totalDuration: 340,
      handoffsMetric: { completed: 2, total: 2 },
    });
  });

  it("closes what it never heard the end of the way the run ended", () => {
    const open = [handOver("d1", "one", "One", 2), own("one", "a1", "docs.read", 3), step("s", "sandbox.python", 4)];
    const done = build({ steps: open, startedAt: iso(0), runStatus: "done" });
    expect([...done.tasks.map((t) => t.status), ...done.lanes.map((l) => l.status)].every((s) => s === "done")).toBe(true);
    expect(done.tasks.map((t) => t.label).join()).not.toMatch(/Running|Reading/);
    for (const [runStatus, statusLabel] of [["failed", "failed"], ["cancelled", "stopped"]] as const) {
      const got = build({ steps: open, startedAt: iso(0), runStatus });
      expect(got).toMatchObject({ status: "error", statusLabel, subtitle: undefined });
      expect(got.lanes.map((l) => l.status)).toEqual(["error", "error"]);
      expect(got.tasks.every((t) => Number.isFinite(t.end))).toBe(true);
      expect(got.tasks.some((t) => t.label === "Synthesizing answer")).toBe(false);
    }
  });

  it("took as long as from its start to its end, not only what the model needed", () => {
    const long = [step("a", "docs.read", 1, 10), step("b", "actions.send", 10, 3600)];
    const got = build({ steps: long, startedAt: iso(0), endedAt: iso(3605), runStatus: "done", durationMs: 20_000 });
    expect(got).toMatchObject({ runtimeSeconds: 3605, totalDuration: 3605 });
    // Without a time for its end, or with one that can't be, it is at least as long as its steps.
    for (const endedAt of [undefined, null, "soon", iso(-5)]) {
      expect(build({ steps: long, startedAt: iso(0), endedAt, runStatus: "done", durationMs: 20_000 }).runtimeSeconds).toBe(3600);
    }
  });

  it("ends with the answer, also after the agent's own last step", () => {
    const got = build({ steps: [step("a", "docs.read", 1, 6)], startedAt: iso(0), endedAt: iso(20), runStatus: "done" });
    expect(got.tasks.map((t) => [t.label, t.start, t.end, t.status])).toEqual([
      ["Read 1 source", 0, expect.closeTo(7.6, 1), "done"],
      ["Answered", expect.closeTo(7.6, 1), 20, "done"],
    ]);
    const brief = { steps: [step("a", "docs.read", 1, 19)], startedAt: iso(0), endedAt: iso(20) };
    expect(bars(build({ ...brief, runStatus: "done" }))).toEqual([["Read 1 source", 0, 20]]);
    expect(bars(build({ steps: [step("a", "docs.read", 1, 6)], startedAt: iso(0), endedAt: iso(20), runStatus: "failed" }))).toEqual([["Read 1 source", 0, 20]]);
  });

  it("shows a bar for one that took no steps", () => {
    expect(build({ runStatus: "done", durationMs: 8000 })).toMatchObject({ tasks: [{ label: "Answered", start: 0, end: 8, status: "done" }] });
    expect(build({ runStatus: "cancelled" })).toMatchObject({ tasks: [{ label: "Stopped", status: "error" }], statusLabel: "stopped" });
  });
});
