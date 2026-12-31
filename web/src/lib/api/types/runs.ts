import type { AgentQuestion } from "@/lib/questions/question-types";
import type { Approval } from "./approvals";
import type { Artifact } from "./artifacts";
import type { TokenMintRow } from "./audit";
import type { SourceCitation } from "./messages";

export type TaskStep = {
  stepId: string;
  rootTaskId: string;
  taskId: string;
  role: string;
  tool: string;
  label: string;
  replaySafe: boolean;
  status: "running" | "waiting" | "queued" | "done" | "failed";
  argsPreview?: string;
  detail?: string;
  error?: string;
  createdAt?: string;
  childTaskId?: string;
  title?: string;
  startedAt?: string;
  endedAt?: string;
};

export type SandboxEvent = {
  event_id: string;
  task_id: string;
  root_task_id: string;
  session_id: string;
  session_kind: "conversation" | "run" | "sub";
  sandbox_id?: string | null;
  parent_session_id?: string | null;
  event_kind: string;
  detail?: Record<string, any>;
  occurred_at: string;
  created_at: string;
};

export type TaskSteer = {
  steerId: string;
  rootTaskId: string;
  author: string;
  text: string;
  mode?: "steer" | "follow_up";
  applied: boolean;
  createdAt?: string;
};

export type TaskUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  total_tokens?: number;
  counted_tokens?: number;
  cost_usd?: number;
  latency_ms?: number;
  token_budget?: number;
  budget_exceeded?: boolean;
  models?: Record<string, any>;
};

export type RunState = {
  task_id: string;
  status: string;
  requested_by: string;
  role: string;
  usage?: TaskUsage;
  created_at?: string;
  ended_at?: string | null;
  server_time?: string;
  workflow: {
    phase: string;
    activations: number;
    pendingApprovals: number;
    pendingQuestions?: number;
    steps?: TaskStep[];
    steers?: TaskSteer[];
  } | null;
};

export type TaskDetails = {
  task: {
    task_id: string;
    space_id: string;
    epoch: number;
    requested_by: string;
    agent_role: string;
    scope: string[];
    status: string;
    thread_root_id?: string | null;
    usage?: TaskUsage;
    created_at?: string;
  };
  prompt: string | null;
  space: { space_id: string; kind: string; name: string };
  participants: string[];
  children: {
    task_id: string;
    agent_role: string;
    status: string;
    scope: string[];
    parent_task_id?: string | null;
    title?: string | null;
    created_at?: string;
    ended_at?: string | null;
  }[];
  sources: SourceCitation[];
  artifacts: Artifact[];
  approvals: Approval[];
  questions?: AgentQuestion[];
  token_mints?: TokenMintRow[];
  sandbox_events?: SandboxEvent[];
  usage?: TaskUsage;
  workflow: RunState["workflow"];
};

export type LineageGraph = {
  compliance_view: boolean;
  space_id: string;
  epoch: number;
  nodes: { id: string; kind: string; title: string; [k: string]: any }[];
  edges: { from: string; to: string; relation: string }[];
  labels?: { all_of: string[]; any_of: string[] }[] | null;
};
