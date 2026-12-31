import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { adminParts, runsApi, type RunningAgent } from "@/lib/account/access";
import { ApiError, type Person } from "@/lib/api";
import { AdminRunsTab } from "./AdminRunsTab";

const run = (id: string, more: Partial<RunningAgent> = {}): RunningAgent => ({
  task_id: id,
  requested_by: "ana",
  requested_by_name: "Ana Reyes",
  unattended: false,
  purpose: "chat",
  created_at: "2026-12-27T10:00:00Z",
  space_name: null,
  space_kind: "private",
  division_name: null,
  model_id: null,
  subagents: 0,
  can_open: false,
  prompt: null,
  state: "working",
  age_seconds: 90,
  quiet_seconds: 5,
  steps: 3,
  tool: "sandbox.python",
  tool_status: "running",
  ...more,
});
let list: ReturnType<typeof vi.spyOn>;
const answer = (...runs: RunningAgent[]) =>
  list.mockResolvedValue({ runs, more: false, agents_reachable: true });
const wait = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const rows = () => screen.getAllByRole("group");

beforeEach(() => {
  vi.useFakeTimers();
  list = vi.spyOn(runsApi, "running");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("lists runs with those that hang first, and keeps up", async () => {
  answer(
    run("t_old", { age_seconds: 9000 }),
    run("t_hung", { state: "lost", quiet_seconds: 700, requested_by_name: "Ben Okafor" }),
  );
  render(<AdminRunsTab />);
  await wait();
  expect(rows().map((r) => r.dataset.runState)).toEqual(["lost", "working"]);
  expect(rows()[0]!.textContent).toContain("Ben Okafor");
  expect(rows()[0]!.textContent).toContain("last step 11 min ago");
  expect(within(rows()[0]!).getByText("Not responding")).toBeTruthy();
  answer(run("t_old"));
  await wait(5000);
  expect(rows()).toHaveLength(1);
});

it("says how long nothing has come from a run, as a long step isn't one that hangs", async () => {
  answer(
    run("t_long", { state: "quiet", quiet_seconds: 720 }),
    run("t_new", { state: "not_started", steps: 0, quiet_seconds: 400 }),
  );
  render(<AdminRunsTab />);
  await wait();
  expect(screen.getByText("No news for 12 min")).toBeTruthy();
  expect(screen.getByText("Not started yet")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("2 may need attention");
});

it("shows a prompt and details only where they may be read", async () => {
  const open = vi.fn();
  answer(
    run("t_a"),
    run("t_b", { can_open: true, prompt: "Price the bond", space_name: "Desk", age_seconds: 10 }),
  );
  render(<AdminRunsTab onOpenTask={open} />);
  await wait();
  const [hidden, shown] = rows() as [HTMLElement, HTMLElement];
  expect(hidden.textContent).toContain("Prompt hidden");
  expect(hidden.textContent).toContain("Private room");
  expect(within(hidden).queryByRole("button", { name: "Details" })).toBeNull();
  fireEvent.click(within(shown).getByRole("button", { name: "Details" }));
  expect(open).toHaveBeenCalledWith("t_b");
  fireEvent.change(screen.getByLabelText("Search running agents"), { target: { value: "bond" } });
  expect(rows()).toHaveLength(1);
});

it("stops a run only after asking, and doesn't list it again", async () => {
  answer(run("t_a"), run("t_b", { age_seconds: 10 }));
  const stop = vi.spyOn(runsApi, "stop").mockResolvedValue({ stopped: true, agent_told: true });
  render(<AdminRunsTab />);
  await wait();
  fireEvent.click(within(rows()[0]!).getByRole("button", { name: "Stop" }));
  expect(stop).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Reason for stopping"), { target: { value: " It hangs " } });
  await wait(5000);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Stop run" })));
  expect(stop).toHaveBeenCalledWith("t_a", "It hangs");
  await wait(5000);
  expect(rows()).toHaveLength(1);
  expect(rows()[0]!.textContent).toContain("t_b");
});

it("keeps the run when stopping fails, and lets it go when it had ended by itself", async () => {
  answer(run("t_a"));
  const stop = vi.spyOn(runsApi, "stop").mockRejectedValueOnce(new ApiError(502, "Away"));
  render(<AdminRunsTab />);
  await wait();
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  const press = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Stop run" })));
  await press();
  expect(rows()).toHaveLength(1);
  stop.mockRejectedValueOnce(new ApiError(409, "this run is already over"));
  await press();
  expect(screen.queryAllByRole("group")).toHaveLength(0);
});

it("says so when it can't tell which runs hang, or can't refresh", async () => {
  list.mockResolvedValue({
    runs: [run("t_a", { state: "unknown", quiet_seconds: null })],
    more: false,
    agents_reachable: false,
  });
  render(<AdminRunsTab />);
  await wait();
  expect(screen.getByText(/isn’t answering/)).toBeTruthy();
  list.mockRejectedValue(new Error("Offline."));
  await wait(5000);
  expect(screen.getByRole("alert").textContent).toContain("Offline.");
  expect(rows()).toHaveLength(1);
});

it("opens only for the permission of its own", () => {
  const holding = (permission: string) =>
    ({ permissions: [{ permission, scopes: ["*"] }] }) as unknown as Person;
  expect(adminParts(holding("runs.manage")).runs).toBe(true);
  expect(adminParts(holding("models.manage")).runs).toBe(false);
});
