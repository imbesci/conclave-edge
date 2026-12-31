export type QuestionKind =
  | "yes_no"
  | "pick_one"
  | "pick_several"
  | "rank"
  | "compare"
  | "text"
  | "number"
  | "assumptions"
  | "questionnaire";
export type QuestionStatus = "pending" | "answered" | "expired" | "withdrawn" | "cancelled";
export type QuestionOption = { id: string; label: string; description?: string | null; values?: string[] };
export type QuestionAssumption = { id: string; text: string; value: string; source?: string | null };

export type AssumptionAnswer = { id: string; keep: true } | { id: string; correction: string };
export type QuestionAnswer =
  | { you_decide: true }
  | { yes: boolean }
  | { option: string }
  | { other: string }
  | { options: string[]; other?: string }
  | { order: string[] }
  | { text: string }
  | { number: string }
  | { items: AssumptionAnswer[] }
  | { answers: Record<string, QuestionAnswer> };

export type QuestionSpec = {
  kind: QuestionKind;
  question: string;
  why?: string | null;
  recommended?: QuestionAnswer | null;
  recommended_reason?: string | null;
  yes_label?: string;
  no_label?: string;
  options?: QuestionOption[];
  points?: string[];
  min_picks?: number;
  max_picks?: number;
  long?: boolean;
  max_length?: number;
  example?: string | null;
  unit?: string | null;
  min?: string | null;
  max?: string | null;
  decimals?: number | null;
  assumptions?: QuestionAssumption[];
  questions?: (QuestionSpec & { id: string; required?: boolean })[];
};

export type AgentQuestion = {
  question_id: string;
  status: QuestionStatus;
  spec: QuestionSpec;
  expires_at?: string | null;
  answer?: QuestionAnswer | { message: string } | null;
  answer_text?: string | null;
  answered_by?: string | null;
  answered_by_name?: string | null;
  via?: "card" | "message" | "deadline" | "feature_off" | "run_ended" | null;
  settled_at?: string | null;
  task_id?: string;
  space_id?: string;
  space_name?: string;
  message_id?: string | null;
  thread_root_id?: string | null;
  created_at?: string;
};
