import {
  type Message,
  type Artifact,
  type ModelsCatalog,
  type ThinkingLevel,
  formatModelShortName,
  THINKING_LABELS,
} from "@/lib/api";
import { withSourceList } from "@/lib/citations/source-list";
import { isDiagramArtifact } from "@/lib/diagrams/diagrams-api";
import { isScenarioArtifact } from "@/lib/calculators/scenarios-api";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useAnswerSources } from "./useAnswerSources";

type UseAnswerFilesOptions = {
  message: Message;
  files: Artifact[];
  modelsCatalog: ModelsCatalog | undefined;
  text: string;
  answerSources: ReturnType<typeof useAnswerSources>;
};
export function useAnswerFiles({
  message,
  files,
  modelsCatalog,
  text,
  answerSources,
}: UseAnswerFilesOptions) {
  const { artifacts, citations, showCitations } = answerSources;

  const nonScenarioArtifacts = useMemo(
    () => artifacts.filter((a) => !isScenarioArtifact(a) && !isDiagramArtifact(a)),
    [artifacts],
  );
  const inlineImages = useMemo(
    () =>
      artifacts.filter(
        (a) =>
          a.render_mode === "image" || a.kind === "image" || /\.(png|jpe?g|webp|gif)$/i.test(a.name || ""),
      ),
    [artifacts],
  );
  const [copied, setCopied] = useState(false);
  const copyAnswer = async () => {
    try {
      const named = withSourceList(text, citations, showCitations).replace(
        /`(art_\w+)`/g,
        (whole, id: string) => {
          const file = artifacts.find((a) => a.artifact_id === id) ?? files.find((f) => f.artifact_id === id);
          return file ? file.title || file.name : whole;
        },
      );
      await navigator.clipboard.writeText(named);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };
  const rawModel = String(message.body?.model_used || message.body?.model_id || "");
  const rawThinking = String(message.body?.thinking_level || "") as ThinkingLevel | "";
  const rawUsage = message.body?.usage as
    { total_tokens?: number; cost_usd?: number; latency_ms?: number } | undefined;
  const turnModelMeta = useMemo(
    () =>
      [
        rawModel ? formatModelShortName(rawModel, modelsCatalog) : "",
        rawThinking && rawThinking in THINKING_LABELS ? `Thinking: ${THINKING_LABELS[rawThinking]}` : "",
        rawUsage?.total_tokens ? `${rawUsage.total_tokens.toLocaleString()} tok` : "",
        rawUsage?.cost_usd ? `$${rawUsage.cost_usd.toFixed(4)}` : "",
        rawUsage?.latency_ms ? `${(rawUsage.latency_ms / 1000).toFixed(1)}s` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    [rawModel, rawThinking, rawUsage, modelsCatalog],
  );
  return { nonScenarioArtifacts, inlineImages, copied, copyAnswer, turnModelMeta };
}
