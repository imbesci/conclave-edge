import type { Message, Person, Artifact, ModelsCatalog, RoomMemory } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import { isDiagramArtifact } from "@/lib/diagrams/diagrams-api";
import { useFeature } from "@/lib/account/feature-flags";
import { useShowAgentSteps } from "@/lib/account/preferences";
import { isScenarioArtifact } from "@/lib/calculators/scenarios-api";
import { useMemo, useState } from "react";
import { AnswerBody } from "./AnswerBody";
import { useAnswerFiles } from "./hooks/useAnswerFiles";
import { useAnswerSources } from "./hooks/useAnswerSources";

export function AgentCard({
  message,
  people = [],
  files,
  modelsCatalog,
  pinnedMemory,
  focused,
  threadUnread,
  inThread = false,
  onInspectCitation,
  onOpenArtifact,
  onOpenThread,
  onPin,
  onUnpin,
  onShare,
  onDiverge,
  onLineage,
  onRerun,
}: {
  message: Message;
  people?: Person[];
  files: Artifact[];
  modelsCatalog?: ModelsCatalog;
  pinnedMemory?: RoomMemory;
  focused?: boolean;
  threadUnread?: boolean;
  inThread?: boolean;
  onInspectCitation?: (target: CitationTarget) => void;
  onOpenArtifact?: (artifactId: string) => void;
  onOpenThread?: (message: Message) => void;
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare?: (message: Message) => void;
  onDiverge?: (message: Message) => void;
  onLineage?: (message: Message) => void;
  onRerun?: (message: Message) => void;
}) {
  const showAgentSteps = useShowAgentSteps();
  const canInlineVisuals = useFeature("inline_visuals");
  const text = String(message.body?.text ?? "");
  const answerSources = useAnswerSources({ message, files, onInspectCitation, onOpenArtifact, text });
  const { artifacts, targetOf } = answerSources;
  const scenarioArtifacts = useMemo(() => artifacts.filter(isScenarioArtifact), [artifacts]);
  const diagramArtifacts = useMemo(() => artifacts.filter(isDiagramArtifact), [artifacts]);
  const answerFiles = useAnswerFiles({
    message,
    files,
    modelsCatalog,
    text,
    answerSources,
  });

  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null);
  return (
    <AnswerBody
      message={message}
      people={people}
      pinnedMemory={pinnedMemory}
      focused={focused}
      threadUnread={threadUnread}
      inThread={inThread}
      onInspectCitation={onInspectCitation}
      onOpenArtifact={onOpenArtifact}
      onOpenThread={onOpenThread}
      onPin={onPin}
      onUnpin={onUnpin}
      onShare={onShare}
      onDiverge={onDiverge}
      onLineage={onLineage}
      onRerun={onRerun}
      showAgentSteps={showAgentSteps}
      canInlineVisuals={canInlineVisuals}
      text={text}
      answerSources={answerSources}
      targetOf={targetOf}
      scenarioArtifacts={scenarioArtifacts}
      diagramArtifacts={diagramArtifacts}
      answerFiles={answerFiles}
      menuSlot={menuSlot}
      setMenuSlot={setMenuSlot}
    />
  );
}
