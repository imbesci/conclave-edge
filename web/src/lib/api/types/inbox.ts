import type { AgentQuestion } from "@/lib/questions";
import type { Approval } from "./approvals";
import type { PlaybookDiff } from "./playbooks";

export type InboxAlert = {
  run_id: string;
  previous_run_id?: string | null;
  playbook_id: string;
  playbook_slug: string;
  playbook_name: string;
  space_id: string;
  space_name: string;
  task_id: string;
  trigger_kind: "scheduled" | "manual";
  message_id: string | null;
  diff: PlaybookDiff;
  text: string;
  completed_at: string;
};

export type InboxData = {
  approvals: Approval[];
  questions?: AgentQuestion[];
  feature_requests?: import("@/lib/feature-flags").FeatureChangeRequest[];
  calculator_promotions?: import("@/lib/scenarios").CalculatorPromotion[];
  page_shares?: import("@/lib/pages").PageShare[];
  widget_shares?: import("@/lib/widgets").WidgetShare[];
  memory_change_requests?: import("@/lib/memories").MemoryChangeRequest[];
  memory_shares_pending?: import("@/lib/memories").MemoryShare[];
  memory_graduation_ready?: import("@/lib/memories").MemoryGraduationReady[];
  alerts?: InboxAlert[];
  finished: {
    message_id: string;
    space_id: string;
    space_name: string;
    author: string;
    task_id: string | null;
    text: string;
    note?: string;
    created_at: string;
  }[];
  mentions: {
    message_id: string;
    space_id: string;
    space_name: string;
    author: string;
    author_name: string;
    text: string;
    created_at: string;
  }[];
};
