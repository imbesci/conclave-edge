import { describe, expect, it } from "vitest";
import { type RunSwimlane } from "../swimlane-input";
import { T0, iso, draftOf, step, handOver, own, on, bars, links, build, REAL } from "./setup";

describe("leaving a run and coming back to it", () => {
  const prompt = "Here is my whole book";
  const live = { prompt, startedAt: iso(0), draft: draftOf({ phase: "thinking" }), steps: REAL, now: 66 };
  const firstBars = (got: RunSwimlane) =>
    on(got, "root")
      .slice(0, 2)
      .map((t) => [t.id, t.label, t.start, t.end, t.status]);

  it("has the same first bars from the live answer, from the saved run, and from a snapshot", () => {
    const watching = build(live);
    expect(firstBars(watching)[0]).toEqual(["root:start", "Reasoning", 0, 17.58, "done"]);
    const returned = build({ ...live, draft: undefined });
    const caughtUp = build({ ...live, draft: draftOf({ phase: "activity", started_at: iso(0) }) });
    for (const got of [returned, caughtUp]) {
      expect(firstBars(got)).toEqual(firstBars(watching));
      expect(got).toMatchObject({ startedAt: watching.startedAt, runtimeSeconds: 66, currentTime: 66 });
    }
  });

  it("has them still when the run is over", () => {
    const watching = build(live);
    const over = build({
      prompt,
      startedAt: iso(0),
      endedAt: iso(75),
      steps: REAL,
      runStatus: "done",
      fittedWidth: 75 * 16,
      now: 9999,
    });
    expect(firstBars(over)).toEqual(firstBars(watching));
    expect(over).toMatchObject({ runtimeSeconds: 75, totalDuration: 75, startedAt: watching.startedAt });
    const wide = build({
      prompt,
      startedAt: iso(0),
      endedAt: iso(75),
      steps: REAL,
      runStatus: "done",
      fittedWidth: 2000,
      now: 9999,
    });
    expect(firstBars(wide)[0]).toEqual(firstBars(watching)[0]);
    const narrow = build({
      prompt,
      startedAt: iso(0),
      endedAt: iso(75),
      steps: REAL,
      runStatus: "done",
      fittedWidth: 298,
      now: 9999,
    });
    expect(on(narrow, "root")[0]!.start).toBe(0);
  });

  it("starts at 0:00 whatever of the run is known, and never later than the run did", () => {
    const tail = build({ ...live, steps: REAL.slice(-5) });
    expect(on(tail, "root")[0]).toMatchObject({ start: 0, label: "Reasoning" });
    const bare = build({ steps: REAL, now: 66 });
    expect(bare.startedAt).toBe(T0 + 17_580);
    expect(on(bare, "root")[0]!.start).toBe(0);
  });
});

describe("the scale", () => {
  const at = (now: number, fittedWidth?: number) =>
    build({ draft: draftOf(), steps: [step("a", "docs.read", 0)], now, fittedWidth });

  it("of a live run is one of a few steps, by how long it has run", () => {
    expect([10, 180, 181, 480, 481, 1200, 1201, 3600].map((sec) => at(sec).pixelsPerSecond)).toEqual([
      16, 16, 8, 8, 4, 4, 2, 2,
    ]);
    expect(at(57)).toMatchObject({ fitToWidth: false, pixelsPerSecond: 16 });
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
    const night = 8 * 3600;
    const got = build({
      draft: draftOf(),
      steps: [step("a", "docs.read", 1, night - 5)],
      hasPendingApproval: true,
      now: night,
    });
    expect(got).toMatchObject({
      fitToWidth: true,
      pixelsPerSecond: undefined,
      status: "paused",
      runtimeSeconds: night,
    });
    expect(got.tasks.at(-1)).toMatchObject({ label: "Waiting for approval", end: Infinity });
  });

  it("fits finished runs, to the width there is", () => {
    expect(build({ runStatus: "done", durationMs: 8000 })).toMatchObject({
      fitToWidth: true,
      pixelsPerSecond: undefined,
    });
    const run = { steps: REAL, startedAt: iso(0), endedAt: iso(75), runStatus: "done" as const };
    expect(on(build({ ...run, fittedWidth: 1200 }), "root").length).toBeGreaterThan(
      on(build({ ...run, fittedWidth: 298 }), "root").length,
    );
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
      status: "done",
      statusLabel: "done",
      subtitle: undefined,
      runtimeSeconds: 340,
      totalDuration: 340,
      handoffsMetric: { completed: 2, total: 2 },
    });
  });

  it("closes what it never heard the end of the way the run ended", () => {
    const open = [
      handOver("d1", "one", "One", 2),
      own("one", "a1", "docs.read", 3),
      step("s", "sandbox.python", 4),
    ];
    const done = build({ steps: open, startedAt: iso(0), runStatus: "done" });
    expect(
      [...done.tasks.map((t) => t.status), ...done.lanes.map((l) => l.status)].every((s) => s === "done"),
    ).toBe(true);
    expect(done.tasks.map((t) => t.label).join()).not.toMatch(/Running|Reading/);
    for (const [runStatus, statusLabel] of [
      ["failed", "failed"],
      ["cancelled", "stopped"],
    ] as const) {
      const got = build({ steps: open, startedAt: iso(0), runStatus });
      expect(got).toMatchObject({ status: "error", statusLabel, subtitle: undefined });
      expect(got.lanes.map((l) => l.status)).toEqual(["error", "error"]);
      expect(got.tasks.every((t) => Number.isFinite(t.end))).toBe(true);
      expect(got.tasks.some((t) => t.label === "Synthesizing answer")).toBe(false);
    }
  });

  it("took as long as from its start to its end, not only what the model needed", () => {
    const long = [step("a", "docs.read", 1, 10), step("b", "actions.send", 10, 3600)];
    const got = build({
      steps: long,
      startedAt: iso(0),
      endedAt: iso(3605),
      runStatus: "done",
      durationMs: 20_000,
    });
    expect(got).toMatchObject({ runtimeSeconds: 3605, totalDuration: 3605 });
    for (const endedAt of [undefined, null, "soon", iso(-5)]) {
      expect(
        build({ steps: long, startedAt: iso(0), endedAt, runStatus: "done", durationMs: 20_000 })
          .runtimeSeconds,
      ).toBe(3600);
    }
  });

  it("ends with the answer, also after the agent's own last step", () => {
    const got = build({
      steps: [step("a", "docs.read", 1, 6)],
      startedAt: iso(0),
      endedAt: iso(20),
      runStatus: "done",
    });
    expect(got.tasks.map((t) => [t.label, t.start, t.end, t.status])).toEqual([
      ["Read 1 source", 0, expect.closeTo(7.6, 1), "done"],
      ["Answered", expect.closeTo(7.6, 1), 20, "done"],
    ]);
    const brief = { steps: [step("a", "docs.read", 1, 19)], startedAt: iso(0), endedAt: iso(20) };
    expect(bars(build({ ...brief, runStatus: "done" }))).toEqual([["Read 1 source", 0, 20]]);
    expect(
      bars(
        build({
          steps: [step("a", "docs.read", 1, 6)],
          startedAt: iso(0),
          endedAt: iso(20),
          runStatus: "failed",
        }),
      ),
    ).toEqual([["Read 1 source", 0, 20]]);
  });

  it("shows a bar for one that took no steps", () => {
    expect(build({ runStatus: "done", durationMs: 8000 })).toMatchObject({
      tasks: [{ label: "Answered", start: 0, end: 8, status: "done" }],
    });
    expect(build({ runStatus: "cancelled" })).toMatchObject({
      tasks: [{ label: "Stopped", status: "error" }],
      statusLabel: "stopped",
    });
  });
});
