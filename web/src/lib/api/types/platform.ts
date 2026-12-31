import type { ThinkingLevel } from "./models";

export type ProviderSecretStatus = {
  configured: boolean;
  source: "stored" | "env" | "none";
  hint: string;
  updated_by?: string | null;
  updated_at?: string | null;
};

export type PooledModel = {
  id: string;
  name: string;
  note: string;
  base_model?: string;
};

export type ModelPoolProvider = "openrouter" | "bedrock";

export type PlatformConfig = {
  version: number;
  model_provider?: "" | "scripted" | "bedrock" | "openrouter";
  lead_model: string;
  specialist_model: string;
  default_label_mode: "per_person" | "strict";
  max_task_runtime_seconds: number;
  max_concurrent_tasks_per_room: number;
  actions_frozen: boolean;
  disabled_servers: string[];
  disabled_tools: string[];
  export_deny_regex: string;
  verification_floor?: "off" | "on" | "required";
  system_prompts?: Record<string, string>;
  model_pools?: Partial<Record<ModelPoolProvider, PooledModel[]>>;
  max_subagent_turns?: number;
  max_concurrent_subagents?: number;
  lead_thinking_level?: ThinkingLevel;
  subagent_thinking_level?: ThinkingLevel;
  changed_by?: string;
  reason?: string;
  created_at?: string;
};
