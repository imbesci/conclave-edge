/** Drafts that an agent wrote: who they are from, what they say, and that they are off until the person turns them on. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, type Person, type Skill, type WorkflowAgent } from "@/lib/api";
import { parseRoute, routePath } from "@/lib/router";
import { SkillsView } from "./SkillsView";
import { WorkflowsView } from "./WorkflowsView";

const me = { principal_id: "ivy", display_name: "Ivy", permissions: [] } as unknown as Person;
const workflow = (over: Partial<WorkflowAgent>) => ({
  workflow_id: "wf_1", slug: "w", name: "Weekly review", description: "", scope: "user", run_as: "owner", instructions: "Check the covenants",
  allowed_tools: [], write_policy: "propose_writes", approver_mode: "owner", output_mode: "room", model_id: "", thinking_level: "",
  enabled: false, version: 1, triggers: [], owner_principal_id: "ivy", ...over,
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
  vi.spyOn(api, "workflows").mockResolvedValue([workflow({ agent_made_for: "Ivy" }), workflow({ workflow_id: "wf_2", name: "Mine", instructions: "By hand" }),
    workflow({ workflow_id: "wf_3", name: "Paused later", instructions: "Known already", agent_made_for: "Ivy", version: 3 })]);
  const patch = vi.spyOn(api, "patchWorkflow").mockResolvedValue({} as WorkflowAgent);
  const { container } = render(<WorkflowsView me={me} spaces={[]} focusWorkflowId="wf_1" />);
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
  vi.spyOn(api, "skills").mockResolvedValue([{
    skill_id: "skl_1", slug: "covenants", scope: "personal", division_id: null, owner_id: "ivy", kind: "skill", name: "Covenants", description: "",
    instructions: "Check {{loan}}", parameters: [], preferred_role: "lead", tags: [], enabled: false, created_by: "ivy", created_at: "", updated_at: "",
    can_manage: true, agent_made_for: "Ivy",
  } as Skill]);
  render(<SkillsView me={me} spaces={[]} onOpenSpace={() => {}} />);
  await screen.findByText(/Written by an agent for Ivy/);
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  expect(screen.getByDisplayValue("Check {{loan}}")).toBeTruthy();
  expect((screen.getByRole("checkbox", { name: /Enabled/ }) as HTMLInputElement).checked).toBe(false);
});

it("has a link to one workflow", () => {
  expect(parseRoute("/workflows/wf_1")).toEqual({ view: "workflows", workflowId: "wf_1" });
  expect(routePath({ view: "workflows", workflowId: "wf_1" })).toBe("/workflows/wf_1");
});
