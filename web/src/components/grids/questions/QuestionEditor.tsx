import { type Dispatch, type SetStateAction, useState } from "react";

import { RULES_BY_TYPE } from "@/lib/grids/flag-rules";
import { type AnswerType, type FlagRule, type FlagRuleWhen, type GridQuestion } from "@/lib/grids/grid-types";
import { Button } from "@/components/ui/Button";
import { GRID_INPUT, GRID_TEXTAREA } from "../shared/grid-styles";
import { QuestionTitleFields } from "./QuestionTitleFields";
import { FlagRuleFields } from "./FlagRuleFields";

type SingleQuestionFormProps = {
  value: GridQuestion;
  onChange: (next: GridQuestion) => void;
  lockTypeAndUnit?: boolean;
  submitLabel?: string;
  onSubmit?: () => void;
  onCancel?: () => void;
};

type QuestionFormProps = {
  value: GridQuestion;
  onChange: (next: GridQuestion) => void;
  lockTypeAndUnit: boolean;
  submitLabel: string | undefined;
  onSubmit: (() => void) | undefined;
  onCancel: (() => void) | undefined;
  rules: { value: FlagRuleWhen; label: string; needsValue: boolean }[];
  activeRule: FlagRule | null;
  selectedRuleMeta: { value: FlagRuleWhen; label: string; needsValue: boolean } | null | undefined;
  setType: (nextType: AnswerType) => void;
  setRuleWhen: (whenStr: string) => void;
  optionsText: string;
  setOptionsText: Dispatch<SetStateAction<string>>;
};

type ChoicesFieldProps = {
  value: GridQuestion;
  onChange: (next: GridQuestion) => void;
  optionsText: string;
  setOptionsText: Dispatch<SetStateAction<string>>;
};

function ChoicesField({ value, onChange, optionsText, setOptionsText }: ChoicesFieldProps) {
  return (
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
  );
}

function QuestionForm({
  value,
  onChange,
  lockTypeAndUnit,
  submitLabel,
  onSubmit,
  onCancel,
  rules,
  activeRule,
  selectedRuleMeta,
  setType,
  setRuleWhen,
  optionsText,
  setOptionsText,
}: QuestionFormProps) {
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
        <ChoicesField
          value={value}
          onChange={onChange}
          optionsText={optionsText}
          setOptionsText={setOptionsText}
        />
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
    <QuestionForm
      value={value}
      onChange={onChange}
      lockTypeAndUnit={lockTypeAndUnit}
      submitLabel={submitLabel}
      onSubmit={onSubmit}
      onCancel={onCancel}
      rules={rules}
      activeRule={activeRule}
      selectedRuleMeta={selectedRuleMeta}
      setType={setType}
      setRuleWhen={setRuleWhen}
      optionsText={optionsText}
      setOptionsText={setOptionsText}
    />
  );
}
