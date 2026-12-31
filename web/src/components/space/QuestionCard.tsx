import { ArrowDown, ArrowUp, Check, Clock, MessageCircleQuestion } from "lucide-react";
import {
  type JSX,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Spinner } from "@/components/affectui/spinner";
import { api, ApiError } from "@/lib/api";
import {
  checkAnswer,
  dropQuestionForm,
  formOf,
  hasRecommendation,
  MAX_OTHER,
  readQuestionForm,
  recommendedWords,
  saveQuestionForm,
  settledWords,
  type AgentQuestion,
  type QuestionAnswer,
  type QuestionForm,
  type QuestionSpec,
} from "@/lib/questions";
import { useSpace } from "@/lib/space-context";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button, Input } from "../ui/primitives";
import "./question-card.css";

type Change = (part: QuestionForm) => void;
type FieldProps = { spec: QuestionSpec; form: QuestionForm; onChange: Change; problem?: string };
type ControlProps = Omit<FieldProps, "problem"> & { name: string; inside: boolean; invalid: boolean };

const Recommended = () => <Badge variant="accent">Recommended</Badge>;
const isRecommended = (spec: QuestionSpec, id: string) =>
  Boolean(spec.recommended && "option" in spec.recommended && spec.recommended.option === id);

function Choice({
  type,
  name,
  checked,
  onChange,
  disabled,
  label,
  note,
  recommended,
}: {
  type: "radio" | "checkbox";
  name: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  label: ReactNode;
  note?: string | null;
  recommended?: boolean;
}) {
  return (
    <label className="q-option">
      <input
        type={type}
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="q-option-text">
        <span className="q-option-name">
          {label} {recommended && <Recommended />}
        </span>
        {note && <span className="q-note">{note}</span>}
      </span>
    </label>
  );
}

function Other({
  type,
  name,
  form,
  disabled,
  onChange,
}: {
  type: "radio" | "checkbox";
  name: string;
  form: QuestionForm;
  disabled?: boolean;
  onChange: Change;
}) {
  return (
    <>
      <Choice
        type={type}
        name={name}
        checked={Boolean(form.otherOn)}
        disabled={disabled}
        label="Other"
        onChange={(on) =>
          onChange(type === "radio" ? { otherOn: true, option: undefined } : { otherOn: on, none: false })
        }
      />
      {form.otherOn && (
        <Input
          aria-label="Your own answer"
          placeholder="Your own answer"
          maxLength={MAX_OTHER}
          value={form.other ?? ""}
          onChange={(e) => onChange({ other: e.target.value })}
        />
      )}
    </>
  );
}

function YesNo({ spec, form, onChange, name }: ControlProps) {
  const recommended = spec.recommended && "yes" in spec.recommended ? spec.recommended.yes : undefined;
  return (
    <div className="q-options">
      {[true, false].map((yes) => (
        <Choice
          key={String(yes)}
          type="radio"
          name={name}
          checked={form.yes === yes}
          recommended={recommended === yes}
          label={yes ? spec.yes_label : spec.no_label}
          onChange={() => onChange({ yes })}
        />
      ))}
    </div>
  );
}

function PickOne({ spec, form, onChange, name }: ControlProps) {
  return (
    <div className="q-options">
      {spec.options?.map((o) => (
        <Choice
          key={o.id}
          type="radio"
          name={name}
          checked={form.option === o.id}
          label={o.label}
          note={o.description}
          recommended={isRecommended(spec, o.id)}
          onChange={() => onChange({ option: o.id, otherOn: false })}
        />
      ))}
      <Other type="radio" name={name} form={form} onChange={onChange} />
    </div>
  );
}

function PickSeveral({ spec, form, onChange, name }: ControlProps) {
  const picked = form.options ?? [];
  const least = spec.min_picks ?? 1;
  const most = spec.max_picks ?? Infinity;
  const full = picked.length + (form.otherOn ? 1 : 0) >= most;
  const recommended = spec.recommended && "options" in spec.recommended ? spec.recommended.options : [];
  const range =
    least === most ? `Choose ${least}.` : least > 0 ? `Choose ${least} to ${most}.` : `Choose up to ${most}.`;
  return (
    <div className="q-options">
      {Number.isFinite(most) && <span className="q-note">{range}</span>}
      {spec.options?.map((o) => {
        const on = picked.includes(o.id);
        return (
          <Choice
            key={o.id}
            type="checkbox"
            name={name}
            checked={on}
            disabled={full && !on}
            label={o.label}
            note={o.description}
            recommended={recommended.includes(o.id)}
            onChange={() =>
              onChange({ options: on ? picked.filter((id) => id !== o.id) : [...picked, o.id], none: false })
            }
          />
        );
      })}
      <Other type="checkbox" name={name} form={form} disabled={full && !form.otherOn} onChange={onChange} />
      {least === 0 && (
        <Choice
          type="checkbox"
          name={name}
          checked={Boolean(form.none)}
          label="None of these"
          onChange={(none) => onChange({ none, options: [], otherOn: false })}
        />
      )}
    </div>
  );
}

function Compare({ spec, form, onChange, name }: ControlProps) {
  const points = spec.points ?? [];
  const options = spec.options ?? [];
  return (
    <div className="q-options">
      <div
        className="q-compare"
        style={{ "--q-options": options.length, "--q-rows": points.length + 1 } as React.CSSProperties}
      >
        {options.map((o) => {
          const id = `${name}-${o.id}`;
          return (
            <label key={o.id} className="q-option">
              <span className="q-compare-head">
                <input
                  type="radio"
                  name={name}
                  checked={form.option === o.id}
                  aria-labelledby={id}
                  aria-describedby={`${id}-points`}
                  onChange={() => onChange({ option: o.id, otherOn: false })}
                />
                <span className="q-option-text">
                  <span className="q-option-name">
                    <span id={id}>{o.label}</span> {isRecommended(spec, o.id) && <Recommended />}
                  </span>
                  {o.description && <span className="q-note">{o.description}</span>}
                </span>
              </span>
              <span id={`${id}-points`} style={{ display: "contents" }}>
                {points.map((point, i) => (
                  <span key={point} className="q-point">
                    <span className="q-note">{point} </span>
                    <span>{o.values?.[i]} </span>
                  </span>
                ))}
              </span>
            </label>
          );
        })}
      </div>
      <Other type="radio" name={name} form={form} onChange={onChange} />
    </div>
  );
}

function Rank({ spec, form, onChange, inside }: ControlProps) {
  const options = spec.options ?? [];
  const order = form.order ?? options.map((o) => o.id);
  const [said, setSaid] = useState("");
  const listRef = useRef<HTMLOListElement>(null);
  const movedRef = useRef<{ id: string; way: "up" | "down" } | null>(null);

  useLayoutEffect(() => {
    const moved = movedRef.current;
    movedRef.current = null;
    if (!moved) return;
    const buttons = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-item]") ?? []),
    ].filter((b) => b.dataset.item === moved.id && !b.disabled);
    (buttons.find((b) => b.dataset.way === moved.way) ?? buttons[0])?.focus();
  }, [form.order]);

  const move = (at: number, way: "up" | "down") => {
    const to = at + (way === "up" ? -1 : 1);
    const next = [...order];
    [next[at], next[to]] = [next[to]!, next[at]!];
    movedRef.current = { id: order[at]!, way };
    setSaid(`${options.find((o) => o.id === order[at])?.label} is now ${to + 1} of ${order.length}.`);
    onChange({ order: next });
  };

  return (
    <>
      <ol className="q-rank" ref={listRef}>
        {order.map((id, i) => {
          const o = options.find((x) => x.id === id);
          return (
            <li key={id}>
              <span className="q-rank-place">{i + 1}</span>
              <span className="q-option-text">
                <span className="q-option-name">{o?.label}</span>
                {o?.description && <span className="q-note">{o.description}</span>}
              </span>
              {(["up", "down"] as const).map((way) => (
                <Button
                  key={way}
                  size="icon"
                  variant="ghost"
                  data-item={id}
                  data-way={way}
                  aria-label={`Move ${o?.label} ${way}`}
                  disabled={way === "up" ? i === 0 : i === order.length - 1}
                  onClick={() => move(i, way)}
                >
                  {way === "up" ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
                </Button>
              ))}
            </li>
          );
        })}
      </ol>
      <span className="sr-only" role="status">
        {said}
      </span>
      {inside && !form.order && (
        <div className="q-buttons">
          <Button size="sm" onClick={() => onChange({ order })}>
            <Check size={13} /> Keep this order
          </Button>
        </div>
      )}
    </>
  );
}

function Written({ spec, form, onChange, invalid }: ControlProps) {
  const shared = {
    "aria-label": spec.question,
    "aria-invalid": invalid || undefined,
    maxLength: spec.max_length,
    placeholder: spec.example ? `For example: ${spec.example}` : undefined,
    value: form.text ?? "",
  };
  const left = (spec.max_length ?? Infinity) - (form.text ?? "").length;
  return (
    <>
      {spec.long ? (
        <textarea {...shared} className="q-text" onChange={(e) => onChange({ text: e.target.value })} />
      ) : (
        <Input {...shared} onChange={(e) => onChange({ text: e.target.value })} />
      )}
      {left <= 50 && <span className="q-note">{left} characters left</span>}
    </>
  );
}

function NumberField({ spec, form, onChange, invalid, name }: ControlProps) {
  const limits = [
    spec.min != null && `at least ${spec.min}`,
    spec.max != null && `at most ${spec.max}`,
    spec.decimals === 0
      ? "a whole number"
      : spec.decimals != null && `up to ${spec.decimals} ${spec.decimals === 1 ? "decimal" : "decimals"}`,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <span className="q-number">
        <Input
          type="text"
          inputMode={spec.min != null && !spec.min.startsWith("-") ? "decimal" : "text"}
          autoComplete="off"
          maxLength={40}
          aria-label={spec.unit ? `${spec.question} (${spec.unit})` : spec.question}
          aria-invalid={invalid || undefined}
          aria-describedby={limits ? `${name}-limits` : undefined}
          value={form.number ?? ""}
          onChange={(e) => onChange({ number: e.target.value })}
        />
        {spec.unit && <span aria-hidden="true">{spec.unit}</span>}
      </span>
      {limits && (
        <span id={`${name}-limits`} className="q-note">
          {limits[0]!.toUpperCase() + limits.slice(1)}
        </span>
      )}
    </>
  );
}

function Assumptions({ spec, form, onChange, inside, name }: ControlProps) {
  const list = spec.assumptions ?? [];
  const items = form.items ?? {};
  const set = (id: string, part: { keep?: boolean; correction?: string }) =>
    onChange({ items: { ...items, [id]: { ...items[id], ...part } } });
  return (
    <div className="q-options">
      {list.map((a) => (
        <fieldset key={a.id} className="q-assumption">
          <legend>
            {a.text}: {a.value}
          </legend>
          {a.source && <span className="q-note">Source: {a.source}</span>}
          <div className="q-inline">
            <label>
              <input
                type="radio"
                name={`${name}-${a.id}`}
                checked={items[a.id]?.keep === true}
                onChange={() => set(a.id, { keep: true })}
              />
              Correct
            </label>
            <label>
              <input
                type="radio"
                name={`${name}-${a.id}`}
                checked={items[a.id]?.keep === false}
                onChange={() => set(a.id, { keep: false })}
              />
              Not right
            </label>
          </div>
          {items[a.id]?.keep === false && (
            <Input
              aria-label={`What is right for “${a.text}”`}
              placeholder="What is right"
              maxLength={MAX_OTHER}
              value={items[a.id]?.correction ?? ""}
              onChange={(e) => set(a.id, { correction: e.target.value })}
            />
          )}
        </fieldset>
      ))}
      {inside && (
        <div className="q-buttons">
          <Button
            size="sm"
            onClick={() => onChange({ items: Object.fromEntries(list.map((a) => [a.id, { keep: true }])) })}
          >
            <Check size={13} /> All correct
          </Button>
        </div>
      )}
    </div>
  );
}

const CONTROLS: Partial<Record<QuestionSpec["kind"], (props: ControlProps) => ReactNode>> = {
  yes_no: YesNo,
  pick_one: PickOne,
  pick_several: PickSeveral,
  compare: Compare,
  rank: Rank,
  text: Written,
  number: NumberField,
  assumptions: Assumptions,
};
const FILLED_IN = ["pick_several", "rank", "text", "number"];

function Field({
  spec,
  form,
  onChange,
  problem,
  inside,
}: FieldProps & { inside?: { id: string; required?: boolean } }) {
  const name = useId();
  const Control = CONTROLS[spec.kind];
  const words = spec.kind === "assumptions" ? null : recommendedWords(spec);
  return (
    <fieldset
      className="q-field"
      data-question={inside?.id}
      aria-describedby={problem ? `${name}-problem` : undefined}
    >
      <legend>
        {spec.question} {inside && !inside.required && <span className="q-optional">Optional</span>}
      </legend>
      <div className="q-body">
        {spec.why && <p className="q-why">{spec.why}</p>}
        {words && (
          <p className="q-recommended">
            Recommended: {words}
            {spec.recommended_reason && ` — ${spec.recommended_reason}`}{" "}
            {FILLED_IN.includes(spec.kind) && !form.decide && (
              <button type="button" className="link-btn" onClick={() => onChange(formOf(spec.recommended!))}>
                Fill this in
              </button>
            )}
          </p>
        )}
        {!form.decide && Control && (
          <Control
            spec={spec}
            form={form}
            onChange={onChange}
            name={name}
            inside={Boolean(inside)}
            invalid={Boolean(problem)}
          />
        )}
        {inside && (
          <div className="q-inline">
            <label>
              <input
                type="checkbox"
                checked={Boolean(form.decide)}
                onChange={(e) => onChange({ decide: e.target.checked })}
              />
              You decide
            </label>
          </div>
        )}
        {problem && (
          <p id={`${name}-problem`} className="q-problem" role="alert">
            {problem}
          </p>
        )}
      </div>
    </fieldset>
  );
}

const focusIn = (el: Element | null | undefined) =>
  (
    el?.querySelector<HTMLElement>("input, textarea") ??
    el?.querySelector<HTMLElement>("button:not(.link-btn)")
  )?.focus();

type UseQuestionAnswerOptions = {
  paused: boolean;
  onAnswered: ((settled: AgentQuestion) => void) | undefined;
  me: string;
  id: string;
  spec: QuestionSpec;
  setSettled: Dispatch<SetStateAction<AgentQuestion | null>>;
  shown: AgentQuestion;
  open: boolean;
  wasOpenRef: RefObject<boolean>;
  setNotSent: Dispatch<SetStateAction<boolean>>;
};

function useQuestionAnswer({
  paused,
  onAnswered,
  me,
  id,
  spec,
  setSettled,
  shown,
  open,
  wasOpenRef,
  setNotSent,
}: UseQuestionAnswerOptions) {
  const [said, setSaid] = useState("");
  const cardRef = useRef<HTMLDivElement>(null);
  const settledRef = useRef<HTMLDivElement>(null);
  const withinRef = useRef(false);
  const touchedRef = useRef(false);
  const busyRef = useRef(false);
  useEffect(() => {
    if (open) return;
    dropQuestionForm(me, id);
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    setSaid(`${settledWords(shown)}.`);
    if (touchedRef.current && !busyRef.current) setNotSent(true);
    const at = document.activeElement;
    if (withinRef.current && (!at || at === document.body || cardRef.current?.contains(at)))
      settledRef.current?.focus({ preventScroll: true });
  }, [open, me, id]);
  const [form, setForm] = useState<QuestionForm>(() => readQuestionForm(me, id));
  const [problems, setProblems] = useState<{ question: string | null; reason: string }[]>([]);
  const change = (part: QuestionForm) => {
    touchedRef.current = true;
    const next = { ...form, ...part };
    setForm(next);
    setProblems([]);
    saveQuestionForm(me, id, next);
  };
  const showProblems = (found: typeof problems) => {
    setProblems(found);
    const first = found[0]?.question;
    focusIn(
      first
        ? cardRef.current?.querySelector(`[data-question="${CSS.escape(first)}"]`)
        : cardRef.current?.querySelector(".q-field"),
    );
  };
  const [busy, setBusy] = useState(false);
  const send = async (answer: QuestionAnswer) => {
    if (busyRef.current || paused) return;
    busyRef.current = true;
    setBusy(true);
    setProblems([]);
    try {
      const now = await api.answerQuestion(id, answer);
      touchedRef.current = false;
      setSettled(now);
      onAnswered?.(now);
    } catch (err) {
      const detail = err instanceof ApiError ? err.detail : undefined;
      if (err instanceof ApiError && err.status === 409 && detail?.card) {
        setNotSent(true);
        setSettled(detail.card as AgentQuestion);
        onAnswered?.(detail.card as AgentQuestion);
      } else if (err instanceof ApiError && err.status === 422) {
        showProblems([{ question: detail?.question ?? null, reason: err.message }]);
      } else if (err instanceof ApiError && err.status === 404) {
        setProblems([{ question: null, reason: "This question is not open to you any more." }]);
      } else {
        setProblems([
          { question: null, reason: `Your answer was not sent. ${(err as Error).message || "Try again."}` },
        ]);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const submit = () => {
    const filled =
      spec.kind === "rank" && !form.order ? { ...form, order: spec.options?.map((o) => o.id) } : form;
    const checked = checkAnswer(spec, { ...filled, decide: false });
    if (checked.answer) void send(checked.answer);
    else showProblems(checked.problems);
  };
  return { said, cardRef, settledRef, withinRef, form, problems, change, busy, send, submit };
}

type AnswerQuestionFormProps = {
  spec: QuestionSpec;
  shown: AgentQuestion;
  form: QuestionForm;
  problems: { question: string | null; reason: string }[];
  change: (part: QuestionForm) => void;
  send: (answer: QuestionAnswer) => Promise<void>;
  submit: () => void;
  whole: string | undefined;
  blocked: boolean;
  corrected: boolean;
  yes: boolean | undefined;
  sendButton: (label: string) => JSX.Element;
};

function AnswerQuestionForm({
  spec,
  shown,
  form,
  problems,
  change,
  send,
  submit,
  whole,
  blocked,
  corrected,
  yes,
  sendButton,
}: AnswerQuestionFormProps) {
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if (spec.kind === "questionnaire" && e.key === "Enter" && e.target instanceof HTMLInputElement)
          e.preventDefault();
      }}
    >
      {spec.kind === "questionnaire" ? (
        <div className="q-parts">
          <p className="q-title">{spec.question}</p>
          {spec.why && <p className="q-why">{spec.why}</p>}
          {spec.questions?.map((q) => (
            <Field
              key={q.id}
              spec={q}
              inside={q}
              form={form.answers?.[q.id] ?? {}}
              problem={problems.find((p) => p.question === q.id)?.reason}
              onChange={(part) =>
                change({ answers: { ...form.answers, [q.id]: { ...form.answers?.[q.id], ...part } } })
              }
            />
          ))}
          {whole && (
            <p className="q-problem" role="alert">
              {whole}
            </p>
          )}
        </div>
      ) : spec.kind === "yes_no" ? (
        <fieldset className="q-field">
          <legend>{spec.question}</legend>
          {spec.why && <p className="q-why">{spec.why}</p>}
          {yes !== undefined && (
            <p className="q-recommended">
              Recommended: {recommendedWords(spec)}
              {spec.recommended_reason && ` — ${spec.recommended_reason}`}
            </p>
          )}
          {whole && (
            <p className="q-problem" role="alert">
              {whole}
            </p>
          )}
        </fieldset>
      ) : (
        <Field spec={spec} form={form} onChange={change} problem={whole} />
      )}

      <div className="q-buttons">
        {spec.kind === "yes_no" &&
          [true, false].map((v) => (
            <Button
              key={String(v)}
              size="sm"
              variant="outline"
              disabled={blocked}
              onClick={() => void send({ yes: v })}
            >
              {v ? spec.yes_label : spec.no_label} {yes === v && <Recommended />}
            </Button>
          ))}
        {spec.kind === "assumptions" && !corrected && (
          <Button
            size="sm"
            variant="accent"
            disabled={blocked}
            onClick={() =>
              void send({ items: (spec.assumptions ?? []).map((a) => ({ id: a.id, keep: true })) })
            }
          >
            <Check size={13} /> All correct
          </Button>
        )}
        {spec.kind === "assumptions"
          ? corrected && sendButton("Send corrections")
          : spec.kind !== "yes_no" &&
            sendButton(
              spec.kind === "questionnaire"
                ? "Send answers"
                : spec.kind === "rank"
                  ? "Send this order"
                  : "Send answer",
            )}
        <Button size="sm" variant="ghost" disabled={blocked} onClick={() => void send({ you_decide: true })}>
          {spec.kind === "questionnaire" ? "You decide all of it" : "You decide"}
        </Button>
      </div>
      {shown.expires_at && (
        <p className="q-note">
          <Clock size={11} aria-hidden="true" style={{ display: "inline", verticalAlign: "-1px" }} />{" "}
          {hasRecommendation(spec)
            ? `Without an answer by ${dateTime(shown.expires_at)}, the agent goes on with its recommendation.`
            : `Without an answer by ${dateTime(shown.expires_at)}, the run ends.`}
        </p>
      )}
    </form>
  );
}

export function QuestionCard({
  question,
  compact = false,
  paused = false,
  onAnswered,
}: {
  question: AgentQuestion;
  compact?: boolean;
  paused?: boolean;
  onAnswered?: (settled: AgentQuestion) => void;
}) {
  const { me, closed } = useSpace();
  const { question_id: id, spec } = question;
  const titleId = useId();
  const [settled, setSettled] = useState<AgentQuestion | null>(null);
  const shown = question.status === "pending" && settled ? settled : question;
  const open = shown.status === "pending";
  const wasOpenRef = useRef(open);
  const [notSent, setNotSent] = useState(false);
  const { said, cardRef, settledRef, withinRef, form, problems, change, busy, send, submit } =
    useQuestionAnswer({ paused, onAnswered, me, id, spec, setSettled, shown, open, wasOpenRef, setNotSent });
  const whole = problems.find((p) => !p.question)?.reason;
  const blocked = busy || paused;
  const corrected = Object.values(form.items ?? {}).some((i) => i.keep === false);
  const yes = spec.recommended && "yes" in spec.recommended ? spec.recommended.yes : undefined;
  const sendButton = (label: string) => (
    <Button type="submit" size="sm" variant="accent" disabled={blocked}>
      {busy ? <Spinner size={12} /> : <Check size={13} />}
      {busy ? "Sending…" : label}
    </Button>
  );
  return (
    <div
      ref={cardRef}
      role="group"
      aria-labelledby={titleId}
      className={cn(
        "approval-card approval-card-enhanced question-card",
        compact && "is-compact",
        open && "is-pending",
        shown.status === "answered" && "is-approved",
      )}
      data-testid="conclave-question-card"
      onFocus={() => {
        withinRef.current = true;
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) withinRef.current = false;
      }}
    >
      <div className="approval-card-head" style={{ marginBottom: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <MessageCircleQuestion size={15} aria-hidden="true" />
          <strong id={titleId} style={{ fontSize: 13 }}>
            {open ? "The agent has a question" : "Question from the agent"}
          </strong>
          <Badge live={open} variant={open ? "warning" : shown.status === "answered" ? "success" : "outline"}>
            {open ? "Waiting for an answer" : shown.status === "answered" ? "Answered" : "Closed"}
          </Badge>
          {question.space_name && <span className="lbl">in {question.space_name}</span>}
        </div>
      </div>

      {open && !closed ? (
        <AnswerQuestionForm
          spec={spec}
          shown={shown}
          form={form}
          problems={problems}
          change={change}
          send={send}
          submit={submit}
          whole={whole}
          blocked={blocked}
          corrected={corrected}
          yes={yes}
          sendButton={sendButton}
        />
      ) : (
        <div ref={settledRef} className="q-settled" tabIndex={-1}>
          <p className="q-title">{spec.question}</p>
          {spec.kind !== "questionnaire" && spec.why && <p className="q-why">{spec.why}</p>}
          {open ? (
            <p className="q-note">This room is closed, so the question can’t be answered here.</p>
          ) : (
            <>
              {shown.answer_text && <p className="q-answer">{shown.answer_text}</p>}
              <p className="q-note">
                {settledWords(shown)}
                {shown.settled_at && ` · ${dateTime(shown.settled_at)}`}
              </p>
              {notSent && <p className="q-problem">Your answer was not sent.</p>}
            </>
          )}
        </div>
      )}
      <span className="sr-only" role="status">
        {said}
      </span>
    </div>
  );
}
