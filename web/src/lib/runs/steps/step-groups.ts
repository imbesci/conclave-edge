import { MAKE, PLACES, EDITS } from "./phase-words";
import { isStepRunning, type RunStep } from "@/lib/runs/steps/run-step";

import { humanToolName } from "@/lib/format/tools";

export type StepGroup = { id: string; title: string; steps: RunStep[]; running: boolean; failed: number };

export type StepKind = "gather" | "make" | "code" | "delegate" | "other";
export type Kind = StepKind;
export function kindOf(tool: string): Kind {
  if (MAKE.has(tool)) return "make";
  if (tool.startsWith("sandbox.")) return "code";
  if (tool.startsWith("delegate.")) return "delegate";
  if (tool === "artifacts.read" || tool.split(".")[0]! in PLACES) return "gather";
  return "other";
}
function list(items: string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function argOf(step: RunStep, key: string): string | undefined {
  return new RegExp(`(?:^| · )${key}=(.+?)(?= · |$)`).exec(step.args ?? "")?.[1];
}
function titleOf(kind: Kind, steps: RunStep[], running: boolean): string {
  const say = (now: string, done: string) => (running ? now : done);
  const first = steps[0]!;
  if (kind === "gather") {
    const isRead = (s: RunStep) => /\.(read|get)$/.test(s.tool);
    const searched = [...new Set(steps.filter((s) => !isRead(s)).map((s) => PLACES[s.tool.split(".")[0]!]!))];
    const opened = new Set(steps.filter(isRead).map((s) => s.args || s.id)).size;
    const parts: string[] = [];
    if (searched.length) parts.push(`${say("searching", "searched")} ${list(searched)}`);
    if (opened) parts.push(`${say("reading", "read")} ${opened} source${opened === 1 ? "" : "s"}`);
    const text = parts.join(", ");
    return text[0]!.toUpperCase() + text.slice(1);
  }
  if (kind === "make") {
    const path = argOf(first, "path") ?? argOf(first, "output_path") ?? argOf(first, "title");
    const name = path?.split("/").pop() ?? "a file";
    return EDITS.has(first.tool)
      ? `${say("Editing", "Edited")} ${name}`
      : `${say("Creating", "Created")} ${name}`;
  }
  if (kind === "delegate") {
    if (first.title) return first.title;
    const who = first.tool.slice("delegate.".length);
    if (who === "researcher") return say("Researching further", "Researched further");
    if (who === "reviewer") return say("Double-checking the work", "Double-checked the work");
    return say("Handing off a part", "Handed off a part");
  }
  if (kind === "code") {
    if (steps.some((s) => s.tool === "sandbox.python" || s.tool === "sandbox.exec")) {
      return steps.some((s) => s.tool === "sandbox.office_inspect")
        ? say("Checking the file", "Checked the file")
        : say("Running Python", "Ran Python");
    }
    if (steps.every((s) => s.tool === "sandbox.office_inspect"))
      return say("Checking the file", "Checked the file");
    if (steps.every((s) => s.tool === "sandbox.office_preview_slides"))
      return say("Previewing the slides", "Previewed the slides");
    if (steps.every((s) => s.tool === "sandbox.acquire"))
      return say("Starting a sandbox", "Started a sandbox");
    if (steps.every((s) => s.tool === "sandbox.load_data")) return say("Loading data", "Loaded data");
    if (steps.length === 1) return humanToolName(first.tool);
    return say("Working in the sandbox", "Worked in the sandbox");
  }
  return steps.length === 1
    ? first.label || humanToolName(first.tool)
    : `${humanToolName(first.tool)} and more`;
}

export function groupSteps(steps: RunStep[]): StepGroup[] {
  const groups: { kind: Kind; role: string; steps: RunStep[] }[] = [];
  for (const step of steps) {
    const kind = kindOf(step.tool);
    const role = step.role ?? "";
    const last = groups[groups.length - 1];
    const joins = kind === "gather" || kind === "code" || kind === "other";
    if (last && joins && last.kind === kind && last.role === role) last.steps.push(step);
    else groups.push({ kind, role, steps: [step] });
  }
  return groups.map((g) => {
    const running = g.steps.some(isStepRunning);
    return {
      id: g.steps[0]!.id,
      title: titleOf(g.kind, g.steps, running),
      steps: g.steps,
      running,
      failed: g.steps.filter((s) => !isStepRunning(s) && (s.status === "failed" || Boolean(s.error))).length,
    };
  });
}
