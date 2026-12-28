/**
 * Questions an agent asks during a run: what one looks like, how a half-filled form is kept, and what is sent.
 * The server checks every answer again; the checks here only save a round trip.
 */

export type QuestionKind =
  | "yes_no" | "pick_one" | "pick_several" | "rank" | "compare" | "text" | "number" | "assumptions" | "questionnaire";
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

/** A question with where it stands: the body of its message, or a row of the inbox or of a run's page. */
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

export const MAX_OTHER = 1000;

/** What somebody has filled in so far. Nothing in it means the question is untouched. */
export type QuestionForm = {
  decide?: boolean;
  yes?: boolean;
  option?: string;
  options?: string[];
  /** Said that none of the options fits, where that is allowed. */
  none?: boolean;
  /** Whether Other is chosen; `other` keeps the text also while it is not. */
  otherOn?: boolean;
  other?: string;
  order?: string[];
  text?: string;
  number?: string;
  items?: Record<string, { keep?: boolean; correction?: string }>;
  answers?: Record<string, QuestionForm>;
};

/** The form as it would be filled in to give this answer. */
export function formOf(answer: QuestionAnswer): QuestionForm {
  if ("you_decide" in answer) return { decide: true };
  if ("yes" in answer) return { yes: answer.yes };
  if ("option" in answer) return { option: answer.option };
  if ("options" in answer) {
    const none = !answer.options.length && answer.other === undefined;
    return { options: answer.options, ...(none && { none }), ...(answer.other !== undefined && { otherOn: true, other: answer.other }) };
  }
  if ("other" in answer) return { otherOn: true, other: answer.other };
  if ("order" in answer) return { order: answer.order };
  if ("text" in answer) return { text: answer.text };
  if ("number" in answer) return { number: answer.number };
  if ("items" in answer) {
    return {
      items: Object.fromEntries(
        answer.items.map((i) => [i.id, "keep" in i ? { keep: true } : { keep: false, correction: i.correction }]),
      ),
    };
  }
  return { answers: Object.fromEntries(Object.entries(answer.answers).map(([id, a]) => [id, formOf(a)])) };
}

/** An answer to send, or what is wrong with it. `question` names the part of a questionnaire that is wrong. */
export type Checked =
  | { answer: QuestionAnswer; problems?: undefined }
  | { answer?: undefined; problems: { question: string | null; reason: string }[] };

const wrong = (reason: string): Checked => ({ problems: [{ question: null, reason }] });

const isUntouched = (form: QuestionForm | undefined): boolean =>
  !form ||
  (!form.decide && form.yes === undefined && !form.option && !form.options?.length && !form.none && !form.otherOn && !form.order &&
    !form.text?.trim() && !form.number?.trim() &&
    !Object.values(form.items ?? {}).some((i) => i.keep !== undefined) &&
    Object.values(form.answers ?? {}).every(isUntouched));

/** A decimal as a whole number of millionths, so that 0.1 stays 0.1 when it is compared. */
const millionths = (s: string): bigint => {
  const [, sign, whole, part = ""] = /^([+-]?)(\d*)\.?(\d*)$/.exec(s) ?? [];
  const n = BigInt((whole || "0") + part.slice(0, 6).padEnd(6, "0"));
  return sign === "-" ? -n : n;
};

function checkNumber(spec: QuestionSpec, given: string): Checked {
  const text = given.trim();
  if (!text) return wrong("Enter a number.");
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text)) {
    return wrong("Enter a plain number, with a point for decimals and no separators, such as 1250.5.");
  }
  const unit = spec.unit ? ` ${spec.unit}` : "";
  const places = (text.split(".")[1] ?? "").replace(/0+$/, "").length;
  const most = spec.decimals ?? 6;
  if (places > most) return wrong(most === 0 ? "Enter a whole number." : `At most ${most} ${most === 1 ? "decimal is" : "decimals are"} allowed.`);
  if (spec.min != null && millionths(text) < millionths(spec.min)) return wrong(`The least is ${spec.min}${unit}.`);
  if (spec.max != null && millionths(text) > millionths(spec.max)) return wrong(`The most is ${spec.max}${unit}.`);
  return { answer: { number: text } };
}

export function checkAnswer(spec: QuestionSpec, form: QuestionForm = {}): Checked {
  if (form.decide) return { answer: { you_decide: true } };
  const other = form.otherOn ? (form.other ?? "").trim() : undefined;
  if (other === "") return wrong("Write what you mean by Other.");
  switch (spec.kind) {
    case "yes_no":
      return form.yes === undefined
        ? wrong(`Choose “${spec.yes_label}” or “${spec.no_label}”.`)
        : { answer: { yes: form.yes } };
    case "pick_one":
    case "compare":
      if (other !== undefined) return { answer: { other } };
      return form.option ? { answer: { option: form.option } } : wrong("Choose an option.");
    case "pick_several": {
      const options = form.options ?? [];
      const picked = options.length + (other === undefined ? 0 : 1);
      if (picked < (spec.min_picks ?? 1)) return wrong(`Choose at least ${spec.min_picks ?? 1}.`);
      if (spec.max_picks != null && picked > spec.max_picks) return wrong(`Choose at most ${spec.max_picks}.`);
      return { answer: { options, ...(other !== undefined && { other }) } };
    }
    case "rank":
      return form.order ? { answer: { order: form.order } } : wrong("Put the items in order, or keep the order shown.");
    case "text": {
      const text = (form.text ?? "").trim();
      return text ? { answer: { text } } : wrong("Write an answer.");
    }
    case "number":
      return checkNumber(spec, form.number ?? "");
    case "assumptions": {
      const items: AssumptionAnswer[] = [];
      for (const a of spec.assumptions ?? []) {
        const item = form.items?.[a.id];
        const correction = item?.correction?.trim();
        if (item?.keep) items.push({ id: a.id, keep: true });
        else if (item?.keep === false && correction) items.push({ id: a.id, correction });
        else return wrong(item?.keep === false ? `Write what is right for “${a.text}”.` : `Keep or correct “${a.text}”.`);
      }
      return { answer: { items } };
    }
    case "questionnaire": {
      const answers: Record<string, QuestionAnswer> = {};
      const problems: { question: string | null; reason: string }[] = [];
      for (const q of spec.questions ?? []) {
        const part = form.answers?.[q.id];
        if (isUntouched(part)) {
          if (q.required) problems.push({ question: q.id, reason: "This question needs an answer." });
          continue;
        }
        const checked = checkAnswer(q, part);
        if (checked.answer) answers[q.id] = checked.answer;
        else problems.push({ question: q.id, reason: checked.problems[0]!.reason });
      }
      if (!problems.length && !Object.keys(answers).length) return wrong("Answer at least one question.");
      return problems.length ? { problems } : { answer: { answers } };
    }
  }
}

/** The recommended answer in words, or null. */
export function recommendedWords(spec: QuestionSpec): string | null {
  const answer = spec.recommended;
  if (!answer) return null;
  const label = (id: string) => spec.options?.find((o) => o.id === id)?.label ?? id;
  if ("yes" in answer) return (answer.yes ? spec.yes_label : spec.no_label) ?? null;
  if ("option" in answer) return label(answer.option);
  if ("options" in answer) return [...answer.options.map(label), ...(answer.other ? [answer.other] : [])].join(", ") || "None of them";
  if ("order" in answer) return answer.order.map((id, i) => `${i + 1}. ${label(id)}`).join(", ");
  if ("text" in answer) return answer.text;
  if ("number" in answer) return [answer.number, spec.unit].filter(Boolean).join(" ");
  if ("items" in answer) return "All correct";
  if ("other" in answer) return answer.other;
  return null;
}

/** Whether the run can go on by itself if nobody answers in time. */
export const hasRecommendation = (spec: QuestionSpec): boolean =>
  spec.kind === "questionnaire"
    ? (spec.questions ?? []).every((q) => !q.required || q.recommended) && (spec.questions ?? []).some((q) => q.recommended)
    : Boolean(spec.recommended);

/** How a question that is no longer open came to its end. */
export function settledWords(q: AgentQuestion): string {
  if (q.status === "answered") {
    const who = q.answered_by_name || q.answered_by || "Someone";
    return q.via === "message" ? `${who} answered in the conversation` : `${who} answered`;
  }
  if (q.status === "expired") {
    return q.answer_text
      ? "Nobody answered in time, so the agent went on with its recommendation"
      : "Nobody answered in time, so the run ended";
  }
  if (q.status === "withdrawn") return "Questions were turned off, so the agent went on without an answer";
  return "The run ended before anyone answered";
}

/* ---- Half-filled forms ---- */

/** Kept with the tab, so that they survive a reload but not the end of the tab: they can hold what the room is confidential
 * about. Signing out clears them, and so does the end of the question. */
const PREFIX = "conclave:question:";
/** Longer than a question can wait. */
const KEEP_MS = 4 * 24 * 60 * 60 * 1000;
const keyOf = (me: string, questionId: string) => `${PREFIX}${me}:${questionId}`;

const stored = () => {
  try {
    return Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!).filter((k) => k.startsWith(PREFIX));
  } catch {
    return [];
  }
};

export function readQuestionForm(me: string, questionId: string): QuestionForm {
  try {
    const kept = JSON.parse(sessionStorage.getItem(keyOf(me, questionId)) ?? "null") as { at: number; form: QuestionForm } | null;
    return kept?.form && Date.now() - kept.at < KEEP_MS ? kept.form : {};
  } catch {
    return {};
  }
}

export function saveQuestionForm(me: string, questionId: string, form: QuestionForm): void {
  try {
    sessionStorage.setItem(keyOf(me, questionId), JSON.stringify({ at: Date.now(), form }));
    // Those of questions nobody here saw the end of.
    for (const key of stored()) {
      const { at } = JSON.parse(sessionStorage.getItem(key) ?? "{}") as { at?: number };
      if (!at || Date.now() - at > KEEP_MS) sessionStorage.removeItem(key);
    }
  } catch {
    /* without storage the form lasts as long as the page */
  }
}

export function dropQuestionForm(me: string, questionId: string): void {
  try {
    sessionStorage.removeItem(keyOf(me, questionId));
  } catch {
    /* nothing was kept */
  }
}

export function clearQuestionForms(): void {
  for (const key of stored()) sessionStorage.removeItem(key);
}
