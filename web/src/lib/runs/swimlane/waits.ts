import type { SwimlaneTask } from "@/components/affectui/swimlane/swimlane-types";
import type { SubagentStatus } from "../steps/nested-steps";
import type { RunStep } from "../steps/run-step";

export const LONG_THINK = 15;
export const LABEL_LENGTH = 48;
export const WAITS = "Waiting for approval";
export const WAITS_FOR_ANSWER = "Waiting for an answer";
export const asks = (steps: RunStep[]) =>
  steps.some((s) => s.status === "waiting" && s.tool === "questions.ask");
export const parseMs = (value?: string | number | null): number | undefined => {
  const ms = typeof value === "string" ? Date.parse(value) : value;
  return ms !== undefined && ms !== null && Number.isFinite(ms) ? ms : undefined;
};

export function oneLine(text: string | null | undefined, max = 56): string {
  const line = (text ?? "").trim().replace(/\s+/g, " ");
  if (line.length <= max) return line;
  const space = line.slice(0, max).lastIndexOf(" ");
  return `${line.slice(0, space > max * 0.6 ? space : max - 1).replace(/[\s.,;:\-\uD800-\uDBFF]+$/, "")}…`;
}
export const startMs = (s: RunStep) => parseMs(s.startedAt) ?? parseMs(s.queuedAt);
export const known = <T>(values: (T | undefined)[]) => values.filter((v): v is T => v !== undefined);
export const isOpen = (status: SubagentStatus) => status !== "done" && status !== "failed";
export const isBusy = (steps: RunStep[], waits: boolean) => {
  const running = steps.filter((s) => s.status === "running").length;
  return running > (waits && !steps.some((s) => s.status === "waiting") ? 1 : 0);
};
export const makeWait = (pill: SwimlaneTask, words = WAITS) => {
  pill.meta = [pill.label, pill.meta].filter(Boolean).join(" · ");
  pill.label = words;
  pill.status = "paused";
};
