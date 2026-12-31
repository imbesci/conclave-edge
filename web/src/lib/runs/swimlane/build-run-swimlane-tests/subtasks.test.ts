import { describe, expect, it } from "vitest";
import type { SubagentInfo } from "../../steps/nested-steps";
import { type RunSwimlane, type RunSwimlaneInput } from "../swimlane-input";
import { T0, iso, draftOf, step, handOver, own, on, bars, links, build, REAL } from "./setup";

describe("a live run with subtasks", () => {
  const info = (
    task_id: string,
    title: string,
    status: string,
    over: Partial<SubagentInfo> = {},
  ): SubagentInfo => ({ task_id, title, status, ...over });

  it("gives each a lane with one bar that carries its name, from when it was handed over", () => {
    const got = build({
      draft: draftOf({ phase: "activity" }),
      steps: [
        ...REAL,
        step("p", "sandbox.python", 199, 201),
        handOver("d1", "one", "Build portfolio workbook", 283),
        handOver("d2", "two", "Build executive summary deck", 283.02),
        handOver("d3", undefined, "Write outlook PDF report", 283.04, undefined, {
          status: "queued",
          startedAt: undefined,
        }),
        own("one", "a1", "sandbox.seed_from_parent", 292.5, 293.1),
        own("one", "a2", "sandbox.python", 309.4),
        own("two", "b1", "sandbox.office_create", 305, 306, { args: "path=out/summary.pptx" }),
      ],
      subagents: [
        info("one", "Build portfolio workbook", "running"),
        info("two", "Build executive summary deck", "running"),
      ],
      now: 312,
    });
    expect(got.lanes.map((l) => [l.id, l.name, l.role, l.parentId, l.tone, l.glyph, l.status])).toEqual([
      ["root", "Agent", undefined, undefined, "blue", "plus", "active"],
      ["d1", "Build portfolio workbook", "Subtask", "root", "purple", "bridge", "active"],
      ["d2", "Build executive summary deck", "Subtask", "root", "emerald", "funnel", "active"],
      ["d3", "Write outlook PDF report", "Subtask", "root", "amber", "diamond", "idle"],
    ]);
    expect(on(got, "d1")).toMatchObject([
      {
        id: "d1:work",
        label: "Build portfolio workbook",
        start: 283,
        end: Infinity,
        status: "active",
        source: "excel",
        meta: "Running Python · 2 steps",
      },
    ]);
    expect(on(got, "d2")).toMatchObject([
      {
        label: "Build executive summary deck",
        start: 283.02,
        end: Infinity,
        status: "active",
        source: "powerpoint",
      },
    ]);
    expect(on(got, "d3")).toMatchObject([
      {
        label: "Write outlook PDF report",
        end: Infinity,
        status: "pending",
        source: "pdf",
        meta: "Queued for a slot",
      },
    ]);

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
      status: "running",
      statusLabel: "running",
      subtitle: "2 of 3 subtasks active",
      activeLaneId: "d2",
      handoffsMetric: { completed: 0, total: 3 },
    });
  });

  it("names one after its brief when the agent gave it no name", () => {
    const got = build({
      draft: draftOf(),
      steps: [
        handOver("d1", "one", "", 20, undefined, {
          label: "Delegate to subagent",
          args: "Check every\ncovenant in the credit agreement",
        }),
      ],
      now: 60,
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
      ["bottom", undefined],
      ["end", "edge"],
      ["bottom", undefined],
      ["end", "edge"],
      ["bottom", undefined],
      ["end", "edge"],
    ]);
    expect(bars(got, "d1")).toEqual([["One", 30, 90]]);
    expect(on(got, "d2")).toMatchObject([
      { label: "Two", start: 30, end: 60, status: "error", meta: "No access · 1 step" },
    ]);
    expect(got).toMatchObject({ handoffsMetric: { completed: 2, total: 3 }, activeLaneId: "root" });
    expect(got.lanes.map((l) => l.status)).toEqual(["active", "done", "error", "done"]);
    const answering = build({ draft: draftOf({ phase: "token", text: "The" }), steps, now: 110 });
    expect(on(answering, "root").at(-1)!.label).toBe("Writing answer");
    const onward = build({
      draft: draftOf(),
      steps: [...steps, step("e", "artifacts.create", 100, undefined, { args: "title=Memo.docx" })],
      now: 110,
    });
    expect(on(onward, "root").at(-1)).toMatchObject({
      label: "Creating Memo.docx",
      end: Infinity,
      source: "word",
    });
  });

  it("shows how long one waited for its turn", () => {
    const got = build({
      draft: draftOf(),
      steps: [
        handOver("d1", "one", "One", 40, undefined, { queuedAt: iso(20) }),
        own("one", "a1", "docs.read", 44),
      ],
      now: 60,
    });
    expect(on(got, "d1").map((t) => [t.label, t.start, t.end, t.status])).toEqual([
      ["Queued", 20, 40, "pending"],
      ["One", 40, Infinity, "active"],
    ]);
    expect(links(got)[0]!.slice(2)).toEqual(["d1:queued", "active"]);
    const brief = build({
      draft: draftOf(),
      steps: [handOver("d1", "one", "One", 21, undefined, { queuedAt: iso(20) })],
      now: 60,
    });
    expect(bars(brief, "d1")).toEqual([["One", 20, Infinity]]);
  });

  it("says that it waits for an answer, not for an approval, when it asked a question", () => {
    const got = build({
      steps: [step("a", "docs.read", 1, 2), step("b", "questions.ask", 20, undefined, { status: "waiting" })],
      now: 40,
    });
    expect(got).toMatchObject({ status: "paused", statusLabel: "waiting", asks: true });
    expect(got.tasks.at(-1)).toMatchObject({ label: "Waiting for an answer", status: "paused" });
  });

  it("goes on while one of them waits for a person, and is paused when nothing else does", () => {
    const waits = handOver("d2", "two", "Two", 2, undefined, { status: "waiting" });
    const steps = [
      handOver("d1", "one", "One", 2),
      own("one", "a1", "docs.read", 3),
      waits,
      handOver("d3", "three", "Three", 2),
    ];
    const got = build({ draft: draftOf({ phase: "activity" }), steps, now: 12 });
    expect(got).toMatchObject({
      status: "running",
      statusLabel: "running",
      subtitle: "1 waiting for approval · 2 active",
      activeLaneId: "d3",
    });
    expect(on(got, "d2")).toMatchObject([
      { label: "Waiting for approval", meta: "Two", status: "paused", end: Infinity },
    ]);
    expect(on(got, "root").at(-1)).toMatchObject({ label: "Coordinating", status: "active" });

    const after = [
      handOver("d1", "one", "One", 2),
      own("one", "a1", "docs.read", 3, 4),
      own("one", "a2", "actions.send", 30, undefined, { status: "waiting" }),
    ];
    const split = build({ draft: draftOf(), steps: after, now: 40 });
    expect(on(split, "d1").map((t) => [t.label, t.start, t.end, t.status])).toEqual([
      ["One", 2, 30, "active"],
      ["Waiting for approval", 30, Infinity, "paused"],
    ]);

    const told = build({
      draft: draftOf(),
      steps: steps.slice(0, 2).concat(handOver("d3", "three", "Three", 2)),
      now: 12,
      hasPendingApproval: true,
      pendingApprovalTaskIds: ["one"],
    });
    expect(told).toMatchObject({ status: "running", subtitle: "1 waiting for approval · 1 active" });
    expect(on(told, "d1").at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused" });

    const writes = build({ draft: draftOf({ phase: "thinking" }), steps: [waits], now: 12 });
    expect(writes).toMatchObject({ status: "running", subtitle: "1 subtask waiting for approval" });
    expect(on(writes, "root").at(-1)).toMatchObject({ label: "Reasoning", status: "active" });

    const lead = build({
      draft: draftOf(),
      steps: steps.slice(0, 2),
      pendingApprovalTaskIds: ["root"],
      now: 12,
    });
    expect(lead).toMatchObject({ status: "running", subtitle: "1 waiting for approval · 1 active" });
    expect(on(lead, "root").at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused" });

    const both = [
      handOver("d1", "one", "One", 2),
      own("one", "a1", "docs.read", 3),
      own("one", "a2", "actions.send", 3, undefined, { status: "waiting" }),
    ];
    expect(build({ draft: draftOf(), steps: both, now: 12 }).status).toBe("running");

    for (const blocked of [
      build({ draft: draftOf({ phase: "activity" }), steps: [waits], now: 12 }),
      build({ draft: draftOf(), steps: steps.slice(0, 2), pendingApprovalTaskIds: ["one"], now: 12 }),
    ]) {
      expect(blocked).toMatchObject({
        status: "paused",
        statusLabel: "waiting",
        subtitle: undefined,
        currentTime: 12,
      });
      expect(on(blocked, "root").at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused" });
    }
  });

  it("keeps one on the same lane when its turn comes, and when the step that started it is no longer listed", () => {
    const lane = (over: Partial<RunSwimlaneInput>) =>
      build({ draft: draftOf(), now: 9, ...over }).lanes[1]!.id;
    const line = handOver("d1", undefined, "One", 1, undefined, { status: "queued", startedAt: undefined });
    const started = [
      handOver("d1", "one", "One", 4, undefined, { queuedAt: iso(1) }),
      own("one", "a1", "docs.read", 5),
    ];
    expect(lane({ steps: [line] })).toBe("d1");
    expect(lane({ steps: started })).toBe("d1");
    expect(
      lane({
        steps: started.slice(1),
        subagents: [info("one", "One", "running", { spawned_from_step_id: "d1" })],
      }),
    ).toBe("d1");
    const twice = [
      info("one", "One", "failed", { spawned_from_step_id: "d1" }),
      info("two", "Two", "running"),
    ];
    const again = build({
      steps: [own("one", "a1", "docs.read", 2, 3), handOver("d1", "two", "Two", 4)],
      subagents: twice,
      now: 9,
    });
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
    expect(
      build({ draft: draftOf({ started_at: iso(20) }), startedAt: iso(0), steps, now: 40 }).tasks.at(-1)!.end,
    ).toBe(Infinity);
    expect(
      build({
        draft: draftOf({ started_at: iso(20) }),
        startedAt: iso(0),
        steps: [step("a", "docs.read", 30, 31)],
        now: 60,
      }).tasks[0]!.end,
    ).toBe(10);
    expect(
      build({ startedAt: iso(10), steps: [step("a", "docs.read", 30, 31)], now: 60 }).tasks[0]!.end,
    ).toBe(20);
    expect(build({ steps, now: 40 })).toMatchObject({ startedAt: T0 + 30_000 });
    expect(startOf(build({ steps, now: 40 }))).toBe(0);
    const behind = build({ draft: draftOf(), steps, now: -60 });
    expect(behind.totalDuration).toBeGreaterThan(30);
  });

  const playhead = (got: RunSwimlane, now: number) => (T0 + now * 1000 - got.startedAt) / 1000;

  it.each([
    ["ahead", 300],
    ["behind", -300],
  ])("isn't misled by a clock that is five minutes %s", (_, skew) => {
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
    const got = build({
      draft: draftOf(),
      steps: [step("a", "docs.read", 1, 30), step("b", "sandbox.python", 32)],
      now: -260,
    });
    expect(got).toMatchObject({ runtimeSeconds: 32, currentTime: 32 });
    expect(playhead(got, -260)).toBe(32);
  });
});
