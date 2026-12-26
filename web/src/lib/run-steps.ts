import { humanToolName } from "./utils";

/** One tool call, from the live stream or from the saved run. */
export type RunStep = {
  id: string;
  tool: string;
  label: string;
  role?: string;
  status: string;
  args?: string;
  detail?: string;
  error?: string;
};

export type StepGroup = { id: string; title: string; steps: RunStep[]; running: boolean; failed: number };

type Kind = "gather" | "make" | "code" | "delegate" | "other";

const MAKE = new Set([
  "sandbox.office_create",
  "sandbox.office_mutate",
  "sandbox.render_deliverable",
  "sandbox.export",
  "artifacts.create",
  "artifacts.revise",
]);
const EDITS = new Set(["sandbox.office_mutate", "artifacts.revise"]);

const PLACES: Record<string, string> = {
  store1: "the warehouse",
  crm: "client notes",
  docs: "research",
  room_files: "uploaded files",
  memory: "pinned context",
};

/** What the agent is at between its steps. A long script takes minutes to write, so say what it is and how far it is. */
export function phaseWords(
  d: { phase?: string; writing?: { tool: string; lines: number; chars?: number; preview?: string } | null } | undefined,
  quietSec = 0,
): string {
  if (d?.phase === "writing" && d.writing) {
    const { tool, lines, chars } = d.writing;
    const what =
      tool === "sandbox.python" || tool === "sandbox.exec"
        ? "Writing code"
        : MAKE.has(tool) || tool === "sandbox.write_file"
          ? "Writing the file"
          : tool.startsWith("diagrams.")
            ? "Drawing the diagram"
            : "Preparing the next step";
    const sizeLabel =
      typeof chars === "number" && chars >= 1024
        ? `${(chars / 1024).toFixed(1)} KB`
        : typeof chars === "number" && chars >= 120
          ? `${chars} chars`
          : "";
    if (lines > 1) return sizeLabel ? `${what} · ${lines} lines · ${sizeLabel}` : `${what} · ${lines} lines`;
    if (sizeLabel) return `${what} · ${sizeLabel}`;
    return what;
  }
  if (d?.phase !== "token" && d?.phase !== "thinking") return "Working";
  // Some models send a tool call only once all of it is written.
  if (quietSec >= 5) return "Preparing the next step";
  return d.phase === "token" ? "Writing" : "Reasoning";
}

/** "42s", "3m 05s", "1h 02m" */
export function elapsedWords(sec: number): string {
  const two = (n: number) => String(n).padStart(2, "0");
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${two(sec % 60)}s`;
  return `${Math.floor(sec / 3600)}h ${two(Math.floor((sec % 3600) / 60))}m`;
}

export function isStepRunning(step: RunStep): boolean {
  return step.status === "running" || step.status === "waiting";
}

/** Saved steps in order, updated by any live ones. A step that finished in either stays finished. */
export function mergeSteps(saved: RunStep[], live: RunStep[]): RunStep[] {
  const out = new Map(saved.map((s) => [s.id, s]));
  for (const step of live) {
    const known = out.get(step.id);
    if (!known) out.set(step.id, step);
    else if (isStepRunning(known)) {
      out.set(step.id, {
        ...known,
        ...step,
        args: step.args || known.args,
        detail: step.detail || known.detail,
      });
    }
  }
  return [...out.values()];
}

function kindOf(tool: string): Kind {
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

function argOf(step: RunStep, key: string): string | undefined {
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
    return EDITS.has(first.tool) ? `${say("Editing", "Edited")} ${name}` : `${say("Creating", "Created")} ${name}`;
  }
  if (kind === "delegate") {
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
    if (steps.every((s) => s.tool === "sandbox.office_inspect")) return say("Checking the file", "Checked the file");
    if (steps.every((s) => s.tool === "sandbox.acquire")) return say("Starting a sandbox", "Started a sandbox");
    if (steps.length === 1) return humanToolName(first.tool);
    return say("Working in the sandbox", "Worked in the sandbox");
  }
  return steps.length === 1 ? first.label || humanToolName(first.tool) : `${humanToolName(first.tool)} and more`;
}

/** Runs of similar steps by the same agent become one line, so fifty calls read as a short story. */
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
