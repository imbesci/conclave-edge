import { AgentSwimlaneCard } from "@/components/affectui/swimlane/agent-swimlane-card";
import type { AgentSwimlaneCardProps } from "@/components/affectui/swimlane/agent-swimlane-card-props";
import { type SwimlaneDefaultMetricId } from "@/components/affectui/swimlane/swimlane-types";
import { SourceGlyph } from "@/components/affectui/source-badge/SourceGlyph";
import type { RunState, StreamDraft, Approval, Artifact } from "@/lib/api";
import { memo } from "react";
import { useRunCard } from "./useRunCard";
import type { ChatRun } from "./chat-run-swimlane-types";
import { oneLine } from "@/lib/runs/swimlane/waits";
import { cn } from "@/lib/utils";

export const SwimlaneCard = memo(AgentSwimlaneCard);
export const renderSource: AgentSwimlaneCardProps["renderSource"] = (source, { muted }) => (
  <SourceGlyph provider={source} size={14} muted={muted} />
);
export const LABELS: AgentSwimlaneCardProps["labels"] = {
  handoffs: "Subtasks",
  optionsButton: "Run options",
};
export const WITHOUT_SUBTASKS: SwimlaneDefaultMetricId[] = ["steps", "handoffs"];
export const WITH_SUBTASKS: SwimlaneDefaultMetricId[] = ["steps"];
export type PanelProps = {
  run: ChatRun;
  state: RunState | undefined;
  draft: StreamDraft | undefined;
  active: ChatRun[];
  onChoose: (id: string) => void;
  approvals?: Approval[];
  files?: Artifact[];
  inThread: boolean;
  width: number;
  maxVisibleLanes: number;
  onOpen?: () => void;
  onLineage?: () => void;
  onStop?: () => void;
};
export function RunTimelinePanel(props: PanelProps) {
  const {
    run,
    state,
    draft,
    active,
    onChoose,
    approvals,
    files,
    width,
    maxVisibleLanes,
    onOpen,
    onLineage,
    onStop,
  } = props;
  const { id } = run;
  const { isActive, card, canOpen, menuItems, openRun, headerActions } = useRunCard({
    run,
    state,
    draft,
    approvals,
    files,
    width,
    onOpen,
    onLineage,
    onStop,
  });
  if (!card) return null;
  const { ...shown } = card;
  return (
    <>
      {active.length > 1 && (
        <div className="swimlane-switcher" role="group" aria-label="Active runs">
          {active.map((r) => (
            <button
              key={r.id}
              type="button"
              className={cn("swimlane-switch", r.id === id && "is-on")}
              aria-pressed={r.id === id}
              onClick={() => onChoose(r.id)}
            >
              {oneLine(r.prompt, 32) || "Agent run"}
            </button>
          ))}
        </div>
      )}
      <SwimlaneCard
        key={id}
        {...shown}
        live={isActive}
        currentTime={isActive && card.status === "paused" ? card.currentTime : undefined}
        maxVisibleLanes={maxVisibleLanes}
        showProgress={false}
        showPercentage={false}
        showStatusBadge={false}
        headerActions={headerActions}
        hiddenMetrics={card.handoffsMetric ? WITH_SUBTASKS : WITHOUT_SUBTASKS}
        labels={LABELS}
        renderSource={renderSource}
        onTaskClick={canOpen ? openRun : undefined}
        menuItems={menuItems}
      />
    </>
  );
}
