import { POOL_PROVIDERS } from "./model-pool/ModelPoolEditor";

export const MAX_SYSTEM_PROMPT_CHARS = 32000;
export const PROMPT_ROLES = [
  {
    id: "lead",
    label: "Every chat",
    group: "chat",
    hint: "Goes with every answer in a chat, whatever the mode.",
  },
  {
    id: "mode_sandbox",
    label: "Sandbox mode",
    group: "mode",
    hint: "Added when somebody picks Sandbox in the chat box.",
  },
  {
    id: "mode_research",
    label: "Research mode",
    group: "mode",
    hint: "Added when somebody picks Research in the chat box.",
  },
  {
    id: "mode_audit",
    label: "Audit mode",
    group: "mode",
    hint: "Added when somebody picks Audit in the chat box.",
  },
  { id: "researcher", label: "Search helpers", group: "chat", hint: "Helpers the agent hands searches to." },
  {
    id: "reviewer",
    label: "Checking helpers",
    group: "chat",
    hint: "Helpers the agent asks to check its work.",
  },
  { id: "extractor", label: "Review grids", group: "background", hint: "Fills the cells of a review grid." },
  { id: "checker", label: "Answer checks", group: "background", hint: "Checks the claims in an answer." },
  { id: "watcher", label: "Monitors", group: "background", hint: "Reads what a monitor found." },
] as const;
export const FIELD_NAMES: Record<string, string> = {
  actions_frozen: "outgoing actions",
  disabled_servers: "tools",
  disabled_tools: "tools",
  export_deny_regex: "export check",
  default_label_mode: "what agents may read",
  verification_floor: "answer checking",
  model_provider: "provider",
  lead_model: "main model",
  specialist_model: "helper model",
  max_task_runtime_seconds: "longest run",
  max_concurrent_tasks_per_room: "runs at once",
  max_subagent_turns: "steps per helper",
  max_concurrent_subagents: "helpers at once",
  lead_thinking_level: "main thinking",
  subagent_thinking_level: "helper thinking",
  ...Object.fromEntries(POOL_PROVIDERS.map((p) => [`pool_${p.id}`, `${p.label} models`])),
  ...Object.fromEntries(
    PROMPT_ROLES.map((r) => [`prompt_${r.id}`, `instructions for ${r.label.toLowerCase()}`]),
  ),
};
