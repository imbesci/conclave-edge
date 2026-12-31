import type { ModelPoolProvider, PooledModel, PlatformConfig } from "@/lib/api";
import { POOL_PROVIDERS } from "./model-pool/ModelPoolEditor";
import { PROMPT_ROLES } from "./platform-constants";
import type { PromptRoleId, PromptFieldKey, PoolFieldKey, PlatformForm } from "./platform-types";

export const promptKey = (role: PromptRoleId): PromptFieldKey => `prompt_${role}`;
export const poolKey = (provider: ModelPoolProvider): PoolFieldKey => `pool_${provider}`;
export const readPool = (form: PlatformForm, provider: ModelPoolProvider) =>
  JSON.parse(form[poolKey(provider)]) as PooledModel[];
export const isPoolProvider = (p: string): p is ModelPoolProvider => POOL_PROVIDERS.some((x) => x.id === p);
export const platformForm = (p: Partial<PlatformConfig>): PlatformForm => ({
  actions_frozen: Boolean(p.actions_frozen),
  disabled_servers: p.disabled_servers ?? [],
  disabled_tools: p.disabled_tools ?? [],
  export_deny_regex: p.export_deny_regex ?? "",
  default_label_mode: p.default_label_mode ?? "per_person",
  verification_floor: p.verification_floor ?? "off",
  model_provider: p.model_provider ?? "",
  lead_model: p.lead_model ?? "",
  specialist_model: p.specialist_model ?? "",
  max_task_runtime_seconds: String(p.max_task_runtime_seconds ?? 300),
  max_concurrent_tasks_per_room: String(p.max_concurrent_tasks_per_room ?? 3),
  max_subagent_turns: String(p.max_subagent_turns ?? 40),
  max_concurrent_subagents: String(p.max_concurrent_subagents ?? 3),
  lead_thinking_level: p.lead_thinking_level ?? "medium",
  subagent_thinking_level: p.subagent_thinking_level ?? "medium",
  pool_openrouter: JSON.stringify(p.model_pools?.openrouter ?? []),
  pool_bedrock: JSON.stringify(p.model_pools?.bedrock ?? []),
  ...(Object.fromEntries(
    PROMPT_ROLES.map((r) => [promptKey(r.id), p.system_prompts?.[r.id] ?? ""]),
  ) as Record<PromptFieldKey, string>),
});
export const timeInWords = (s: number) => {
  if (s < 60 || s % 60) return `${s} seconds`;
  const [n, unit] = s % 3600 ? [s / 60, "minute"] : [s / 3600, "hour"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
};
