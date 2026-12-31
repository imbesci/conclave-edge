import type { Artifact, Message, StreamDraft } from "@/lib/api";
import { indexCitations } from "@/lib/citations/citation-index";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import { hasMatchingCanonicalMessage } from "@/lib/rooms/pending-sends/matching-message";
import { type PendingThreadReply } from "@/lib/rooms/pending-sends/pending-types";
import { useShowAgentSteps } from "@/lib/account/preferences";
import { useMemo } from "react";
import { toast } from "sonner";
import { useAnswerRefs } from "../../feed/hooks/useAnswerRefs";

export const NO_FILES: Artifact[] = [];
type UseThreadDisplayOptions = {
  spaceId: string;
  rootMessage: Message;
  files: Artifact[];
  streams: StreamDraft[];
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onInspectCitation: ((target: CitationTarget) => void) | undefined;
  rootText: string;
  replies: Message[];
  pendingTaskIds: string[];
  pendingReplies: readonly PendingThreadReply[];
};
export function useThreadDisplay({
  spaceId,
  rootMessage,
  files,
  streams,
  onOpenArtifact,
  onInspectCitation,
  rootText,
  replies,
  pendingTaskIds,
  pendingReplies,
}: UseThreadDisplayOptions) {
  const copyThreadLink = () => {
    const url = `${window.location.origin}/spaces/${encodeURIComponent(spaceId)}/messages/${encodeURIComponent(rootMessage.message_id)}?thread=${encodeURIComponent(rootMessage.message_id)}`;
    void navigator.clipboard
      ?.writeText(url)
      .then(() => toast.success("Thread link copied"))
      .catch(() => toast.error("Could not copy link"));
  };
  const visiblePendingReplies = useMemo(
    () => pendingReplies.filter((p) => !hasMatchingCanonicalMessage(p, replies)),
    [pendingReplies, replies],
  );
  const streamingTaskIds = useMemo(() => new Set(streams.map((s) => s.task_id)), [streams]);
  const pendingOptimisticTaskIds = useMemo(
    () =>
      new Set(
        visiblePendingReplies
          .filter((p) => p.status !== "failed" && p.resolvedTaskId)
          .map((p) => p.resolvedTaskId!),
      ),
    [visiblePendingReplies],
  );
  const unstreamedPendingIds = useMemo(
    () => pendingTaskIds.filter((id) => !streamingTaskIds.has(id) && !pendingOptimisticTaskIds.has(id)),
    [pendingTaskIds, streamingTaskIds, pendingOptimisticTaskIds],
  );
  const showAgentSteps = useShowAgentSteps();
  const showAnswering = unstreamedPendingIds.some(
    (id) => showAgentSteps || !replies.some((m) => m.kind === "task" && m.task_id === id),
  );
  const isLongRoot = rootText.length > 240;
  const rootSources = rootMessage.body?.sources;
  const rootCitations = useMemo(
    () => indexCitations(rootText, Array.isArray(rootSources) ? rootSources : [], files),
    [rootText, rootSources, files],
  );
  const { refOf: rootRef } = useAnswerRefs(
    rootMessage,
    rootCitations,
    files,
    NO_FILES,
    onInspectCitation,
    onOpenArtifact,
  );
  return {
    copyThreadLink,
    visiblePendingReplies,
    streamingTaskIds,
    unstreamedPendingIds,
    showAgentSteps,
    showAnswering,
    isLongRoot,
    rootRef,
  };
}
