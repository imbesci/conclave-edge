import type { QuestionForm } from "@/lib/questions/question-form";
import type { QuestionSpec } from "@/lib/questions/question-types";

export type Change = (part: QuestionForm) => void;
export type FieldProps = { spec: QuestionSpec; form: QuestionForm; onChange: Change; problem?: string };
export type ControlProps = Omit<FieldProps, "problem"> & { name: string; inside: boolean; invalid: boolean };
