import type { QuestionForm } from "@/lib/questions/question-form";
import type { QuestionAnswer, QuestionSpec, AssumptionAnswer } from "@/lib/questions/question-types";

export type Checked =
  | { answer: QuestionAnswer; problems?: undefined }
  | { answer?: undefined; problems: { question: string | null; reason: string }[] };
const wrong = (reason: string): Checked => ({ problems: [{ question: null, reason }] });
const isUntouched = (form: QuestionForm | undefined): boolean =>
  !form ||
  (!form.decide &&
    form.yes === undefined &&
    !form.option &&
    !form.options?.length &&
    !form.none &&
    !form.otherOn &&
    !form.order &&
    !form.text?.trim() &&
    !form.number?.trim() &&
    !Object.values(form.items ?? {}).some((i) => i.keep !== undefined) &&
    Object.values(form.answers ?? {}).every(isUntouched));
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
  if (places > most)
    return wrong(
      most === 0
        ? "Enter a whole number."
        : `At most ${most} ${most === 1 ? "decimal is" : "decimals are"} allowed.`,
    );
  if (spec.min != null && millionths(text) < millionths(spec.min))
    return wrong(`The least is ${spec.min}${unit}.`);
  if (spec.max != null && millionths(text) > millionths(spec.max))
    return wrong(`The most is ${spec.max}${unit}.`);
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
      if (spec.max_picks != null && picked > spec.max_picks)
        return wrong(`Choose at most ${spec.max_picks}.`);
      return { answer: { options, ...(other !== undefined && { other }) } };
    }
    case "rank":
      return form.order
        ? { answer: { order: form.order } }
        : wrong("Put the items in order, or keep the order shown.");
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
        else
          return wrong(
            item?.keep === false ? `Write what is right for “${a.text}”.` : `Keep or correct “${a.text}”.`,
          );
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
