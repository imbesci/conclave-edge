import type { Artifact } from "@/lib/api";
import { type SubagentRun } from "../steps/nested-steps";
import { argOf, kindOf } from "../steps/step-groups";
import { type RunStep } from "../steps/run-step";
import { known } from "@/lib/runs/swimlane/waits";

const FILE_SOURCES: Record<string, string> = {
  xlsx: "excel",
  xlsm: "excel",
  xls: "excel",
  csv: "csv",
  docx: "word",
  doc: "word",
  pptx: "powerpoint",
  ppt: "powerpoint",
  pdf: "pdf",
  py: "python",
};
const fileSource = (name?: string | null): string | undefined => {
  const ext = /\.([a-z0-9]{2,5})$/i.exec((name ?? "").trim())?.[1];
  return ext ? FILE_SOURCES[ext.toLowerCase()] : undefined;
};
const KIND_SOURCES: Record<string, string> = {
  pdf: "pdf",
  xlsx: "excel",
  spreadsheet: "excel",
  docx: "word",
  document: "word",
  pptx: "powerpoint",
  presentation: "powerpoint",
  csv: "csv",
};
function stepSource(step: RunStep, files: Artifact[]): string | undefined {
  const place = step.tool.split(".")[0]!;
  if (place === "delegate") return undefined;
  if (step.tool === "sandbox.python") return "python";
  if (place !== "sandbox" && place !== "artifacts" && place !== "room_files") return place;
  const named = files.find((f) => step.args?.includes(f.artifact_id));
  const path = argOf(step, "path") ?? argOf(step, "output_path") ?? argOf(step, "title");
  return (
    fileSource(path) ??
    fileSource(named?.name) ??
    fileSource(named?.title) ??
    KIND_SOURCES[named?.kind ?? ""] ??
    place
  );
}
export function commonSource(steps: RunStep[], files: Artifact[]): string | undefined {
  const counts = new Map<string, number>();
  for (const source of known(steps.map((s) => stepSource(s, files))))
    counts.set(source, (counts.get(source) ?? 0) + 1);
  return [...counts].reduce<[string, number] | undefined>(
    (best, c) => (!best || c[1] > best[1] ? c : best),
    undefined,
  )?.[0];
}
const SAID_SOURCES: [RegExp, string][] = [
  [/\b(power\s?point|pptx|slides?|deck)\b/i, "powerpoint"],
  [/\b(excel|xlsx|spreadsheet|workbook)\b/i, "excel"],
  [/\b(pdf)\b/i, "pdf"],
  [/\b(word|docx)\b/i, "word"],
];
export function subtaskSource(run: SubagentRun, files: Artifact[]): string | undefined {
  const made = run.steps.filter((s) => kindOf(s.tool) === "make");
  const written = known(made.map((s) => stepSource(s, files))).find(
    (s) => s !== "sandbox" && s !== "artifacts",
  );
  const said = SAID_SOURCES.find(([words]) => words.test(run.title))?.[1];
  return written ?? said ?? commonSource(run.steps.slice(-3), files);
}
