import { Page } from "../ui/Page";
import { Download, Square } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

import { SourceChip } from "../affectui/source-badge/SourceChip";
import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import { MatrixLoader } from "../affectui/thinking-state/MatrixLoader";
import { api, type TaskDetails } from "@/lib/api";
import { groupedCitationToSource } from "@/lib/runs/thinking/citation-sources";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { type GroupedCitation } from "@/lib/format/grouped-citations";
import { humanToolName } from "@/lib/format/tools";
import { formatBytes } from "@/lib/format/figures";
import { ApprovalCard } from "../space/feed/ApprovalCard";
import { QuestionCard } from "../space/question/QuestionCard";
import { Button } from "../ui/Button";
import { CitationDrawer, type CitationTarget } from "../viewers/citation/CitationDrawer";
import { LineageModal } from "../viewers/lineage/LineageModal";
import { useTaskDetails } from "./useTaskDetails";
import { TaskStatusBadge } from "./TaskStatusBadge";
import { TaskUsage } from "./TaskUsage";
import { TaskStepsSection } from "./TaskStepsSection";
import { TaskMemoriesSection } from "./TaskMemoriesSection";
import type { TaskSourcedMemory } from "@/lib/memories/memory-types";
import type { RunStep } from "@/lib/runs/steps/run-step";

type TaskDetailViewProps = {
  taskId: string;
  onBack: (spaceId?: string) => void;
  onApprovalsChanged?: () => void;
};

type SteerBarProps = {
  steerText: string;
  setSteerText: Dispatch<SetStateAction<string>>;
  steerMode: "steer" | "follow_up";
  setSteerMode: Dispatch<SetStateAction<"steer" | "follow_up">>;
  steering: boolean;
  sendSteer: (e: React.FormEvent) => Promise<void>;
};

function SteerBar({ steerText, setSteerText, steerMode, setSteerMode, steering, sendSteer }: SteerBarProps) {
  return (
    <form className="steer-bar" onSubmit={(e) => void sendSteer(e)}>
      <MatrixLoader size={13} active />
      <select
        aria-label="Steer delivery mode"
        className="version-select"
        value={steerMode}
        onChange={(e) => setSteerMode(e.target.value as "steer" | "follow_up")}
      >
        <option value="steer">Steer now</option>
        <option value="follow_up">Queue follow-up</option>
      </select>
      <input
        value={steerText}
        onChange={(e) => setSteerText(e.target.value)}
        placeholder={
          steerMode === "follow_up"
            ? "Queue a follow-up instruction after current step completes…"
            : "Steer this running agent task immediately…"
        }
      />
      <Button type="submit" size="sm" variant="accent" disabled={steering || !steerText.trim()}>
        {steerMode === "follow_up" ? "Queue" : "Steer"}
      </Button>
    </form>
  );
}

type TaskApprovalsSectionProps = {
  onApprovalsChanged: (() => void) | undefined;
  details: TaskDetails;
  decidable: Set<string>;
  load: () => Promise<void>;
};

function TaskApprovalsSection({ onApprovalsChanged, details, decidable, load }: TaskApprovalsSectionProps) {
  return (
    <section>
      <h2 className="page-sec-title run-h">Approvals</h2>
      <div className="inbox-stack">
        {details.approvals.map((a) => (
          <ApprovalCard
            key={a.approval_id}
            approval={{ ...a, space_id: a.space_id || details.space.space_id }}
            canDecide={decidable.has(a.approval_id)}
            onDecided={() => {
              void load();
              onApprovalsChanged?.();
            }}
          />
        ))}
      </div>
    </section>
  );
}

type TaskQuestionsSectionProps = {
  onApprovalsChanged: (() => void) | undefined;
  details: TaskDetails;
  load: () => Promise<void>;
};

function TaskQuestionsSection({ onApprovalsChanged, details, load }: TaskQuestionsSectionProps) {
  return (
    <section>
      <h2 className="page-sec-title run-h">Questions</h2>
      <div className="inbox-stack">
        {details.questions!.map((q) => (
          <QuestionCard
            key={q.question_id}
            question={q}
            onAnswered={() => {
              void load();
              onApprovalsChanged?.();
            }}
          />
        ))}
      </div>
    </section>
  );
}

type TaskFilesSectionProps = { details: TaskDetails };

function TaskFilesSection({ details }: TaskFilesSectionProps) {
  return (
    <section>
      <h2 className="page-sec-title run-h">Files it made</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {details.artifacts.map((a) => (
          <Button key={a.artifact_id} variant="outline" size="sm" onClick={() => void api.download(a)}>
            <Download size={12} />
            {a.title || a.name}
            {a.size_bytes ? ` (${formatBytes(a.size_bytes)})` : ""}
          </Button>
        ))}
      </div>
    </section>
  );
}

type TaskAccessSectionProps = { details: TaskDetails };

function TaskAccessSection({ details }: TaskAccessSectionProps) {
  return (
    <section>
      <h2 className="page-sec-title run-h">Access it was given</h2>
      <div className="inbox-stack">
        {details.token_mints!.map((m) => (
          <div key={m.jti} className="inbox-card">
            <div className="inbox-card-head">
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong>{humanToolName(m.tool)}</strong>
                <span className={cn("state lbl", m.decision === "allowed" ? "is-ok" : "is-bad")}>
                  {m.decision === "allowed" ? "Allowed" : "Refused"}
                </span>
                <span className="lbl">{m.audience}</span>
              </div>
              <span className="lbl">{dateTime(m.created_at)}</span>
            </div>
            {m.reason && (
              <div className="lbl" style={{ marginTop: 4 }}>
                {m.reason}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

type TaskSourcesSectionProps = {
  taskId: string;
  groupedSources: GroupedCitation[];
  setCitation: Dispatch<SetStateAction<CitationTarget | null>>;
};

function TaskSourcesSection({ taskId, groupedSources, setCitation }: TaskSourcesSectionProps) {
  return (
    <section>
      <h2 className="page-sec-title run-h">Sources</h2>
      <div className="flex flex-wrap items-center gap-[7px]">
        {groupedSources.map((g) => (
          <SourceChip
            key={g.key}
            source={groupedCitationToSource(g)}
            onClick={() =>
              setCitation({
                source: g.items[0]!,
                allSources: g.items,
                label: g.label,
                artifactId: g.artifactId,
                taskId,
              })
            }
          />
        ))}
      </div>
    </section>
  );
}

type TaskDetailBodyProps = {
  taskId: string;
  onApprovalsChanged: (() => void) | undefined;
  details: TaskDetails;
  sourcedMemories: TaskSourcedMemory[];
  decidable: Set<string>;
  load: () => Promise<void>;
  groupedSources: GroupedCitation[];
  steps: { step: RunStep; subagent?: { title?: string } }[];
  isActive: boolean;
  steerText: string;
  setSteerText: Dispatch<SetStateAction<string>>;
  steerMode: "steer" | "follow_up";
  setSteerMode: Dispatch<SetStateAction<"steer" | "follow_up">>;
  steering: boolean;
  sendSteer: (e: React.FormEvent) => Promise<void>;
  setCitation: Dispatch<SetStateAction<CitationTarget | null>>;
};

function TaskDetailBody({
  taskId,
  onApprovalsChanged,
  details,
  sourcedMemories,
  decidable,
  load,
  groupedSources,
  steps,
  isActive,
  steerText,
  setSteerText,
  steerMode,
  setSteerMode,
  steering,
  sendSteer,
  setCitation,
}: TaskDetailBodyProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {details.prompt && <div className="run-prompt">{details.prompt}</div>}

      {isActive && (
        <SteerBar
          steerText={steerText}
          setSteerText={setSteerText}
          steerMode={steerMode}
          setSteerMode={setSteerMode}
          steering={steering}
          sendSteer={sendSteer}
        />
      )}

      {details.usage &&
        ((details.usage.total_tokens ?? 0) > 0 || (details.usage.latency_ms ?? 0) > 0) &&
        (() => {
          return TaskUsage(details);
        })()}

      {details.approvals.length > 0 && (
        <TaskApprovalsSection
          onApprovalsChanged={onApprovalsChanged}
          details={details}
          decidable={decidable}
          load={load}
        />
      )}

      {(details.questions?.length ?? 0) > 0 && (
        <TaskQuestionsSection onApprovalsChanged={onApprovalsChanged} details={details} load={load} />
      )}

      <TaskStepsSection details={details} steps={steps} />

      {details.artifacts.length > 0 && <TaskFilesSection details={details} />}

      {(details.token_mints?.length ?? 0) > 0 && <TaskAccessSection details={details} />}

      {sourcedMemories.length > 0 && <TaskMemoriesSection sourcedMemories={sourcedMemories} />}

      {groupedSources.length > 0 && (
        <TaskSourcesSection taskId={taskId} groupedSources={groupedSources} setCitation={setCitation} />
      )}
    </div>
  );
}

export function TaskDetailView({ taskId, onBack, onApprovalsChanged }: TaskDetailViewProps) {
  const { details, loading, error, sourcedMemories, decidable, load, finished, groupedSources, steps } =
    useTaskDetails(taskId);
  const status = details?.task.status ?? "";
  const isActive = Boolean(details) && !finished;
  const [steerText, setSteerText] = useState("");
  const [steerMode, setSteerMode] = useState<"steer" | "follow_up">("steer");
  const [steering, setSteering] = useState(false);
  const sendSteer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!steerText.trim() || steering) return;
    setSteering(true);
    try {
      await api.steerRun(taskId, steerText.trim(), steerMode === "follow_up" ? "follow_up" : undefined);
      setSteerText("");
      toast.success(steerMode === "follow_up" ? "Follow-up queued" : "Steer queued");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not steer run");
    } finally {
      setSteering(false);
    }
  };
  const cancelTask = async () => {
    try {
      await api.cancelRun(taskId);
      toast.success("Stopping task…");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not stop task");
    }
  };
  const [citation, setCitation] = useState<CitationTarget | null>(null);
  const [lineageOpen, setLineageOpen] = useState(false);
  return (
    <Page
      testId="conclave-task-detail"
      title="Agent run"
      back={{ label: details?.space.name ?? "Back", onClick: () => onBack(details?.space.space_id) }}
      meta={
        details && <TaskStatusBadge taskId={taskId} details={details} status={status} isActive={isActive} />
      }
      actions={
        <>
          <Button variant="outline" onClick={() => setLineageOpen(true)}>
            How it was made
          </Button>
          {isActive && (
            <Button variant="destructive" onClick={() => void cancelTask()}>
              <Square size={12} /> Stop run
            </Button>
          )}
        </>
      }
    >
      {loading && !details && (
        <div style={{ padding: "8px 0" }}>
          <ThinkingState
            status="thinking"
            title="Loading run"
            showTimer={false}
            variant="panel"
            collapsible={false}
            steps={[
              { id: "telemetry", label: "Loading agent telemetry and execution trace…", status: "active" },
            ]}
          />
        </div>
      )}
      {error && <div className="alert-box">{error}</div>}

      {details && (
        <TaskDetailBody
          taskId={taskId}
          onApprovalsChanged={onApprovalsChanged}
          details={details}
          sourcedMemories={sourcedMemories}
          decidable={decidable}
          load={load}
          groupedSources={groupedSources}
          steps={steps}
          isActive={isActive}
          steerText={steerText}
          setSteerText={setSteerText}
          steerMode={steerMode}
          setSteerMode={setSteerMode}
          steering={steering}
          sendSteer={sendSteer}
          setCitation={setCitation}
        />
      )}

      {citation && <CitationDrawer target={citation} onClose={() => setCitation(null)} />}
      {lineageOpen && <LineageModal taskId={taskId} onClose={() => setLineageOpen(false)} />}
    </Page>
  );
}
