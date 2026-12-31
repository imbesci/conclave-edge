import type { Person } from "./people";
import type { TaskUsage } from "./runs";

export type Space = {
  space_id: string;
  kind: "personal" | "private" | "division";
  name: string;
  current_epoch: number;
  division_id?: string | null;
  admission?: string[][];
  barriers?: string[];
  label_mode?: "per_person" | "strict" | null;
  member: boolean;
  active_tasks?: number;
  pending_approvals?: number;
  last_activity_at?: string | null;
  last_agent_at?: string | null;
  activity_state?: "working" | "needs_input" | "idle";
  archived_at?: string | null;
  closed?: boolean;
};

export type SpaceDetail = Space & {
  members: string[];
  people: Person[];
  closed_at?: string | null;
  closed_by?: string | null;
  held?: boolean;
  keep_until?: string | null;
  can_close?: boolean;
};

export type PresenceViewer = { principal_id: string; display_name: string; thread_root_id?: string | null };

export type RoomMemory = {
  memory_id: string;
  space_id: string;
  epoch: number;
  task_id: string | null;
  source_message_id: string | null;
  label_ids: number[];
  title: string;
  body: string;
  created_by: string;
  created_by_name?: string;
  pinned: boolean;
  agent_visible?: boolean;
  created_at: string;
};

export type SpaceTaskSummary = {
  task_id: string;
  status: string;
  agent_role?: string;
  requested_by?: string;
  thread_root_id?: string | null;
  prompt?: string | null;
  usage?: TaskUsage;
  created_at?: string;
  ended_at?: string | null;
};
