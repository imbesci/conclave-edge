import type { ModelPoolProvider, PlatformConfig } from "@/lib/api";
import { PROMPT_ROLES } from "./platform-constants";

import type { JSX, Dispatch, SetStateAction } from "react";

export type PromptRoleId = (typeof PROMPT_ROLES)[number]["id"];
export type PromptFieldKey = `prompt_${PromptRoleId}`;
export type PoolFieldKey = `pool_${ModelPoolProvider}`;
export type PlatformForm = {
  actions_frozen: boolean;
  disabled_servers: string[];
  disabled_tools: string[];
  export_deny_regex: string;
  default_label_mode: string;
  verification_floor: string;
  model_provider: string;
  lead_model: string;
  specialist_model: string;
  max_task_runtime_seconds: string;
  max_concurrent_tasks_per_room: string;
  max_subagent_turns: string;
  max_concurrent_subagents: string;
  lead_thinking_level: string;
  subagent_thinking_level: string;
} & Record<PromptFieldKey | PoolFieldKey, string>;
export type Open = "tools" | "export" | "models" | "key" | PromptRoleId;
export type LimitsSectionProps = {
  number: (
    field: keyof PlatformForm,
    label: string,
    presets: number[],
    words: (n: number) => string,
  ) => JSX.Element;
};
export type PlatformHistoryProps = { platformHistory: PlatformConfig[] };
export type SaveBarProps = {
  changedNames: string[];
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  discard: () => void;
  savingConfig: boolean;
  savePlatformConfig: () => Promise<undefined>;
};
