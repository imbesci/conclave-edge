import {
  type OutdatedSourceNotice,
  computeOutdatedSources,
} from "@/components/verification/proof/ProofContext";
import type { SourceRef } from "@/components/viewers/markdown/Markdown";
import type { Message, Artifact, SourceCitation, ChartSpec } from "@/lib/api";
import { calculationsOf, type Calculation } from "@/lib/runs/calculations";
import { parseChartSpec } from "@/lib/files/chart-spec";
import { indexCitations } from "@/lib/citations/citation-index";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import { useMemo, useState, useCallback } from "react";
import { useAnswerRefs } from "./useAnswerRefs";

type UseAnswerSourcesOptions = {
  message: Message;
  files: Artifact[];
  onInspectCitation: ((target: CitationTarget) => void) | undefined;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  text: string;
};

type UseAnswerCitationsOptions = {
  message: Message;
  files: Artifact[];
  onInspectCitation: ((target: CitationTarget) => void) | undefined;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  text: string;
};

function useAnswerCitations({
  message,
  files,
  onInspectCitation,
  onOpenArtifact,
  text,
}: UseAnswerCitationsOptions) {
  const sources: SourceCitation[] = Array.isArray(message.body?.sources) ? message.body.sources : [];
  const artifacts = useMemo<Artifact[]>(() => {
    const raw = Array.isArray(message.body?.artifacts) ? message.body.artifacts : [];
    if (!raw.length) return [];
    const byId = new Map(files.map((f) => [f.artifact_id, f]));
    const out: Artifact[] = [];
    for (const item of raw) {
      if (typeof item === "string" && item.trim()) {
        out.push(
          byId.get(item) ?? {
            artifact_id: item,
            name: item,
            kind: "file",
            size_bytes: null,
            created_at: message.created_at,
            task_id: message.task_id,
          },
        );
      } else if (item && typeof item === "object" && typeof item.artifact_id === "string") {
        const found = byId.get(item.artifact_id);
        out.push(
          found
            ? {
                ...found,
                ...item,
                name: item.name || found.name,
                title: item.title || found.title,
                version: item.version ?? found.version,
                size_bytes: item.size_bytes ?? found.size_bytes,
                render_mode: item.render_mode || found.render_mode,
                inline_content: item.inline_content ?? found.inline_content,
              }
            : item,
        );
      }
    }
    return out;
  }, [message.body?.artifacts, message.created_at, message.task_id, files]);
  const citations = useMemo(() => indexCitations(text, sources, files), [text, sources, files]);
  const outdatedFiles = useMemo<OutdatedSourceNotice[]>(
    () => computeOutdatedSources(citations, files, message.created_at),
    [citations, files, message.created_at],
  );
  const { showCitations, targetOf, refOf } = useAnswerRefs(
    message,
    citations,
    files,
    artifacts,
    onInspectCitation,
    onOpenArtifact,
  );
  const calculations = useMemo(() => calculationsOf(message.body), [message.body]);
  const [openRun, setOpenRun] = useState<Calculation | null>(null);
  const sourceRef = useCallback(
    (id: string): SourceRef | null => {
      const at = calculations.runs.findIndex((c) => c.run_id === id);
      if (at >= 0) {
        const run = calculations.runs[at]!;
        return {
          n: at + 1,
          kind: "calculation",
          label: `${run.title} v${run.version}`,
          open: () => setOpenRun(run),
        };
      }
      return refOf(id);
    },
    [calculations, refOf],
  );
  return {
    artifacts,
    citations,
    outdatedFiles,
    showCitations,
    targetOf,
    calculations,
    openRun,
    setOpenRun,
    sourceRef,
  };
}

export function useAnswerSources({
  message,
  files,
  onInspectCitation,
  onOpenArtifact,
  text,
}: UseAnswerSourcesOptions) {
  const {
    artifacts,
    citations,
    outdatedFiles,
    showCitations,
    targetOf,
    calculations,
    openRun,
    setOpenRun,
    sourceRef,
  } = useAnswerCitations({ message, files, onInspectCitation, onOpenArtifact, text });
  const inlineCharts = useMemo(() => {
    const out: { id: string; spec: ChartSpec }[] = [];
    for (const a of artifacts) {
      if (
        (a.render_mode === "chart" || a.kind === "chart" || a.name?.endsWith(".chart.json")) &&
        a.inline_content
      ) {
        const spec = parseChartSpec(a.inline_content);
        if (spec) out.push({ id: a.artifact_id, spec });
      }
    }
    return out;
  }, [artifacts]);
  return {
    artifacts,
    citations,
    outdatedFiles,
    showCitations,
    targetOf,
    calculations,
    openRun,
    setOpenRun,
    sourceRef,
    inlineCharts,
  };
}
