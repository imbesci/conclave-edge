import { Input } from "@/components/ui/Input";
import { Choice } from "./Choice";
import { Other } from "./Other";
import { isRecommended } from "./question-helpers";
import type { ControlProps, FieldProps } from "./question-types";
import { recommendedWords } from "@/lib/questions/question-words";
import { formOf } from "@/lib/questions/question-form";
import { type QuestionSpec } from "@/lib/questions/question-types";
import { type ReactNode, useId } from "react";
import { Assumptions } from "./Assumptions";
import { Rank } from "./Rank";
import { Compare } from "./Compare";

export function YesNo({ spec, form, onChange, name }: ControlProps) {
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
export function PickOne({ spec, form, onChange, name }: ControlProps) {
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
export function PickSeveral({ spec, form, onChange, name }: ControlProps) {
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
export function Written({ spec, form, onChange, invalid }: ControlProps) {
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
export function NumberField({ spec, form, onChange, invalid, name }: ControlProps) {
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
export function Field({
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
