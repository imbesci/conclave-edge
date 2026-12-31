import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import {
  ANSWER_TYPE_LABELS,
  RULES_BY_TYPE,
  type AnswerType,
  type FlagRule,
  type FlagRuleWhen,
  type GridQuestion,
} from "@/lib/grids";
import { Badge, Button } from "../ui/primitives";
import { GRID_INPUT, GRID_TEXTAREA } from "./ui";

const UNIT_PRESETS = ["$m", "x", "%", "bps", "months", "$", "sq ft"];

export function emptyQuestion(): GridQuestion {
  return {
    title: "",
    question: "",
    answer_type: "text",
    unit: "",
    options: [],
    guidance: "",
    flag_rule: null,
  };
}

type SingleQuestionFormProps = {
  value: GridQuestion;
  onChange: (next: GridQuestion) => void;
  lockTypeAndUnit?: boolean;
  submitLabel?: string;
  onSubmit?: () => void;
  onCancel?: () => void;
};

type QuestionTitleFieldsProps = {
  value: GridQuestion;
  onChange: (next: GridQuestion) => void;
  lockTypeAndUnit: boolean;
  setType: (nextType: AnswerType) => void;
};

function QuestionTitleFields({ value, onChange, lockTypeAndUnit, setType }: QuestionTitleFieldsProps) {
  return (
    <div className="grid grid-cols-[1fr_140px_110px] max-[680px]:grid-cols-1 gap-2">
      <div>
        <label className="lbl block mb-1">Column title</label>
        <input
          className={GRID_INPUT}
          value={value.title}
          maxLength={80}
          placeholder="e.g. Max leverage"
          onChange={(e) => onChange({ ...value, title: e.target.value })}
        />
      </div>
      <div>
        <label className="lbl block mb-1">Answer type</label>
        <select
          className="grids-select !w-full !max-w-none"
          value={value.answer_type}
          disabled={lockTypeAndUnit}
          onChange={(e) => setType(e.target.value as AnswerType)}
        >
          {(Object.keys(ANSWER_TYPE_LABELS) as AnswerType[]).map((t) => (
            <option key={t} value={t}>
              {ANSWER_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="lbl block mb-1">Unit</label>
        <input
          className={GRID_INPUT}
          value={value.unit}
          maxLength={20}
          disabled={lockTypeAndUnit || value.answer_type !== "number"}
          placeholder={value.answer_type === "number" ? "e.g. $m, x" : "—"}
          list="conclave-grid-units"
          onChange={(e) => onChange({ ...value, unit: e.target.value })}
        />
        <datalist id="conclave-grid-units">
          {UNIT_PRESETS.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
      </div>
    </div>
  );
}

type FlagRuleFieldsProps = {
  value: GridQuestion;
  onChange: (next: GridQuestion) => void;
  rules: { value: FlagRuleWhen; label: string; needsValue: boolean }[];
  activeRule: FlagRule | null;
  selectedRuleMeta: { value: FlagRuleWhen; label: string; needsValue: boolean } | null | undefined;
  setRuleWhen: (whenStr: string) => void;
};

function FlagRuleFields({
  value,
  onChange,
  rules,
  activeRule,
  selectedRuleMeta,
  setRuleWhen,
}: FlagRuleFieldsProps) {
  return (
    <div className="flex gap-2 flex-wrap items-end">
      <div className="min-w-[150px]">
        <label className="lbl block mb-1">Flag rule (optional)</label>
        <select
          className="grids-select !w-full !max-w-none"
          value={activeRule?.when ?? ""}
          onChange={(e) => setRuleWhen(e.target.value)}
        >
          <option value="">No automatic flag</option>
          {rules.map((r) => (
            <option key={r.value} value={r.value}>
              Flag when: {r.label}
            </option>
          ))}
        </select>
      </div>

      {activeRule && selectedRuleMeta?.needsValue && (
        <div className="min-w-[130px] flex-[0_1_160px]">
          <label className="lbl block mb-1">Threshold / value</label>
          {value.answer_type === "yes_no" ? (
            <select
              className="grids-select !w-full !max-w-none"
              value={activeRule.value}
              onChange={(e) => onChange({ ...value, flag_rule: { ...activeRule, value: e.target.value } })}
            >
              <option value="Yes">Yes</option>
              <option value="No">No</option>
            </select>
          ) : value.answer_type === "choice" && value.options.length > 0 ? (
            <select
              className="grids-select !w-full !max-w-none"
              value={activeRule.value}
              onChange={(e) => onChange({ ...value, flag_rule: { ...activeRule, value: e.target.value } })}
            >
              <option value="">Pick choice…</option>
              {value.options.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          ) : (
            <input
              className={GRID_INPUT}
              type={value.answer_type === "date" ? "date" : "text"}
              value={activeRule.value}
              placeholder={value.answer_type === "number" ? "e.g. 6" : "Value"}
              onChange={(e) => onChange({ ...value, flag_rule: { ...activeRule, value: e.target.value } })}
            />
          )}
        </div>
      )}

      {activeRule && (
        <div className="flex-[1_1_180px]">
          <label className="lbl block mb-1">Flag explanation (optional)</label>
          <input
            className={GRID_INPUT}
            value={activeRule.note}
            maxLength={200}
            placeholder="e.g. High for a maintenance covenant."
            onChange={(e) => onChange({ ...value, flag_rule: { ...activeRule, note: e.target.value } })}
          />
        </div>
      )}
    </div>
  );
}

export function SingleQuestionForm({
  value,
  onChange,
  lockTypeAndUnit = false,
  submitLabel,
  onSubmit,
  onCancel,
}: SingleQuestionFormProps) {
  const rules = RULES_BY_TYPE[value.answer_type];
  const activeRule = value.flag_rule;
  const selectedRuleMeta = activeRule ? rules.find((r) => r.value === activeRule.when) : null;
  const setType = (nextType: AnswerType) => {
    const validWhens = new Set(RULES_BY_TYPE[nextType].map((r) => r.value));
    onChange({
      ...value,
      answer_type: nextType,
      unit: nextType === "number" ? value.unit : "",
      options: nextType === "choice" ? value.options : [],
      flag_rule: activeRule && validWhens.has(activeRule.when) ? activeRule : null,
    });
  };
  const setRuleWhen = (whenStr: string) => {
    if (!whenStr) return onChange({ ...value, flag_rule: null });
    const when = whenStr as FlagRuleWhen;
    const def = rules.find((r) => r.value === when);
    const next: FlagRule = {
      when,
      value: def?.needsValue ? activeRule?.value || (value.answer_type === "yes_no" ? "Yes" : "") : "",
      note: activeRule?.note || "",
    };
    onChange({ ...value, flag_rule: next });
  };
  const [optionsText, setOptionsText] = useState(value.options.join("\n"));
  return (
    <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3 flex flex-col gap-2.5">
      <QuestionTitleFields
        value={value}
        onChange={onChange}
        lockTypeAndUnit={lockTypeAndUnit}
        setType={setType}
      />

      <div>
        <label className="lbl block mb-1">Question to ask of every file</label>
        <textarea
          className={GRID_TEXTAREA}
          rows={2}
          maxLength={1000}
          value={value.question}
          placeholder="e.g. What is the maximum leverage ratio the borrower must maintain at closing?"
          onChange={(e) => onChange({ ...value, question: e.target.value })}
        />
      </div>

      {value.answer_type === "choice" && (
        <div>
          <label className="lbl block mb-1">Allowed choices (one per line, at least two)</label>
          <textarea
            className={GRID_TEXTAREA}
            rows={3}
            value={optionsText}
            placeholder={"Always tested\nSpringing\nNone"}
            onChange={(e) => {
              const raw = e.target.value;
              setOptionsText(raw);
              onChange({
                ...value,
                options: [
                  ...new Set(
                    raw
                      .split(/\r?\n/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                  ),
                ].slice(0, 20),
              });
            }}
          />
        </div>
      )}

      <div>
        <label className="lbl block mb-1">Guidance or red-flag instructions (optional)</label>
        <input
          className={GRID_INPUT}
          value={value.guidance}
          maxLength={600}
          placeholder="e.g. Give the first test level if it steps down; flag any covenant-lite terms."
          onChange={(e) => onChange({ ...value, guidance: e.target.value })}
        />
      </div>

      <FlagRuleFields
        value={value}
        onChange={onChange}
        rules={rules}
        activeRule={activeRule}
        selectedRuleMeta={selectedRuleMeta}
        setRuleWhen={setRuleWhen}
      />

      {(onSubmit || onCancel) && (
        <div className="flex justify-end gap-2 mt-0.5">
          {onCancel && (
            <Button size="sm" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
          {onSubmit && (
            <Button
              size="sm"
              variant="accent"
              disabled={
                !value.title.trim() ||
                !value.question.trim() ||
                (value.answer_type === "choice" && value.options.length < 2)
              }
              onClick={onSubmit}
            >
              {submitLabel || "Save question"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function QuestionListBuilder({
  questions,
  onChange,
  maxQuestions = 40,
}: {
  questions: GridQuestion[];
  onChange: (next: GridQuestion[]) => void;
  maxQuestions?: number;
}) {
  const [draft, setDraft] = useState<GridQuestion>(emptyQuestion);
  const [adding, setAdding] = useState(questions.length === 0);

  const addDraft = () => {
    if (!draft.title.trim() || !draft.question.trim() || questions.length >= maxQuestions) return;
    onChange([...questions, { ...draft, title: draft.title.trim(), question: draft.question.trim() }]);
    setDraft(emptyQuestion());
    setAdding(false);
  };

  return (
    <div className="flex flex-col gap-2">
      {questions.map((q, idx) => (
        <div
          key={`${q.title}-${idx}`}
          className="flex items-start justify-between gap-2.5 px-3 py-[9px] border border-[var(--line)] rounded-lg bg-[var(--card)]"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <strong className="text-[13px]">{q.title}</strong>
              <Badge variant="outline">
                {ANSWER_TYPE_LABELS[q.answer_type]}
                {q.unit ? ` · ${q.unit}` : ""}
              </Badge>
              {q.flag_rule && (
                <Badge variant="warning">
                  Flag: {q.flag_rule.when.replace("_", " ")} {q.flag_rule.value}
                </Badge>
              )}
            </div>
            <div className="lbl mt-0.5">{q.question}</div>
          </div>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Remove ${q.title}`}
            onClick={() => onChange(questions.filter((_, i) => i !== idx))}
          >
            <Trash2 size={13} />
          </Button>
        </div>
      ))}

      {adding ? (
        <SingleQuestionForm
          value={draft}
          onChange={setDraft}
          submitLabel="Add question"
          onSubmit={addDraft}
          onCancel={questions.length > 0 ? () => setAdding(false) : undefined}
        />
      ) : (
        questions.length < maxQuestions && (
          <div>
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus size={13} /> Add custom question
            </Button>
          </div>
        )
      )}
    </div>
  );
}
