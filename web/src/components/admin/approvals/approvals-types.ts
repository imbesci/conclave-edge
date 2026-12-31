import type { ApprovalPolicy } from "@/lib/api";

export type StageDraft = ApprovalPolicy["stages"][number];
export type PolicyFormState = {
  policy_id?: string;
  name: string;
  description: string;
  owner_tier: "platform" | "compliance" | "division";
  division_id: string;
  space_kind: "" | "personal" | "private" | "division";
  space_id: string;
  tool_pattern: string;
  require_when_untrusted_only: boolean;
  label_groups: string[];
  arg_rules: Record<string, unknown>;
  ttl_minutes: string;
  stages: StageDraft[];
  enabled: boolean;
};
export const PAGE_SIZE = 30;
export const STAGE_NUM_CLS =
  "inline-flex h-[15px] w-[15px] items-center justify-center rounded-full bg-[var(--primary)] text-[10px] font-bold text-[var(--primary-foreground)]";
export const MB = 1024 * 1024;
export const SIZES = [100 * 1024, MB, 10 * MB, 50 * MB];
