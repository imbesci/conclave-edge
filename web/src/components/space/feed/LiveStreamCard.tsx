import { Badge } from "@/components/ui/Badge";
import { Markdown } from "@/components/viewers/markdown/Markdown";
import type { StreamDraft, Artifact } from "@/lib/api";
import { useShowAgentSteps } from "@/lib/account/preferences";
import { fromActivity } from "@/lib/runs/steps/run-step";
import { cn } from "@/lib/utils";
import { motion } from "motion/react";
import { useMemo } from "react";
import { RunThinkingTrace } from "../run-trace/RunThinkingTrace";
import { QuietRunLine } from "../run-trace/QuietRunLine";

export function LiveStreamCard({
  draft,
  startedAt,
  files,
  showSteps = true,
  onOpenTask,
  onCancel,
}: {
  draft: StreamDraft;
  startedAt?: string;
  files?: Artifact[];
  showSteps?: boolean;
  onOpenTask?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
}) {
  const steps = useMemo(() => draft.activities.map(fromActivity), [draft.activities]);
  const quiet = !useShowAgentSteps();
  const runStartedAt = startedAt ?? draft.started_at;
  const cancel = onCancel ? () => onCancel(draft.task_id) : undefined;

  if (!showSteps && !draft.text && draft.steers.length === 0) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={cn("ai-turn", showSteps && "stream-live-shell")}
      data-testid="conclave-stream-card"
    >
      {showSteps && quiet && <QuietRunLine steps={steps} startedAt={runStartedAt} onCancel={cancel} />}
      {showSteps && !quiet && (
        <RunThinkingTrace
          steps={steps}
          rootTaskId={draft.task_id}
          subagents={draft.subagents}
          draft={draft}
          files={files}
          startedAt={runStartedAt}
          isActive
          runOutcome="running"
          onDetails={onOpenTask ? () => onOpenTask(draft.task_id) : undefined}
          onCancel={cancel}
        />
      )}
      {draft.text && (
        <div className="ai-body">
          <Markdown content={draft.text} streaming hideIds />
        </div>
      )}
      {draft.steers.length > 0 && (
        <div className="steer-pill-list">
          {draft.steers.map((st) => (
            <motion.div
              key={st.steer_id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className={cn("steer-bubble", st.applied ? "applied" : "unread")}
            >
              <span className="lbl" style={{ fontWeight: 600 }}>
                {st.mode === "follow_up" ? "Follow-up" : "Steer"} ({st.author}):
              </span>{" "}
              <span>{st.text}</span>{" "}
              <Badge variant={st.applied ? "success" : "warning"} live={!st.applied}>
                {st.applied ? "Read by agent" : "Queued"}
              </Badge>
            </motion.div>
          ))}
        </div>
      )}
    </motion.div>
  );
}
