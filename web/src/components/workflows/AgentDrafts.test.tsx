import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, type Person, type Skill, type Space, type WorkflowAgent, type WorkflowRun } from "@/lib/api";
import { routePath } from "@/lib/navigation/route-path";
import { parseRoute } from "@/lib/navigation/parse-route";
import { SkillsView } from "../skills/SkillsView";
import { WorkflowsView } from "./WorkflowsView";

const me = { principal_id: "ivy", display_name: "Ivy", permissions: [] } as unknown as Person;
const workflow = (over: Partial<WorkflowAgent>) =>
  ({
    workflow_id: "wf_1",
    slug: "w",
    name: "Weekly review",
    description: "",
    scope: "user",
    run_as: "owner",
    instructions: "Check the covenants",
    allowed_tools: [],
    write_policy: "propose_writes",
    approver_mode: "owner",
    output_mode: "room",
    model_id: "",
    thinking_level: "",
    enabled: false,
    version: 1,
    triggers: [],
    owner_principal_id: "ivy",
    ...over,
  }) as WorkflowAgent;

beforeEach(() => {
  vi.restoreAllMocks();
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.spyOn(api, "eventSources").mockResolvedValue([]);
  vi.spyOn(api, "busEvents").mockResolvedValue([]);
  vi.spyOn(api, "divisions").mockResolvedValue([]);
});

afterEach(cleanup);

it("shows what an agent's workflow would do before it is turned on", async () => {
  vi.spyOn(api, "workflows").mockResolvedValue([
    workflow({ agent_made_for: "Ivy" }),
    workflow({ workflow_id: "wf_2", name: "Mine", instructions: "By hand" }),
    workflow({
      workflow_id: "wf_3",
      name: "Paused later",
      instructions: "Known already",
      agent_made_for: "Ivy",
      version: 3,
    }),
  ]);
  const patch = vi.spyOn(api, "patchWorkflow").mockResolvedValue({} as WorkflowAgent);
  const { container } = render(
    <WorkflowsView me={me} spaces={[]} onOpenSpace={() => {}} focusWorkflowId="wf_1" />,
  );
  await screen.findByText("Weekly review");
  const card = within(container.querySelector<HTMLElement>("[data-workflow-id=wf_1]")!);
  expect(card.getByText(/Written by an agent for Ivy/)).toBeTruthy();
  expect(card.getByText("Check the covenants")).toBeTruthy();
  expect((card.getByRole("button", { name: /Run now/ }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByText("By hand")).toBeNull();
  const paused = within(container.querySelector<HTMLElement>("[data-workflow-id=wf_3]")!);
  expect(paused.getByRole("button", { name: "Resume" })).toBeTruthy();
  expect(paused.queryByText("Known already")).toBeNull();
  await waitFor(() => expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled());
  fireEvent.click(card.getByRole("button", { name: "Turn on" }));
  expect(patch).toHaveBeenCalledWith("wf_1", { enabled: true });
});

it("asks to review an agent's skill before it is turned on", async () => {
  vi.spyOn(api, "skills").mockResolvedValue([
    {
      skill_id: "skl_1",
      slug: "covenants",
      scope: "personal",
      division_id: null,
      owner_id: "ivy",
      kind: "skill",
      name: "Covenants",
      description: "",
      instructions: "Check {{loan}}",
      parameters: [],
      preferred_role: "lead",
      tags: [],
      enabled: false,
      created_by: "ivy",
      created_at: "",
      updated_at: "",
      can_manage: true,
      agent_made_for: "Ivy",
    } as Skill,
  ]);
  render(<SkillsView me={me} spaces={[]} onUseSkill={() => {}} />);
  await screen.findByText(/Written by an agent for Ivy/);
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  expect(screen.getByDisplayValue("Check {{loan}}")).toBeTruthy();
  expect((screen.getByRole("checkbox", { name: /Enabled/ }) as HTMLInputElement).checked).toBe(false);
});

it("has a link to one workflow", () => {
  expect(parseRoute("/workflows/wf_1")).toEqual({ view: "workflows", workflowId: "wf_1" });
  expect(routePath({ view: "workflows", workflowId: "wf_1" })).toBe("/workflows/wf_1");
});

const skill = (over: Partial<Skill>) =>
  ({
    skill_id: "skl_1",
    slug: "covenants",
    scope: "personal",
    division_id: null,
    owner_id: "ivy",
    kind: "skill",
    name: "Covenants",
    description: "",
    instructions: "Check {{loan}}",
    parameters: [{ name: "loan", label: "Loan", type: "text", required: true }],
    preferred_role: "lead",
    tags: [],
    enabled: true,
    created_by: "ivy",
    created_at: "",
    updated_at: "",
    can_manage: true,
    ...over,
  }) as Skill;
const spaces = [
  { space_id: "room", name: "Deal room", kind: "private", member: true },
  { space_id: "credit", name: "Credit", kind: "division", division_id: "credit", member: true },
  { space_id: "equity", name: "Equity", kind: "division", division_id: "equity", member: true },
  { space_id: "mine", name: "My session", kind: "personal", member: true },
  { space_id: "old", name: "Closed", kind: "personal", member: true, archived_at: "2026-01-01" },
] as unknown as Space[];

it.each([
  [{ scope: "personal" }, ["mine"]],
  [{ scope: "division", division_id: "credit" }, ["credit"]],
  [{ scope: "global" }, ["room", "credit", "equity", "mine"]],
] as [Partial<Skill>, string[]][])(
  "asks only where to use a skill, and then goes there: %o",
  async (over, offered) => {
    const it = skill(over);
    vi.spyOn(api, "skills").mockResolvedValue([it]);
    const run = vi.spyOn(api, "runSkill");
    const onUseSkill = vi.fn();
    render(<SkillsView me={me} spaces={spaces} onUseSkill={onUseSkill} />);
    fireEvent.click(await screen.findByRole("button", { name: "Use" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getAllByRole("option").map((o) => (o as HTMLOptionElement).value)).toEqual(offered);
    expect(dialog.queryAllByRole("textbox")).toEqual([]);
    fireEvent.change(dialog.getByRole("combobox"), { target: { value: offered.at(-1) } });
    fireEvent.click(dialog.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(onUseSkill).toHaveBeenCalledWith(it, offered.at(-1)));
    expect(run).not.toHaveBeenCalled();
  },
);

const cron = {
  trigger_id: "t1",
  kind: "cron",
  cron_expr: "0 8 * * 1",
  timezone: "Europe/Amsterdam",
  max_runs_per_hour: 3,
  enabled: true,
} as const;
const second = { ...cron, trigger_id: "t2", cron_expr: "0 9 * * 5" };
const edit = async (wf: WorkflowAgent) => {
  vi.spyOn(api, "workflows").mockResolvedValue([wf]);
  const patch = vi.spyOn(api, "patchWorkflow").mockResolvedValue({} as WorkflowAgent);
  render(<WorkflowsView me={me} spaces={[]} onOpenSpace={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  return patch;
};
const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

it("changes only what was edited in a workflow", async () => {
  const patch = await edit(workflow({ can_manage: true, triggers: [cron] }));
  fireEvent.change(screen.getByDisplayValue("Check the covenants"), {
    target: { value: "Check the rent roll" },
  });
  await save();
  expect(patch).toHaveBeenCalledWith("wf_1", { instructions: "Check the rent roll" });
  fireEvent.click(screen.getByRole("button", { name: "New workflow" }));
  expect(screen.queryByDisplayValue("Weekly review")).toBeNull();
});

it("changes a schedule without losing its other settings or the other schedules", async () => {
  const patch = await edit(workflow({ can_manage: true, triggers: [cron, second] }));
  expect(screen.getByText(/other schedules and events/)).toBeTruthy();
  fireEvent.change(screen.getByDisplayValue("0 8 * * 1"), { target: { value: "0 7 * * 1" } });
  await save();
  expect(patch).toHaveBeenCalledWith("wf_1", { triggers: [second, { ...cron, cron_expr: "0 7 * * 1" }] });
});

it("saves nothing when nothing changed, and offers no Edit to who may not", async () => {
  const patch = await edit(workflow({ can_manage: true, triggers: [cron] }));
  await save();
  expect(patch).not.toHaveBeenCalled();
  cleanup();
  vi.spyOn(api, "workflows").mockResolvedValue([workflow({ can_manage: false })]);
  render(<WorkflowsView me={me} spaces={[]} onOpenSpace={() => {}} />);
  await screen.findByText("Weekly review");
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
});

it.each([
  ["new", 1],
  ["home", 0],
])("goes to the session that a run got of its own (%s)", async (space_id, times) => {
  vi.spyOn(api, "workflows").mockResolvedValue([workflow({ enabled: true, space_id: "home" })]);
  const run = vi.spyOn(api, "runWorkflow").mockResolvedValue({ run_id: "r1", space_id } as WorkflowRun);
  const onOpenSpace = vi.fn();
  render(<WorkflowsView me={me} spaces={[]} onOpenSpace={onOpenSpace} />);
  fireEvent.click(await screen.findByRole("button", { name: /Run now/ }));
  await waitFor(() => expect(run).toHaveBeenCalledWith("wf_1"));
  await waitFor(() =>
    expect((screen.getByRole("button", { name: /Run now/ }) as HTMLButtonElement).disabled).toBe(false),
  );
  expect(onOpenSpace.mock.calls).toEqual(times ? [["new"]] : []);
});
