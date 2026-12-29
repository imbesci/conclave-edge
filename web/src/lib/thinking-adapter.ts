import type { Artifact, StreamDraft } from "./api";
import {
  nestSteps,
  phaseWords,
  type RunStep,
  type StepGroup,
  type SubagentInfo,
  type SubagentRun,
} from "./run-steps";
import {
  resolveSourceProvider,
  sourceProviderLabel,
  type KnownSourceProvider,
  type SourceBadgeProps,
} from "@/components/affectui/source-badge";
import type { ThinkingSource, ThinkingStep } from "@/components/affectui/thinking-state";
import type { GroupedCitation } from "./utils";

/** Verbs that strictly read/search external or internal sources (never mutate or send). */
const READ_VERB_RE =
  /^(?:search|read|get|fetch|query|list|lookup|find|aggregate|browse|retrieve|quote|view|describe|pull|sync|check)(?:_|$)/i;

/** Verbs that mutate, send, post, or export — never classified as a source search. */
const WRITE_VERB_RE =
  /(?:^|_)(?:send|post|create|write|update|delete|remove|mutate|revise|edit|export|approve|put|patch|insert|drop|publish|reply|comment|schedule|book|submit|release|reset)(?:_|$)/i;

const WEB_FETCH_PREFIXES = new Set(["web", "search", "browser", "fetch", "google", "bing", "exa", "tavily", "perplexity"]);

/** Precompiled arg extractors matching real harness `summarizeArgs` keys + common MCP keys (M1). */
const ARG_KEYS = [
  "url",
  "href",
  "link",
  "path",
  "out",
  "output_path",
  "artifact",
  "artifact_id",
  "doc",
  "doc_id",
  "record",
  "record_id",
  "grid",
  "grid_id",
  "diagram",
  "diagram_id",
  "sheet",
  "title",
  "slug",
  "subject",
  "query",
  "q",
  "search",
  "channel",
  "table",
  "ticker",
  "symbol",
  "id",
  "object_ref",
  "ref",
  "file",
  "filename",
  "name",
] as const;

const ARG_REGEXES = new Map<string, RegExp>(
  ARG_KEYS.map((key) => [key, new RegExp(`(?:^| · )${key}=(.+?)(?= · |$)`)]),
);

const FILENAME_RE = /\b[\w.-]+\.(?:pdf|xlsx|xls|xlsm|docx|doc|pptx|ppt|csv|tsv|py|sql)\b/i;
const HTTP_URL_RE = /^https?:\/\/[^\s"'<>)\]]+$/i;

function isGatherStep(step: RunStep): boolean {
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

function parseArgValue(args: string | undefined, keys: readonly string[]): string | undefined {
  if (!args) return undefined;
  for (const key of keys) {
    const re = ARG_REGEXES.get(key);
    if (!re) continue;
    const match = re.exec(args);
    const val = match?.[1]?.trim();
    if (val) return val.replace(/^["']|["']$/g, "");
  }
  return undefined;
}

function extractFilenameFromText(text?: string): string | undefined {
  if (!text) return undefined;
  return FILENAME_RE.exec(text)?.[0];
}

function humanTitleFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const segs = parsed.pathname
      .split("/")
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      });
    if (host.endsWith("wikipedia.org") && segs[0] === "wiki" && segs[1]) {
      return segs[1].replace(/_/g, " ");
    }
    if ((host === "x.com" || host === "twitter.com") && segs[0]) {
      return segs[0].startsWith("@") ? segs[0] : `@${segs[0]}`;
    }
    if (host === "github.com" && segs.length >= 2) {
      return `${segs[0]}/${segs[1]}`;
    }
    const last = segs[segs.length - 1];
    if (last) return last.replace(/[_-]+/g, " ");
    return host;
  } catch {
    return undefined;
  }
}

/**
 * Only returns a linkable URL when it comes from an explicit URL argument on a web tool,
 * or when the URL's resolved provider matches the step's connector (M4).
 */
function trustedStepUrl(prefix: string, rawUrl: string | undefined, resolvedPrefix: KnownSourceProvider): string | undefined {
  if (!rawUrl || !HTTP_URL_RE.test(rawUrl)) return undefined;
  if (WEB_FETCH_PREFIXES.has(prefix)) return rawUrl;
  const urlProvider = resolveSourceProvider({ url: rawUrl });
  if (urlProvider !== "web" && urlProvider === resolvedPrefix) return rawUrl;
  return undefined;
}

/** Converts one Conclave `RunStep` into a rich `ThinkingSource` chip using real harness argument keys. */
export function runStepToThinkingSource(step: RunStep, files?: Artifact[]): ThinkingSource | null {
  const prefix = (step.tool.split(".")[0] ?? "").toLowerCase();
  const explicitUrl = parseArgValue(step.args, ["url", "href", "link"]);
  const resolvedPrefix = resolveSourceProvider({ provider: prefix });
  const safeUrl = trustedStepUrl(prefix, explicitUrl, resolvedPrefix);

  // Separate file paths from free-text titles so titles containing "/" (e.g. "Q1/Q2 comparison") are never truncated (L5)
  const rawPath = parseArgValue(step.args, ["path", "out", "output_path", "file", "filename"]);
  const explicitTitle = parseArgValue(step.args, ["title", "name", "subject", "slug"]);
  const artifactRef = parseArgValue(step.args, ["artifact", "artifact_id"]);
  const recordRef = parseArgValue(step.args, ["doc", "doc_id", "record", "record_id", "grid", "grid_id", "diagram", "diagram_id", "id", "object_ref", "ref"]);
  const query = parseArgValue(step.args, ["query", "q", "search", "channel", "table", "ticker", "symbol"]);
  const sheet = parseArgValue(step.args, ["sheet"]);

  const lookupId = (artifactRef ?? recordRef)?.split("#")[0];
  const matchedFile = lookupId && files ? files.find((f) => f.artifact_id === lookupId) : undefined;

  // For artifacts.read / room_files.read, harness often places the filename in step.detail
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

  const cleanTitle = (sheet && baseTitle && !baseTitle.includes(sheet) ? `${baseTitle} (${sheet})` : baseTitle).trim();
  if (!cleanTitle) return null;

  const redundantPrefix =
    cleanTitle.toLowerCase().startsWith(providerName.toLowerCase()) ||
    Boolean(isFileServer && filename);

  // Stable deduplication key (without step.id) so repeated reads of the same file/doc collapse cleanly (H3)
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

/** Converts a Conclave `GroupedCitation` (from `groupCitations`) into a `ThinkingSource` with rich badge props. */
export function groupedCitationToSource(group: GroupedCitation): ThinkingSource {
  const first = group.items[0];
  const candidateUrl = HTTP_URL_RE.test(group.baseRef)
    ? group.baseRef
    : first?.object_ref && HTTP_URL_RE.test(first.object_ref)
      ? first.object_ref
      : undefined;
  const filename = extractFilenameFromText(group.label) ?? extractFilenameFromText(group.baseRef);
  const isFileServer = group.server === "room_files" || group.server === "artifacts";
  const provider = resolveSourceProvider({
    provider: isFileServer ? (filename ? undefined : group.server) : group.server,
    url: candidateUrl,
    filename,
  });
  const providerLabel = sourceProviderLabel(provider);
  const redundant = group.label.toLowerCase().startsWith(providerLabel.toLowerCase()) || Boolean(filename);

  return {
    id: group.key,
    provider,
    providerName: redundant ? undefined : providerLabel,
    title: group.label,
    url: candidateUrl,
    filename,
    meta: group.badge && group.badge !== providerLabel ? group.badge : undefined,
  };
}

/** Shared `SourceBadge` props for `CiteStrip` and `ProofDrawer` pills. */
export function sourceBadgePropsForCitation(group: GroupedCitation): SourceBadgeProps {
  const src = groupedCitationToSource(group);
  return {
    provider: src.provider,
    url: src.url,
    filename: src.filename,
  };
}

type InternalStep = ThinkingStep & {
  _failedCount: number;
  _firstError?: string;
};

function firstLine(text?: string): string | undefined {
  if (!text) return undefined;
  const line = text.split(/\r?\n/).find((l) => l.trim())?.trim();
  if (!line) return undefined;
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}

function formatFailureDetail(failedCount: number, firstError?: string): string | undefined {
  if (failedCount <= 0) return undefined;
  const prefix = `${failedCount} ${failedCount === 1 ? "step" : "steps"} failed`;
  const brief = firstLine(firstError);
  return brief ? `${prefix}: ${brief}` : prefix;
}

function stepGroupToInternalStep(
  group: StepGroup,
  files: Artifact[] | undefined,
  runOutcome: RunOutcome,
): InternalStep {
  const showFailures = runOutcome === "failed";
  const allFailed =
    showFailures &&
    group.failed > 0 &&
    !group.running &&
    group.steps.every((s) => s.status === "failed" || Boolean(s.error));
  const allQueued = group.running && group.steps.every((s) => s.status === "queued");
  const waitingStep = group.running ? group.steps.find((s) => s.status === "waiting") : undefined;
  const firstErr = group.steps.find((s) => s.error)?.error;

  // Settle interrupted steps when the run ended as failed/cancelled (M2)
  let status: ThinkingStep["status"];
  let interrupted = false;
  if (group.running) {
    if (runOutcome === "running") {
      status = allQueued ? "pending" : "active";
    } else if (runOutcome === "done") {
      status = "done";
    } else {
      status = "error";
      interrupted = true;
    }
  } else {
    status = allFailed ? "error" : "done";
  }

  // Require EVERY step in the group to be a read/gather step so writes are never labelled "Searched" (H4)
  const isSearch = group.steps.length > 0 && group.steps.every(isGatherStep);

  const sources: ThinkingSource[] = [];
  if (isSearch) {
    const seen = new Set<string>();
    for (const s of group.steps) {
      const chip = runStepToThinkingSource(s, files);
      if (chip && !seen.has(chip.id)) {
        seen.add(chip.id);
        sources.push(chip);
      }
    }
  }

  const label = isSearch && sources.length > 0
    ? (status === "active" ? "Searching" : "Searched")
    : group.title;

  let detail: string | undefined;
  if (interrupted) {
    detail =
      runOutcome === "cancelled"
        ? "Stopped before it finished."
        : (firstLine(firstErr) ?? "Interrupted.");
  } else if (waitingStep) {
    detail = waitingStep.detail || "Waiting for approval";
  } else if (allFailed) {
    detail = firstLine(firstErr) ?? formatFailureDetail(group.failed);
  } else if (showFailures && group.failed > 0) {
    detail = formatFailureDetail(group.failed, firstErr);
  }

  return {
    id: group.id,
    kind: isSearch ? "search" : "default",
    label,
    status,
    sources: sources.length > 0 ? sources : undefined,
    detail,
    _failedCount: showFailures ? (interrupted ? Math.max(1, group.failed) : group.failed) : 0,
    _firstError: showFailures ? firstErr : undefined,
  };
}

function subagentToInternalStep(run: SubagentRun, files?: Artifact[], showFailures = false): InternalStep {
  const isFailed = showFailures && run.status === "failed";
  const status: ThinkingStep["status"] =
    isFailed
      ? "error"
      : run.status === "done" || run.status === "failed"
        ? "done"
        : run.status === "queued"
          ? "pending"
          : "active";

  const sources: ThinkingSource[] = [];
  const seen = new Set<string>();
  for (const s of run.steps) {
    if (!isGatherStep(s)) continue;
    const chip = runStepToThinkingSource(s, files);
    if (chip && !seen.has(chip.id)) {
      seen.add(chip.id);
      sources.push(chip);
    }
  }

  const label = run.brief ? `${run.title}: ${run.brief}` : run.title;
  const detail =
    isFailed
      ? firstLine(run.error)
      : run.status === "waiting"
        ? "Waiting for approval"
        : run.stepCount > 0
          ? `${run.stepCount} step${run.stepCount === 1 ? "" : "s"}`
          : undefined;

  return {
    id: `sub:${run.id}`,
    kind: sources.length > 0 ? "search" : "default",
    label,
    status,
    sources: sources.length > 0 ? sources : undefined,
    detail,
    _failedCount: isFailed ? 1 : 0,
    _firstError: isFailed ? run.error : undefined,
  };
}

export type RunOutcome = "running" | "done" | "failed" | "cancelled";

export type BuildRunThinkingOptions = {
  rootTaskId?: string;
  subagents?: SubagentInfo[];
  phase?: StreamDraft["phase"];
  writing?: StreamDraft["writing"];
  isActive: boolean;
  /** Terminal outcome used to settle unfinished steps accurately on failed/cancelled runs (M2). */
  runOutcome?: RunOutcome;
  quietSec?: number;
  files?: Artifact[];
  /** Exclude subagents from timeline steps when rendered in dedicated subagent cards directly below. */
  omitSubagents?: boolean;
};

/**
 * Translates a live or completed Conclave agent run into concise, dynamic `ThinkingStep[]`
 * with rich self-hosted source chips and an active shimmering phase line.
 */
export function buildRunThinkingSteps(
  steps: RunStep[],
  {
    rootTaskId,
    subagents,
    phase,
    writing,
    isActive,
    runOutcome,
    quietSec = 0,
    files,
    omitSubagents = false,
  }: BuildRunThinkingOptions,
): ThinkingStep[] {
  const outcome: RunOutcome = runOutcome ?? (isActive ? "running" : "done");
  const nested = nestSteps(steps, rootTaskId, subagents);
  const out: InternalStep[] = [];

  for (const item of nested) {
    if (item.kind === "group") {
      const next = stepGroupToInternalStep(item.group, files, outcome);
      const prev = out[out.length - 1];
      // Coalesce consecutive search/gather steps across heterogeneous connectors into one "Searched" chip group (M3)
      if (prev && prev.kind === "search" && next.kind === "search") {
        const seen = new Set((prev.sources ?? []).map((s) => s.id));
        const mergedSources = [...(prev.sources ?? [])];
        for (const s of next.sources ?? []) {
          if (!seen.has(s.id)) {
            seen.add(s.id);
            mergedSources.push(s);
          }
        }
        const running = prev.status === "active" || next.status === "active";
        // Only mark the merged search row as full error when BOTH groups failed completely (M3)
        const bothErrored = !running && prev.status === "error" && next.status === "error";
        const totalFailed = prev._failedCount + next._failedCount;
        const firstErr = prev._firstError ?? next._firstError;
        out[out.length - 1] = {
          ...prev,
          label: mergedSources.length > 0 ? (running ? "Searching" : "Searched") : next.label,
          status: running ? "active" : bothErrored ? "error" : "done",
          sources: mergedSources.length > 0 ? mergedSources : undefined,
          detail: bothErrored
            ? (firstLine(firstErr) ?? formatFailureDetail(totalFailed) ?? next.detail ?? prev.detail)
            : (formatFailureDetail(totalFailed, firstErr) ?? next.detail ?? prev.detail),
          _failedCount: totalFailed,
          _firstError: firstErr,
        };
      } else {
        out.push(next);
      }
    } else if (!omitSubagents) {
      out.push(subagentToInternalStep(item.run, files, outcome === "failed"));
    }
  }

  // While active and no timeline step is actively running, append the live model phase
  const hasActiveTimelineStep = out.some((s) => s.status === "active");
  const hasRunningSubagent = nested.some(
    (i) => i.kind === "subagent" && i.run.status !== "done" && i.run.status !== "failed",
  );
  if (
    isActive &&
    !hasActiveTimelineStep &&
    (!omitSubagents || !hasRunningSubagent || phase === "writing" || phase === "thinking")
  ) {
    const words = phaseWords({ phase, writing }, quietSec);
    // Stable announcement key avoids screen-reader counter spam when line/byte counts tick (M5)
    const announcement =
      phase === "writing" && writing
        ? words.split(" · ")[0] ?? words
        : words;
    out.push({
      id: "phase:live",
      label: words,
      announcement,
      status: "active",
      _failedCount: 0,
    });
  }

  return out.map(({ _failedCount: _fc, _firstError: _fe, ...clean }) => clean);
}
