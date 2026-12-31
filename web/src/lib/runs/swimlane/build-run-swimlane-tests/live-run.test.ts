import { describe, expect, it } from "vitest";
import type { RunStep } from "../../steps/run-step";
import { oneLine } from "../waits";
import { T0, iso, draftOf, step, bars, build } from "./setup";

describe("title", () => {
  it("is the prompt on one line, cut between words", () => {
    expect(build({ prompt: "  Compare\n\n Q4   leverage " }).title).toBe("Compare Q4 leverage");
    const long = build({
      prompt: "Summarize the key financial highlights, risks, and open questions across the files",
    }).title;
    expect(long).toBe("Summarize the key financial highlights, risks, and open…");
    expect(long.length).toBeLessThanOrEqual(56);
    expect(build({ prompt: "  " }).title).toBe("Agent run");
    expect(oneLine(`${"x".repeat(8)}😀 more`, 10)).toBe(`${"x".repeat(8)}…`);
  });
});

describe("a live run of one agent", () => {
  it("shows what the agent is at before its first step", () => {
    const got = build({ draft: draftOf({ phase: "thinking" }), now: 4 });
    expect(got.lanes).toMatchObject([
      { id: "root", name: "Agent", tone: "blue", glyph: "plus", status: "active" },
    ]);
    expect(got.lanes[0]!.role).toBeUndefined();
    expect(got.tasks).toMatchObject([{ label: "Reasoning", start: 0, end: Infinity, status: "active" }]);
    expect(got.tasks[0]!.source).toBeUndefined();
    expect(got).toMatchObject({
      status: "running",
      statusLabel: "running",
      startedAt: T0,
      runtimeSeconds: 4,
      handoffs: [],
      activeLaneId: "root",
    });
    expect(got.totalDuration).toBeGreaterThan(4);
    expect(got.subtitle).toBeUndefined();
    expect(got.handoffsMetric).toBeUndefined();
    const writing = build({
      draft: draftOf({ phase: "writing", writing: { tool: "sandbox.python", lines: 40 } }),
    });
    expect(writing.tasks[0]!.label).toBe("Writing code · 40 lines");
  });

  it("keeps the time before the first step as a bar, once that step is there", () => {
    const first = [step("a", "docs.search", 17.6, 17.7)];
    const got = build({ draft: draftOf({ phase: "thinking" }), steps: first, now: 40 });
    expect(got.tasks[0]).toMatchObject({
      id: "root:start",
      label: "Reasoning",
      start: 0,
      end: 17.6,
      status: "done",
    });
    expect(bars(got).map((b) => b[0])).toEqual(["Reasoning", "Searched research", "Reasoning"]);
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
    expect(bars(soon)).toEqual([
      ["Reasoning", 0, 20],
      ["Writing", 20, Infinity],
    ]);
    expect(soon.tasks[1]!.meta).toContain("Searched research");
    const later = build({ draft: draftOf({ phase: "token" }), steps, now: 45 });
    expect(bars(later).map((b) => b[0])).toEqual(["Reasoning", "Searched research", "Writing"]);
    expect(later.tasks[2]).toMatchObject({ id: "root:phase", end: Infinity, status: "active" });
  });

  it("is paused while it waits for a person", () => {
    const waits = build({ steps: [step("a", "actions.send", 1, undefined, { status: "waiting" })] });
    expect(waits).toMatchObject({ status: "paused", statusLabel: "waiting", subtitle: undefined });
    expect(waits.tasks.at(-1)).toMatchObject({
      label: "Waiting for approval",
      status: "paused",
      end: Infinity,
    });
    const asked = build({ hasPendingApproval: true, steps: [step("a", "docs.read", 1, 2)], now: 30 });
    expect(asked).toMatchObject({ status: "paused", statusLabel: "waiting" });
    expect(asked.tasks.at(-1)).toMatchObject({ label: "Waiting for approval", status: "paused" });
    expect(build({ hasPendingApproval: true, runStatus: "done" })).toMatchObject({
      status: "done",
      statusLabel: "done",
    });
  });

  it("places steps without times one after the other, and names the files they used", () => {
    const bare = (id: string, tool: string, args?: string): RunStep => ({
      id,
      tool,
      label: id,
      status: "done",
      taskId: "root",
      args,
    });
    const got = build({
      draft: draftOf(),
      steps: [bare("a", "room_files.read", "artifact_id=art_1"), bare("b", "sandbox.python")],
      files: [
        {
          artifact_id: "art_1",
          name: "q4.pdf",
          kind: "pdf",
          size_bytes: 1,
          created_at: iso(0),
          task_id: null,
        },
      ],
      now: 2,
    });
    expect(got.tasks).toHaveLength(1);
    expect(got.tasks[0]).toMatchObject({ start: 0, end: Infinity });
    expect(got.tasks[0]!.meta).toContain("q4.pdf");
  });
});
