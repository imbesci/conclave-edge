import type { ReviewRole as AgentRole } from "./review";

/** There is one agent. A mode only tells it what to focus on: the words it gets are in Admin → Platform, and each keeps
 * every tool. The ids are the names older messages and saved skills use. */
export const AGENT_MODES: { id: AgentRole; label: string; hint: string }[] = [
  { id: "lead", label: "Auto", hint: "The agent decides how to work." },
  { id: "analyst", label: "Sandbox", hint: "Works it out in Python and delivers a file or chart when that helps." },
  { id: "researcher", label: "Research", hint: "Searches widely, names its sources and says where they disagree." },
  { id: "reviewer", label: "Audit", hint: "Checks figures and claims against their sources and lists what's wrong." },
];

export const modeLabel = (role?: string | null): string => AGENT_MODES.find((m) => m.id === (role || "lead"))?.label ?? "Auto";
