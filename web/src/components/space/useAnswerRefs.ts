import { useCallback } from "react";
import type { SourceRef } from "@/components/viewers/Markdown";
import type { Artifact, Message, SourceCitation } from "@/lib/api";
import type { CitationIndex } from "@/lib/citations";
import type { CitationTarget } from "@/lib/cite-locate";
import { useShowCitations } from "@/lib/preferences";
import type { GroupedCitation } from "@/lib/utils";

/** What the ids written in an answer stand for, wherever that answer is shown. */
export function useAnswerRefs(
  message: Message,
  citations: CitationIndex,
  files: Artifact[],
  made: Artifact[],
  onInspectCitation?: (target: CitationTarget) => void,
  onOpenArtifact?: (artifactId: string) => void,
) {
  const showCitations = useShowCitations();
  const targetOf = useCallback(
    (g: GroupedCitation, source: SourceCitation = g.items[0]!, claimContext?: string, exact = true): CitationTarget => ({
      source, allSources: g.items, label: g.label, artifactId: g.artifactId, exact,
      messageId: message.message_id, taskId: message.task_id, ...(claimContext ? { claimContext } : {}),
    }),
    [message.message_id, message.task_id],
  );
  const refOf = useCallback(
    (id: string): SourceRef | null => {
      const hit = citations.resolve(id);
      if (hit) {
        const target = (ctx?: string) => targetOf(hit.group, hit.source, ctx, hit.exact);
        return { n: hit.n, label: hit.group.label, hidden: !showCitations || !onInspectCitation, target, open: (ctx) => onInspectCitation?.(target(ctx)) };
      }
      // A file the agent made or one from an earlier turn: its id means nothing to a reader, but the file does.
      if (!/^art_\w+$/.test(id)) return null;
      const file = made.find((a) => a.artifact_id === id) ?? files.find((f) => f.artifact_id === id);
      return file && !file.removed
        ? { n: 0, kind: "file", label: file.title || file.name, open: () => onOpenArtifact?.(id) }
        : null;
    },
    [onInspectCitation, onOpenArtifact, citations, targetOf, showCitations, made, files],
  );
  return { showCitations, targetOf, refOf };
}
