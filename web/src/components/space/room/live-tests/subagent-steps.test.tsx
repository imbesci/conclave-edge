import { act, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { type StreamDraft, type StreamEvent } from "@/lib/api";
import { FakeSocket } from "@/test/fake-socket";
import { open, frames, sent, snapshots, setTasks } from "./setup";

const childStep = (task: string, step_id: string, over: Partial<StreamEvent> = {}): Partial<StreamEvent> => ({
  kind: "activity",
  step_id,
  tool: "docs.read",
  label: step_id,
  role: "researcher",
  status: "running",
  agent_task_id: task,
  parent_task_id: "root",
  ...over,
});

it("lets a subagent add its steps without touching what the lead is at", () => {
  const lead: Partial<StreamEvent>[] = [
    { kind: "token", role: "lead", delta: "So far", seq: 1 },
    {
      kind: "activity",
      step_id: "d1",
      tool: "delegate.researcher",
      role: "lead",
      status: "running",
      agent_task_id: "root",
      child_task_id: "one",
      args_preview: "Find it",
    },
    { kind: "writing", role: "lead", tool: "sandbox.python", lines: 12, seq: 2 },
  ];
  const before = frames(...lead);
  const after = frames(
    ...lead,
    childStep("one", "s"),
    childStep("two", "s"),
    childStep("one", "s", { status: "done" }),
  );
  for (const key of ["role", "phase", "writing", "text", "thinking", "seq"] as const)
    expect(after[key], key).toEqual(before[key]);
  expect(after.phase).toBe("writing");
  expect(
    after.activities.slice(1).map((a) => [a.agent_task_id, a.parent_task_id, a.step_id, a.status]),
  ).toEqual([
    ["one", "root", "s", "done"],
    ["two", "root", "s", "running"],
  ]);
  expect(after.activities[0]!.child_task_id).toBe("one");
  expect(after.subagents).toMatchObject([
    { task_id: "one", role: "researcher", brief: "Find it", step_count: 1, status: "running" },
    { task_id: "two", role: "researcher", step_count: 1, status: "running" },
  ]);
  expect(frames(...lead, childStep("one", "s", { parent_task_id: undefined })).phase).toBe("writing");
  expect(frames(childStep("one", "s"))).toMatchObject({ role: "lead", activities: [{ role: "researcher" }] });
});

it("keeps each agent's own latest steps", () => {
  const many = Array.from({ length: 60 }, (_, i) => childStep("busy", `b${i}`));
  const got = frames(
    { kind: "activity", step_id: "r1", tool: "docs.read", role: "lead" },
    childStep("quiet", "q1"),
    ...many,
  );
  const ids = (task?: string) => got.activities.filter((a) => a.agent_task_id === task).map((a) => a.step_id);
  expect([ids(undefined), ids("quiet")]).toEqual([["r1"], ["q1"]]);
  expect(ids("busy")).toEqual(Array.from({ length: 40 }, (_, i) => `b${i + 20}`));
  expect(got.subagents?.find((s) => s.task_id === "busy")?.step_count).toBe(60);
});

it("keeps 200 steps in all, and drops the oldest of the agent with the most", () => {
  const of = (task: string, n: number) => Array.from({ length: n }, (_, i) => childStep(task, `${task}${i}`));
  const got = frames(...of("a", 39), ...["b", "c", "d", "e"].flatMap((t) => of(t, 40)), ...of("f", 3));
  const ids = (task: string) => got.activities.filter((a) => a.agent_task_id === task).map((a) => a.step_id);
  expect(got.activities).toHaveLength(200);
  expect(["a", "b", "c", "d", "e", "f"].map((t) => ids(t).length)).toEqual([39, 39, 39, 40, 40, 3]);
  expect([ids("b")[0], ids("c")[0], ids("d")[0]]).toEqual(["b1", "c1", "d0"]);
  expect(got.subagents?.find((s) => s.task_id === "b")?.step_count).toBe(40);
});

it("counts a step once, also when it changes after it has left the list", () => {
  const count = (d: StreamDraft) => d.subagents!.find((s) => s.task_id === "busy")!.step_count;
  const many = Array.from({ length: 50 }, (_, i) => childStep("busy", `b${i}`));
  const evicted = childStep("busy", "b0", { status: "done" });
  const got = frames(...many, evicted, childStep("busy", "b1", { status: "done" }), evicted);
  expect(got.activities).toHaveLength(40);
  expect(count(got)).toBe(50);
  expect(count(frames(...many, evicted, childStep("busy", "b50")))).toBe(51);

  const listed = many.slice(10).map(({ kind: _, ...a }) => a) as StreamDraft["activities"];
  const sub = { task_id: "busy", role: "researcher", status: "running", step_count: 50 };
  const snapshot: Partial<StreamEvent> = {
    kind: "snapshot",
    role: "lead",
    activities: listed,
    steers: [],
    subagents: [sub],
  };
  expect(count(frames(snapshot, { ...evicted, step_count: 50 }))).toBe(50);
  expect(count(frames(snapshot, childStep("busy", "b49", { status: "done" })))).toBe(50);
  expect(count(frames(snapshot, childStep("busy", "b50", { step_count: 51 })))).toBe(51);
});

it("keeps what a step was asked, and whom it was handed to, when an update leaves that out", () => {
  const start: Partial<StreamEvent> = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.researcher",
    role: "lead",
    status: "running",
    agent_task_id: "root",
    child_task_id: "one",
    args_preview: "Find it",
    detail: "Under way",
  };
  const update: Partial<StreamEvent> = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.researcher",
    role: "lead",
    status: "waiting",
    agent_task_id: "root",
  };
  const got = frames(start, update);
  expect(got.activities).toHaveLength(1);
  expect(got.activities[0]).toMatchObject({
    status: "waiting",
    args_preview: "Find it",
    child_task_id: "one",
  });
  expect(got.activities[0]!.detail, "how it stood before says nothing now").toBeUndefined();
  expect(got.subagents).toMatchObject([{ task_id: "one", brief: "Find it", status: "waiting" }]);
});

it("hears that a subagent ended, and takes a snapshot's word for how each one stands", () => {
  const sub = { task_id: "one", role: "researcher", status: "running", step_count: 3 };
  const snapshot: Partial<StreamEvent> = {
    kind: "snapshot",
    role: "lead",
    text: "Hi",
    activities: [],
    steers: [],
    subagents: [sub],
    phase: "token",
    seq: 4,
  };
  expect(frames(snapshot).subagents).toEqual([sub]);
  const ended: Partial<StreamEvent> = { kind: "subagent", child_task_id: "one", status: "failed" };
  expect(frames(snapshot, ended)).toMatchObject({
    role: "lead",
    text: "Hi",
    phase: "token",
    seq: 4,
    subagents: [{ status: "failed", step_count: 3 }],
  });
  const late = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.researcher",
    role: "lead",
    status: "running",
    child_task_id: "one",
  } as const;
  expect(frames(snapshot, ended, late).subagents![0]!.status).toBe("failed");
  expect(frames(snapshot, ended, { ...ended, status: "running" }).subagents![0]!.status).toBe("failed");
  expect(frames(snapshot, ended, { ...ended, status: "done" }).subagents![0]!.status).toBe("failed");
  expect(frames(ended), "it starts no live answer").toBeUndefined();
});

it("keeps a subagent's title, times and place in the run, whatever a later frame leaves out", () => {
  const [T0, T1, T2, T3, T4] = [0, 1, 2, 3, 4].map((s) => `2026-12-26T10:00:0${s}.000Z`);
  const title = "Build Q4 Credit Deck";
  const lead: Partial<StreamEvent> = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.subagent",
    label: title,
    role: "lead",
    agent_task_id: "root",
  };
  const began: Partial<StreamEvent>[] = [
    { kind: "snapshot", role: "lead", started_at: T0, activities: [], subagents: [] },
    { ...lead, status: "queued", title, queued_at: T1 },
    { ...lead, status: "running", title, started_at: T2, child_task_id: "one" },
    childStep("one", "s1", { role: "subagent", started_at: T3 }),
    childStep("one", "s1", { role: "subagent", status: "done", ended_at: T4 }),
    childStep("one", "s2", { role: "subagent" }),
  ];
  const sub = {
    task_id: "one",
    role: "subagent",
    title,
    spawned_from_step_id: "d1",
    queued_at: T1,
    started_at: T2,
    first_step_id: "s1",
    last_step_id: "s2",
    step_count: 2,
  };
  const live = frames(...began, { ...lead, status: "waiting" });
  expect(live.started_at, "a step's start isn't the run's").toBe(T0);
  expect(live.subagents).toMatchObject([{ ...sub, status: "waiting" }]);
  expect(live.subagents![0]!.ended_at).toBeUndefined();
  expect(live.activities).toMatchObject([
    { step_id: "d1", title, queued_at: T1, started_at: T2 },
    { step_id: "s1", started_at: T3, ended_at: T4 },
    { step_id: "s2" },
  ]);

  const done = { ...sub, status: "done", ended_at: T4 };
  expect(frames(...began, { ...lead, status: "done", ended_at: T4 }).subagents).toMatchObject([done]);
  const ended = [
    ...began,
    { kind: "subagent", child_task_id: "one", status: "done", ended_at: T4 },
  ] as Partial<StreamEvent>[];
  expect(frames(...ended).subagents).toMatchObject([done]);
  expect(frames(...ended, { ...lead, status: "done" }).subagents).toMatchObject([done]);

  const more = {
    ...lead,
    step_id: "d2",
    subagent: { ...sub, spawned_from_step_id: "d2", status: "running" },
  } as Partial<StreamEvent>;
  expect(frames(...ended, more).subagents).toMatchObject([
    { task_id: "one", status: "running", spawned_from_step_id: "d2" },
  ]);
  expect(frames(...ended, more).subagents![0]!.ended_at).toBeUndefined();
  expect(
    frames(...ended, {
      ...more,
      step_id: "d1",
      subagent: { ...sub, status: "running" },
    } as Partial<StreamEvent>).subagents,
  ).toMatchObject([done]);

  const full: Partial<StreamEvent> = {
    kind: "snapshot",
    role: "lead",
    started_at: T0,
    activities: live.activities,
    subagents: live.subagents,
  };
  expect(frames(full)).toMatchObject({
    started_at: T0,
    activities: live.activities,
    subagents: live.subagents,
  });
  const bare: Partial<StreamEvent> = {
    kind: "snapshot",
    role: "lead",
    activities: live.activities.map(({ title: _t, queued_at: _q, started_at: _s, ...a }) => a),
    subagents: [{ task_id: "one", role: "subagent", status: "running", step_count: 2 }],
  };
  const { last_step_id: _, ...kept } = sub;
  expect(frames(...began, bare)).toMatchObject({
    started_at: T0,
    activities: [{ title, started_at: T2 }, {}, {}],
    subagents: [kept],
  });
});

it("knows as much from the frames alone as from a snapshot, after every one of them", () => {
  expect(sent.map((f) => f.kind)).toEqual(["token", ...Array(5).fill("activity"), "subagent", "activity"]);
  const shown = ({ updatedAt: _u, subagentStepIds: _s, serverClockOffsetMs: _c, ...draft }: StreamDraft) => ({
    ...draft,
    subagents: draft.subagents ?? [],
  });
  sent.forEach((_, i) => {
    const live = frames(...sent.slice(0, i + 1));
    expect(shown(live), `after frame ${i}`).toEqual(shown(frames(snapshots[i]!)));
    expect(live.started_at).toBe(snapshots[i]!.started_at);
    expect(live.subagents ?? []).toEqual(snapshots[i]!.subagents);
  });
  const [sub] = frames(...sent).subagents!;
  expect(sub).toMatchObject({
    queued_at: sub!.started_at,
    ended_at: "2026-12-26T10:01:00+00:00",
    status: "done",
  });
});

it("takes core's word for a subagent, except that one that ended stays that way", () => {
  const [, start, , , waits, , ended, last] = sent;
  const late = frames(...sent, waits!).subagents![0]!;
  expect(late).toEqual(last!.subagent);
  const other = {
    ...last!,
    subagent: { ...last!.subagent!, status: "failed", ended_at: "2026-12-26T11:00:00+00:00" },
  };
  expect(frames(...sent, other).subagents![0]).toMatchObject({
    status: "done",
    ended_at: last!.subagent!.ended_at,
  });
  expect(frames(sent[0]!, ended!).subagents).toEqual([ended!.subagent]);
  expect(frames(ended!)).toBeUndefined();
  for (const f of [sent[0]!, start!]) expect(frames(f).started_at).toBe("2026-12-26T10:00:00+00:00");
  const steer: Partial<StreamEvent> = { kind: "steer", steer_id: "s", text: "Hm" };
  expect(frames(steer).started_at).toBeUndefined();
  expect(frames(steer, sent[0]!, { ...start!, run_started_at: "2026-12-26T12:00:00+00:00" }).started_at).toBe(
    sent[0]!.run_started_at,
  );
});

it("calls a step and its subagent what they were called first", () => {
  const line: Partial<StreamEvent> = {
    kind: "activity",
    step_id: "d1",
    tool: "delegate.subagent",
    role: "lead",
    agent_task_id: "root",
    child_task_id: "one",
  };
  const got = frames(
    line,
    { ...line, title: "First" },
    { ...line, title: "Second" },
    childStep("one", "s1", { title: "Third" }),
  );
  expect(got.activities.map((a) => a.title)).toEqual(["First", "Third"]);
  expect(got.subagents).toMatchObject([{ title: "First" }]);
  expect(
    frames(childStep("one", "s1", { title: "Third" }), { ...line, title: "First" }).subagents,
  ).toMatchObject([{ title: "Third" }]);
});

it("shows parallel subagents as cards in the live answer, while the lead goes on", async () => {
  setTasks([]);
  open();
  await waitFor(() => expect(FakeSocket.all.length).toBeGreaterThan(0));
  const say = (stream: object) =>
    act(async () =>
      FakeSocket.last().receive({ stream: { type: "stream", task_id: "t1", space_id: "s1", ...stream } }),
    );
  const start = (step_id: string, child: string) => ({
    kind: "activity",
    step_id,
    tool: "delegate.researcher",
    label: "Delegate to researcher",
    role: "lead",
    status: "running",
    agent_task_id: "t1",
    child_task_id: child,
    args_preview: `Task of ${child}`,
  });
  const work = (task: string, step_id: string) => ({ ...childStep(task, step_id), parent_task_id: "t1" });
  for (const ev of [
    start("d1", "one"),
    start("d2", "two"),
    work("one", "a1"),
    work("two", "b1"),
    work("one", "a2"),
  ])
    await say(ev);
  const heads = () =>
    screen.getAllByTestId("conclave-subagent").map((c) => c.querySelector("button")!.textContent);
  expect(heads()).toEqual(["ResearchTask of oneRunning· 2 steps", "ResearchTask of twoRunning· 1 step"]);
  await say({ kind: "token", delta: "The answer", seq: 9, role: "lead" });
  await say(work("two", "b2"));
  await say({ kind: "subagent", child_task_id: "one", status: "done" });
  expect(heads()).toEqual(["ResearchTask of oneDone· 2 steps", "ResearchTask of twoRunning· 2 steps"]);
  expect(screen.getByTestId("conclave-stream-card").textContent).toContain("The answer");
});
