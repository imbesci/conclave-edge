import { expect } from "vitest";
import type { StreamDraft } from "../../../api";
import type { RunStep } from "../../steps/run-step";
import { buildRunSwimlane } from "../build-run-swimlane";
import { type RunSwimlane, type RunSwimlaneInput } from "../swimlane-input";

export const T0 = Date.parse("2026-12-26T10:00:00.000Z");

export const iso = (sec: number) => new Date(T0 + sec * 1000).toISOString();

export const WIDTH = 438;

export const draftOf = (over: Partial<StreamDraft> = {}): StreamDraft => ({
  task_id: "root",
  role: "lead",
  text: "",
  thinking: "",
  activities: [],
  steers: [],
  seq: 0,
  started_at: iso(0),
  ...over,
});

export const step = (
  id: string,
  tool: string,
  from: number,
  to?: number,
  over: Partial<RunStep> = {},
): RunStep => ({
  id,
  tool,
  label: id,
  taskId: "root",
  status: to === undefined ? "running" : "done",
  startedAt: iso(from),
  endedAt: to === undefined ? undefined : iso(to),
  ...over,
});

export const handOver = (
  id: string,
  child: string | undefined,
  title: string,
  from: number,
  to?: number,
  over: Partial<RunStep> = {},
) =>
  step(id, "delegate.subagent", from, to, {
    childTaskId: child,
    title,
    label: title,
    queuedAt: iso(from),
    ...over,
  });

export const own = (
  child: string,
  id: string,
  tool: string,
  from: number,
  to?: number,
  over: Partial<RunStep> = {},
) => step(id, tool, from, to, { taskId: child, parentTaskId: "root", role: "subagent", ...over });

export const on = (got: RunSwimlane, lane: string) => got.tasks.filter((t) => t.laneId === lane);

export const bars = (got: RunSwimlane, lane = "root") => on(got, lane).map((t) => [t.label, t.start, t.end]);

export const links = (got: RunSwimlane) =>
  got.handoffs.map((h) => [h.id, h.fromTaskId, h.toTaskId, h.status]);

export const labelWidth = (t: { label: string; source?: string }) =>
  Math.min(208, 30 + (t.source ? 21 : 0) + t.label.length * 7.2);

export function build(over: Partial<RunSwimlaneInput> & { now?: number }): RunSwimlane {
  const { now = 10, ...input } = over;
  const got = buildRunSwimlane({
    rootTaskId: "root",
    steps: [],
    runStatus: "running",
    nowMs: T0 + now * 1000,
    fittedWidth: WIDTH,
    ...input,
  });
  const ids = got.tasks.map((t) => t.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(got.handoffs.filter((h) => !ids.includes(h.fromTaskId) || !ids.includes(h.toTaskId))).toEqual([]);
  for (const lane of got.lanes)
    expect(
      got.tasks.some((t) => t.laneId === lane.id),
      lane.name,
    ).toBe(true);
  for (const t of got.tasks) {
    expect(t.start).toBeGreaterThanOrEqual(0);
    expect(t.end).toBeGreaterThan(t.start);
  }
  for (const lane of got.lanes) {
    on(got, lane.id).forEach((t, i, all) => {
      if (i > 0)
        expect(t.start, `${lane.name}: ${t.label} after ${all[i - 1]!.label}`).toBeGreaterThanOrEqual(
          all[i - 1]!.end - 1e-6,
        );
    });
  }
  const lead = on(got, "root");
  expect(lead[0]!.start).toBe(0);
  lead.forEach((t, i) => {
    if (i > 0) expect(t.start, `${t.label} after ${lead[i - 1]!.label}`).toBeCloseTo(lead[i - 1]!.end, 6);
  });
  const pps = got.pixelsPerSecond ?? (input.fittedWidth ?? WIDTH) / got.totalDuration;
  if (lead.length > 1) {
    for (const t of lead.filter((b) => Number.isFinite(b.end) && b.status !== "paused")) {
      expect(
        (t.end - t.start) * pps,
        `"${t.label}" is ${Math.round((t.end - t.start) * pps)}px`,
      ).toBeGreaterThanOrEqual(labelWidth(t) * 0.97);
    }
  }
  const words = JSON.stringify([
    got.subtitle,
    got.lanes.map((l) => [l.name, l.role]),
    got.tasks.map((t) => [t.label, t.meta]),
  ]);
  expect(words).not.toMatch(/\b(Lead|Coordinator|Assistant|Subagents?|Analyst|Researcher|Reviewer)\b/i);
  return got;
}

export const REAL: RunStep[] = [
  ...[0, 1, 2, 3, 4, 5].map((i) =>
    step(`r${i}`, "room_files.read", 17.58 + i / 1000, 17.66, { args: `artifact=art_${i}` }),
  ),
  step("r6", "room_files.read", 25.77, 25.8, { args: "artifact=art_6" }),
  step("i1", "sandbox.office_inspect", 25.79, 26.33),
  step("i2", "sandbox.office_inspect", 25.79, 26.14),
  step("q1", "store1.query", 25.79, 25.89, { status: "failed", error: "No such column" }),
  step("q2", "store1.query", 25.8, 25.93),
  step("c1", "crm.search", 25.8, 25.88),
  ...[0, 1, 2, 3, 4, 5].map((i) =>
    step(`w${i}`, i ? "store1.search" : "store1.query", 37.77 + i / 100, 37.94),
  ),
  step("q3", "store1.query", 44.87, 44.95),
  ...[0, 1, 2, 3].map((i) =>
    step(`l${i}`, "sandbox.load_data", 44.89 + i / 1000, 45.31, { args: `path=data/desk_${i}.csv` }),
  ),
  ...[0, 1, 2, 3].map((i) => step(`x${i}`, "store1.query", 50.58 + i / 1000, 50.74)),
  step("y0", "store1.query", 55.37, 55.47),
  step("y1", "store1.query", 55.38, 55.48),
  step("z0", "docs.search", 58.43, 58.55),
];
