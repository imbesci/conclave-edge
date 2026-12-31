import { Input } from "@/components/ui/Input";
import { type QuestionForm, MAX_OTHER } from "@/lib/questions/question-form";
import { Choice } from "./Choice";
import type { Change } from "./question-types";

export function Other({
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
