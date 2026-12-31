import { resolveSourceProvider } from "@/components/affectui/source-badge/source-badge-helpers";
import { sourceProviderLabel } from "@/components/affectui/source-badge/source-provider-label";
import type { ThinkingSource } from "@/components/affectui/thinking-state/thinking-state-types";
import type { Artifact } from "@/lib/api";
import type { RunStep } from "../steps/run-step";
import {
  WRITE_VERB_RE,
  READ_VERB_RE,
  parseArgValue,
  extractFilenameFromText,
} from "@/lib/runs/thinking/step-arguments";
import { trustedStepUrl, humanTitleFromUrl } from "@/lib/runs/thinking/step-urls";

export function isGatherStep(step: RunStep): boolean {
  if (step.replaySafe === false) return false;
  const dot = step.tool.indexOf(".");
  const prefix = (dot >= 0 ? step.tool.slice(0, dot) : step.tool).toLowerCase();
  const verb = (dot >= 0 ? step.tool.slice(dot + 1) : "").toLowerCase();
  if (prefix === "sandbox" || prefix === "delegate" || prefix === "actions") return false;
  if (WRITE_VERB_RE.test(verb)) return false;
  if (step.tool === "artifacts.read") return true;
  if (READ_VERB_RE.test(verb)) return true;
  return false;
}

export function runStepToThinkingSource(step: RunStep, files?: Artifact[]): ThinkingSource | null {
  const prefix = (step.tool.split(".")[0] ?? "").toLowerCase();
  const explicitUrl = parseArgValue(step.args, ["url", "href", "link"]);
  const resolvedPrefix = resolveSourceProvider({ provider: prefix });
  const safeUrl = trustedStepUrl(prefix, explicitUrl, resolvedPrefix);

  const rawPath = parseArgValue(step.args, ["path", "out", "output_path", "file", "filename"]);
  const explicitTitle = parseArgValue(step.args, ["title", "name", "subject", "slug"]);
  const artifactRef = parseArgValue(step.args, ["artifact", "artifact_id"]);
  const recordRef = parseArgValue(step.args, [
    "doc",
    "doc_id",
    "record",
    "record_id",
    "grid",
    "grid_id",
    "diagram",
    "diagram_id",
    "id",
    "object_ref",
    "ref",
  ]);
  const query = parseArgValue(step.args, ["query", "q", "search", "channel", "table", "ticker", "symbol"]);
  const sheet = parseArgValue(step.args, ["sheet"]);

  const lookupId = (artifactRef ?? recordRef)?.split("#")[0];
  const matchedFile = lookupId && files ? files.find((f) => f.artifact_id === lookupId) : undefined;

  const detailFilename = extractFilenameFromText(step.detail);
  const pathLeaf = rawPath ? rawPath.split("/").pop() : undefined;
  const filename =
    matchedFile?.name ??
    pathLeaf ??
    extractFilenameFromText(explicitTitle) ??
    detailFilename ??
    extractFilenameFromText(step.label);

  const isFileServer = prefix === "artifacts" || prefix === "room_files";
  const resolved = resolveSourceProvider({
    provider: isFileServer ? (filename ? undefined : prefix) : prefix,
    url: safeUrl,
    filename,
  });

  const providerName = sourceProviderLabel(resolved);
  const baseTitle =
    matchedFile?.title ||
    matchedFile?.name ||
    explicitTitle ||
    filename ||
    query ||
    recordRef ||
    artifactRef ||
    humanTitleFromUrl(safeUrl) ||
    step.label ||
    step.tool;

  const cleanTitle = (
    sheet && baseTitle && !baseTitle.includes(sheet) ? `${baseTitle} (${sheet})` : baseTitle
  ).trim();
  if (!cleanTitle) return null;

  const redundantPrefix =
    cleanTitle.toLowerCase().startsWith(providerName.toLowerCase()) || Boolean(isFileServer && filename);

  const dedupeRef = (matchedFile?.artifact_id ?? lookupId ?? safeUrl ?? cleanTitle).toLowerCase();

  return {
    id: `${resolved}:${dedupeRef}`,
    provider: resolved,
    providerName: redundantPrefix ? undefined : providerName,
    title: cleanTitle,
    url: safeUrl,
    filename,
    meta: step.detail || step.args || undefined,
  };
}
