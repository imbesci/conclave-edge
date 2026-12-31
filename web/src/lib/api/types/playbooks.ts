export type Playbook = {
  playbook_id: string;
  division_id: string | null;
  space_id: string | null;
  slug: string;
  name: string;
  description: string;
  version: number;
  prompt_template: string;
  role: string;
  steps: { kind: string; role?: string }[];
  allowed_tools: string[];
  schedule_cron: string | null;
  schedule_timezone?: string;
  schedule_enabled: boolean;
  diff_threshold_pct?: number;
  last_run_at?: string | null;
};

export type PlaybookDiff = {
  baseline?: boolean;
  changed?: boolean;
  material?: boolean;
  reasons?: string[];
  added_items?: string[];
  removed_items?: string[];
  added_sources?: string[];
  removed_sources?: string[];
  numeric_deltas?: {
    metric: string;
    before: number;
    after: number;
    delta: number;
    pct_change: number | null;
  }[];
};

export type PlaybookRun = {
  run_id: string;
  playbook_id: string;
  playbook_slug: string;
  division_id: string | null;
  space_id: string;
  task_id: string;
  trigger_kind: "scheduled" | "manual";
  triggered_by: string;
  status: string;
  delivered_message_id: string | null;
  summary_text?: string | null;
  previous_run_id?: string | null;
  diff_summary: PlaybookDiff;
  material_change: boolean;
  started_at: string;
  completed_at: string | null;
};

export type ScheduleStatus = {
  schedule_id: string;
  playbook_id?: string;
  paused: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  num_actions: number;
  running_actions: number;
};
