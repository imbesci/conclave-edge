import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, ApiError, clearClientCaches, getServerClockOffsetMs, observeServerTime, req, type RunState } from "./api";
import {
  clearRunStore, getRunSnapshot, isRunUnavailable, MAX_IDLE_RUNS, POLL_MS, retryRun, SETTLE_TRIES, STREAMING_POLL_MS,
  subscribeRunState, useRunState, type RunInterest,
} from "./run-store";

const stateOf = (id: string, status: string, over: Partial<RunState> = {}): RunState => ({
  task_id: id, status, requested_by: "ana", role: "lead",
  workflow: { phase: status, activations: 1, pendingApprovals: 0, steps: [] },
  ...over,
});

let asked: string[] = [];
let answer: (id: string) => Promise<RunState>;
let stops: (() => void)[] = [];
let tab: DocumentVisibilityState = "visible";
const say = (status: string) => (answer = async (id) => stateOf(id, status));
const fail = (err: Error) => (answer = async () => { throw err; });
const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
function follow(id: string, interest: RunInterest = { active: true }) {
  const heard = vi.fn();
  const stop = subscribeRunState(id, interest, heard);
  stops.push(stop);
  return { heard, stop };
}
function look(next: DocumentVisibilityState) {
  tab = next;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  tab = "visible";
  say("running");
  clearClientCaches();
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => tab);
  vi.spyOn(api, "run").mockImplementation((id) => { asked.push(id); return answer(id); });
});
afterEach(() => {
  stops.forEach((stop) => stop());
  stops = [];
  clearRunStore();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("asks once for all who want to know the same, and stops with the last of them", async () => {
  const [a, b] = [follow("r"), follow("r")];
  follow("other");
  expect(asked).toEqual(["r", "other"]);
  await wait(0);
  expect([a.heard, b.heard].map((f) => f.mock.calls.length)).toEqual([1, 1]);
  await wait(POLL_MS);
  expect(asked.filter((id) => id === "r")).toHaveLength(2);
  a.stop();
  await wait(POLL_MS);
  expect(asked.filter((id) => id === "r")).toHaveLength(3);
  expect(a.heard).toHaveBeenCalledTimes(2);
  b.stop();
  await wait(60_000);
  expect(asked.filter((id) => id === "r")).toHaveLength(3);
});

it("goes at the pace of whoever needs it most, and slowly while the answer streams", async () => {
  follow("r", { active: true, streaming: true });
  await wait(STREAMING_POLL_MS - 1);
  expect(asked).toHaveLength(1);
  await wait(1);
  expect(asked).toHaveLength(2);
  const fast = follow("r");
  await wait(0);
  await wait(POLL_MS);
  expect(asked).toHaveLength(4);
  fast.stop();
  await wait(POLL_MS + STREAMING_POLL_MS);
  expect(asked.length).toBeLessThanOrEqual(6);
});

it.each(["done", "completed", "failed", "cancelled", "canceled"])("asks no more once a run is %s, also not for the next who looks", async (status) => {
  say(status);
  follow("r");
  await wait(60_000);
  expect(asked).toHaveLength(1);
  follow("r").stop();
  expect(asked).toHaveLength(1);
  expect(getRunSnapshot("r")!.status).toBe(status);
});

it("gives a run that just ended a few chances to be saved as such", async () => {
  follow("r", { settle: true });
  await wait(60_000);
  expect(asked).toHaveLength(SETTLE_TRIES);
});

it("gives an ended run whose workflow came back null SETTLE_TRIES chances, then stops until looked at again", async () => {
  answer = async (id) => stateOf(id, "done", { workflow: null });
  const first = follow("r", { settle: true });
  await wait(60_000);
  expect(asked).toHaveLength(SETTLE_TRIES);
  first.stop();

  // When the agents service recovers, a fresh look gets the saved steps and settles at once.
  let calls = 0;
  answer = async (id) => {
    calls += 1;
    return calls === 1
      ? stateOf(id, "done", { workflow: null })
      : stateOf(id, "done", { workflow: { phase: "done", activations: 1, pendingApprovals: 0, steps: [] } });
  };
  follow("r", { settle: true });
  await wait(60_000);
  expect(calls).toBe(2);
  expect(getRunSnapshot("r")?.workflow).not.toBeNull();
  // Now truly settled: another subscriber does not refetch.
  follow("r", { settle: true }).stop();
  expect(calls).toBe(2);
});

it("waits before it asks for a run that is only scrolled past", async () => {
  follow("gone", { settle: true, initialDelayMs: 180 }).stop();
  follow("r", { settle: true, initialDelayMs: 180 });
  await wait(179);
  expect(asked).toEqual([]);
  await wait(1);
  expect(asked).toEqual(["r"]);
});

it.each([401, 403, 404])("takes %i for an answer", async (status) => {
  fail(new ApiError(status, "No"));
  const { heard } = follow("r");
  await wait(120_000);
  expect(heard).toHaveBeenCalledTimes(1);
  expect(isRunUnavailable("r")).toBe(true);
  follow("r");
  look("hidden");
  look("visible");
  await wait(120_000);
  expect(asked).toHaveLength(1);

  say("running");
  retryRun("r");
  await wait(0);
  expect(asked).toHaveLength(2);
  expect(isRunUnavailable("r")).toBe(false);
  expect(getRunSnapshot("r")!.status).toBe("running");
});

it.each([["the server has a problem", new ApiError(500, "Oops")], ["there is no connection", new TypeError("Failed to fetch")]])(
  "asks less and less often while %s, and as before when that is over",
  async (_, err) => {
    fail(err);
    follow("r");
    await wait(0);
    for (const [i, ms] of [4000, 8000, 16_000, 30_000, 30_000].entries()) {
      await wait(ms - 1);
      expect(asked, `before ${ms}`).toHaveLength(i + 1);
      if (i === 1) follow("r"); // one more who looks changes nothing
      await wait(1);
      expect(asked, `after ${ms}`).toHaveLength(i + 2);
    }
    say("running");
    await wait(30_000);
    expect(asked).toHaveLength(7);
    await wait(POLL_MS);
    expect(asked).toHaveLength(8);
    fail(err);
    await wait(POLL_MS);
    expect(asked).toHaveLength(9);
    await wait(4000);
    expect(asked, "starts over at 4s").toHaveLength(10);
  },
);

it("rests while nobody sees the tab, and asks at once when somebody does", async () => {
  const added = vi.spyOn(document, "addEventListener");
  const removed = vi.spyOn(document, "removeEventListener");
  const { stop } = follow("r");
  follow("s").stop();
  await wait(0);
  look("hidden");
  await wait(120_000);
  expect(asked).toEqual(["r", "s"]);
  look("visible");
  expect(asked).toEqual(["r", "s", "r"]);
  await wait(POLL_MS);
  expect(asked).toHaveLength(4);
  stop();
  const count = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter(([type]) => type === "visibilitychange").length;
  expect([count(added), count(removed)]).toEqual([1, 1]);
  look("hidden");
  look("visible");
  expect(asked).toHaveLength(4);
});

it("forgets everything when someone else signs in, and what was asked for the one before", async () => {
  let reply!: (s: RunState) => void;
  answer = () => new Promise((r) => (reply = r));
  const { heard } = follow("r");
  clearClientCaches();
  say("running");
  reply(stateOf("r", "done"));
  await act(async () => Promise.resolve());
  expect(getRunSnapshot("r")).toBeUndefined();
  heard.mockClear();
  await wait(0);
  expect(asked).toHaveLength(2); // still on screen, so asked for anew
  expect(getRunSnapshot("r")!.status).toBe("running");
  expect(heard).toHaveBeenCalledTimes(1);
});

it("keeps only so many runs that nobody looks at", async () => {
  say("done");
  follow("kept");
  for (let i = 0; i < MAX_IDLE_RUNS + 10; i++) {
    const { stop } = follow(`r${i}`);
    await wait(0);
    stop();
  }
  const has = (id: string) => getRunSnapshot(id) !== undefined;
  expect([has("kept"), has("r0"), has("r9"), has("r10"), has(`r${MAX_IDLE_RUNS + 9}`)]).toEqual([true, false, false, true, true]);
});

it("shows only the run it is for, whatever comes in late", async () => {
  const replies: Record<string, (s: RunState) => void> = {};
  answer = (id) => new Promise((r) => (replies[id] = r));
  let draws = 0;
  const view = renderHook(({ id }) => { draws++; return useRunState(id, { active: true }); }, { initialProps: { id: "a" } });
  view.rerender({ id: "b" });
  const before = draws;
  await act(async () => replies.a!(stateOf("a", "running")));
  expect(view.result.current).toBeUndefined();
  expect(draws).toBe(before);
  await act(async () => replies.b!(stateOf("b", "done")));
  expect(view.result.current!.task_id).toBe("b");
  view.unmount();
  await wait(60_000);
  expect(asked).toEqual(["a", "b"]);
});

it("lets go of a run whose answer comes after it left the screen", async () => {
  let reply!: (s: RunState) => void;
  answer = () => new Promise((r) => (reply = r));
  const { unmount } = renderHook(() => useRunState("r", { active: true }));
  unmount();
  await act(async () => reply(stateOf("r", "running")));
  await wait(60_000);
  expect(asked).toHaveLength(1);
});

it("learns the server's time from runs and from any answer, the exact one first", async () => {
  vi.setSystemTime("2026-12-26T10:05:00Z");
  expect(getServerClockOffsetMs()).toBeUndefined();
  const dated = (headers: HeadersInit) => vi.stubGlobal("fetch", async () => new Response("{}", { headers }));
  dated({ date: "Sat, 26 Dec 2026 08:00:00 GMT", age: "7200" });
  await req("GET", "/api/me");
  expect(getServerClockOffsetMs(), "one from a cache is old").toBeUndefined();
  dated({ date: "Sat, 26 Dec 2026 10:00:00 GMT" });
  await req("GET", "/api/me");
  expect(getServerClockOffsetMs()).toBe(-299_500);
  answer = async (id) => stateOf(id, "running", { server_time: "2026-12-26T10:00:00.120+00:00" });
  follow("r");
  await wait(0);
  expect(getServerClockOffsetMs()).toBe(-299_880);
  // Neither whole seconds nor the time an answer took move it. A clock that was set does.
  await req("GET", "/api/me");
  observeServerTime("2026-12-26T10:00:00.050Z");
  observeServerTime("no time");
  expect(getServerClockOffsetMs()).toBe(-299_880);
  observeServerTime("2026-12-26T10:05:00Z");
  expect(getServerClockOffsetMs()).toBe(0);
  clearClientCaches();
  expect(getServerClockOffsetMs()).toBeUndefined();
});
