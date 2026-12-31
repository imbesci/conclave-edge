import { DiagramChatCard } from "@/components/diagrams/card/DiagramCard";
import { PageCards } from "@/components/pages/cards/PageCards";
import { ScenarioChatCard } from "@/components/scenarios/scenario/ScenarioCard";
import { MessageStatusSlots } from "@/components/slots/message-slots";
import { MenuSlotContext } from "@/components/ui/Menu";
import { MessageVerificationScope } from "@/components/verification/highlight/ClaimHighlightContext";
import { Markdown } from "@/components/viewers/markdown/Markdown";
import { modeLabel } from "@/lib/agents/agent-modes";
import type { Artifact, ChartSpec, Message, Person, RoomMemory, SourceCitation } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import { cn } from "@/lib/utils";
import { type GroupedCitation } from "@/lib/format/grouped-citations";
import { lazy, Suspense, type Dispatch, type SetStateAction } from "react";
import { HouseFigureNotes, CalculationStrip, CalculationDialog } from "./CalculationProof";
import { CiteStrip } from "./CiteStrip";
import { AnswerActionBar } from "./AnswerActionBar";
import { ArtifactChips } from "./ArtifactChips";
import { useAnswerSources } from "./hooks/useAnswerSources";
import { ThreadSummaryBar } from "./ThreadSummaryBar";
import { InlineImageCard } from "./InlineImageCard";
import { ThinkingLine } from "../run-trace/ThinkingLine";

export const InlineChart = lazy(() =>
  import("../../viewers/chart/InlineChart").then((m) => ({ default: m.InlineChart })),
);
type CorrectionWarningProps = { message: Message };
export function CorrectionWarning({ message }: CorrectionWarningProps) {
  return (
    <div
      className="alert-box"
      role="status"
      data-testid="correction-warning-chip"
      style={{ marginTop: 8, fontSize: 12.5, padding: "8px 10px" }}
    >
      <strong>Standing correction notice:</strong>{" "}
      {(
        message.body.correction_warnings as Array<{
          memory_id?: string;
          title?: string;
          detail?: string;
        }>
      )
        .map(
          (w) =>
            [w.title, w.detail].filter(Boolean).join(" — ") ||
            "An active session correction was not fully reflected.",
        )
        .join(" · ")}
    </div>
  );
}
type AnswerBodyProps = {
  message: Message;
  people: Person[];
  pinnedMemory: RoomMemory | undefined;
  focused: boolean | undefined;
  threadUnread: boolean | undefined;
  inThread: boolean;
  onInspectCitation: ((target: CitationTarget) => void) | undefined;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onOpenThread: ((message: Message) => void) | undefined;
  onPin: ((message: Message) => void) | undefined;
  onUnpin: ((memoryId: string) => void) | undefined;
  onShare: ((message: Message) => void) | undefined;
  onDiverge: ((message: Message) => void) | undefined;
  onLineage: ((message: Message) => void) | undefined;
  onRerun: ((message: Message) => void) | undefined;
  showAgentSteps: boolean;
  canInlineVisuals: boolean;
  text: string;
  answerSources: ReturnType<typeof useAnswerSources>;
  targetOf: (
    g: GroupedCitation,
    source?: SourceCitation,
    claimContext?: string,
    exact?: boolean,
  ) => CitationTarget;
  scenarioArtifacts: Artifact[];
  diagramArtifacts: Artifact[];
  answerFiles: {
    nonScenarioArtifacts: Artifact[];
    inlineImages: Artifact[];
    copied: boolean;
    copyAnswer: () => Promise<void>;
    turnModelMeta: string;
  };
  menuSlot: HTMLElement | null;
  setMenuSlot: Dispatch<SetStateAction<HTMLElement | null>>;
};
type AnswerChartProps = { c: { id: string; spec: ChartSpec } };

function AnswerChart({ c }: AnswerChartProps) {
  return (
    <div style={{ marginTop: 10 }}>
      <Suspense
        fallback={
          <div className="lbl" style={{ padding: 12 }}>
            Loading chart…
          </div>
        }
      >
        <InlineChart spec={c.spec} />
      </Suspense>
    </div>
  );
}

type InlineImagesProps = {
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  inlineImages: Artifact[];
};

function InlineImages({ onOpenArtifact, inlineImages }: InlineImagesProps) {
  return (
    <div className="inline-img-grid">
      {inlineImages.map((img) => (
        <InlineImageCard
          key={img.artifact_id}
          artifactId={img.artifact_id}
          name={img.title || img.name}
          onOpen={onOpenArtifact ?? (() => undefined)}
        />
      ))}
    </div>
  );
}

type AnswerProofBarProps = { props: AnswerBodyProps };

function AnswerProofBar({ props }: AnswerProofBarProps) {
  const { message, onInspectCitation, onOpenArtifact, targetOf, answerSources } = props;
  const { citations, outdatedFiles, showCitations, calculations, setOpenRun } = answerSources;
  return (
    <div className="answer-proof-bar">
      <MessageStatusSlots message={message} />
      <CalculationStrip runs={calculations.runs} more={calculations.more} onOpen={setOpenRun} />
      {showCitations && onInspectCitation && (
        <CiteStrip
          index={citations}
          outdated={outdatedFiles}
          onOpen={(g) => onInspectCitation(targetOf(g))}
          onOpenFile={onOpenArtifact}
        />
      )}
    </div>
  );
}

type AnswerActionsProps = { props: AnswerBodyProps };

function AnswerActions({ props }: AnswerActionsProps) {
  const {
    message,
    pinnedMemory,
    inThread,
    onOpenThread,
    onPin,
    onUnpin,
    onShare,
    onDiverge,
    onLineage,
    onRerun,
    answerFiles,
    setMenuSlot,
  } = props;
  return (
    <AnswerActionBar
      message={message}
      pinnedMemory={pinnedMemory}
      inThread={inThread}
      onOpenThread={onOpenThread}
      onPin={onPin}
      onUnpin={onUnpin}
      onShare={onShare}
      onDiverge={onDiverge}
      onLineage={onLineage}
      onRerun={onRerun}
      answerFiles={answerFiles}
      setMenuSlot={setMenuSlot}
    />
  );
}

export function AnswerBody(props: AnswerBodyProps) {
  const {
    message,
    people,
    focused,
    threadUnread,
    inThread,
    onOpenArtifact,
    onOpenThread,
    showAgentSteps,
    canInlineVisuals,
    text,
    answerSources,
    scenarioArtifacts,
    diagramArtifacts,
    answerFiles,
    menuSlot,
  } = props;
  const { citations, outdatedFiles, calculations, openRun, setOpenRun, sourceRef, inlineCharts } =
    answerSources;
  const { nonScenarioArtifacts, inlineImages } = answerFiles;

  return (
    <MessageVerificationScope message={message} citations={citations} outdatedFiles={outdatedFiles}>
      <MenuSlotContext.Provider value={menuSlot}>
        <article
          id={inThread ? undefined : `msg-${message.message_id}`}
          className={cn("ai-turn", inThread && "in-thread", focused && "msg-focus-ring")}
          data-answer
        >
          {message.author && !["agent", "agent:lead"].includes(message.author) && (
            <div className="ai-turn-head lbl">{modeLabel(message.author.replace(/^agent:/, ""))}</div>
          )}
          {message.body?.shared_by_name && (
            <div className="ai-turn-head lbl">
              Shared by {String(message.body.shared_by_name)} from{" "}
              {String(message.body.shared_from || "another room")}
              {message.body.by_agent ? ", through an agent" : ""}
            </div>
          )}
          {showAgentSteps && typeof message.body?.thinking === "string" && message.body.thinking.trim() && (
            <ThinkingLine text={message.body.thinking} />
          )}
          <div className="ai-body">
            <Markdown content={text} refs={sourceRef} />
          </div>
          <HouseFigureNotes figures={calculations.figures} />
          <PageCards pages={message.body?.pages} />
          {canInlineVisuals && inlineCharts.map((c) => <AnswerChart key={c.id} c={c} />)}
          {inlineImages.length > 0 && (
            <InlineImages onOpenArtifact={onOpenArtifact} inlineImages={inlineImages} />
          )}
          {scenarioArtifacts.map((sc) => (
            <ScenarioChatCard
              key={sc.artifact_id}
              artifact={sc}
              removed={Boolean(sc.removed)}
              onInspectDetails={sc.removed ? undefined : onOpenArtifact}
            />
          ))}
          {diagramArtifacts.map((dg) => (
            <DiagramChatCard key={dg.artifact_id} artifact={dg} onInspectDetails={onOpenArtifact} />
          ))}
          {nonScenarioArtifacts.length > 0 && (
            <ArtifactChips onOpenArtifact={onOpenArtifact} nonScenarioArtifacts={nonScenarioArtifacts} />
          )}
          {Array.isArray(message.body?.correction_warnings) &&
            message.body.correction_warnings.length > 0 && <CorrectionWarning message={message} />}
          <AnswerProofBar props={props} />
          {!inThread && onOpenThread && (
            <ThreadSummaryBar message={message} people={people} unread={threadUnread} onOpen={onOpenThread} />
          )}
          <AnswerActions props={props} />
          <CalculationDialog run={openRun} onClose={() => setOpenRun(null)} onOpenArtifact={onOpenArtifact} />
        </article>
      </MenuSlotContext.Provider>
    </MessageVerificationScope>
  );
}
