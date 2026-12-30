import { Page } from "../ui/Page";
import { Download, Square } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { NumberTicker } from "@/components/affectui/number-ticker";
import { SourceChip } from "@/components/affectui/source-badge";
import { MatrixLoader, ThinkingState } from "@/components/affectui/thinking-state";
import { ToolCallCard } from "@/components/affectui/tool-call-card";
import { api, type TaskDetails } from "@/lib/api";
import { isTitleDerivedFromBody, memoriesApi, type TaskSourcedMemory } from "@/lib/memories";
import { fromTaskStep, nestSteps, type RunStep } from "@/lib/run-steps";
import { groupedCitationToSource } from "@/lib/thinking-adapter";
import { startVisibleInterval } from "@/lib/visibility-poll";
import {
  cn,
  dateTime,
  formatBytes,
  groupCitations,
  humanToolName,
} from "@/lib/utils";
import { ApprovalCard } from "../space/Feed";
import { QuestionCard } from "../space/QuestionCard";
import { ResetPythonButton } from "../space/ResetPythonButton";
import { toolIconFor, toToolCallStatus } from "../space/RunTrace";
import { Badge, Button } from "../ui/primitives";
import { CitationDrawer, type CitationTarget } from "../viewers/CitationDrawer";
import { LineageModal } from "../viewers/LineageModal";

const FINISHED = ["done", "completed", "failed", "cancelled", "canceled"];

type TaskDetailViewProps = {
  taskId: string;
  onBack: (spaceId?: string) => void;
  onApprovalsChanged?: () => void;
};

export function TaskDetailView({ taskId, onBack, onApprovalsChanged }: TaskDetailViewProps) {
  const [details, setDetails] = useState<TaskDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [steerText, setSteerText] = useState("");
  const [steerMode, setSteerMode] = useState<"steer" | "follow_up">("steer");
  const [steering, setSteering] = useState(false);
  const [citation, setCitation] = useState<CitationTarget | null>(null);
  const [lineageOpen, setLineageOpen] = useState(false);
  const [sourcedMemories, setSourcedMemories] = useState<TaskSourcedMemory[]>([]);

  /** The approvals this person can decide now. The task itself lists all of them. */
  const [decidable, setDecidable] = useState<Set<string>>(new Set());
  const seqRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    busyRef.current = true;
    try {
      const d = await api.taskDetails(taskId);
      if (seqRef.current !== seq) return;
      setDetails(d);
      setError(undefined);
      setLoading(false);
      void memoriesApi
        .taskSourced(taskId)
        .then((res) => {
          if (seqRef.current === seq) setSourcedMemories(res.sourced ?? []);
        })
        .catch(() => undefined);
      if (d.approvals.some((a) => a.status === "pending")) {
        const mine = await api.approvals().catch(() => []);
        if (seqRef.current === seq) setDecidable(new Set(mine.map((a) => a.approval_id)));
      }
    } catch (err) {
      if (seqRef.current !== seq) return;
      setError((err as Error).message || "Could not load task details.");
      setLoading(false);
    } finally {
      if (seqRef.current === seq) busyRef.current = false;
    }
  }, [taskId]);

  useEffect(() => {
    setDetails(null);
    setDecidable(new Set());
    setError(undefined);
    setLoading(true);
    void load();
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  const finished = details !== null && FINISHED.includes(details.task.status);
  useEffect(() => {
    if (finished) return;
    return startVisibleInterval(() => {
      if (!busyRef.current) void load();
    }, 3000);
  }, [load, finished]);

  const groupedSources = useMemo(
    () => groupCitations(details?.sources ?? [], details?.artifacts ?? []),
    [details?.sources, details?.artifacts],
  );

  // A subagent's steps come right after the step that started it, however many worked at the same time.
  const steps = useMemo(() => {
    const saved = details?.workflow?.steps ?? [];
    const rootTaskId = saved[0]?.rootTaskId ?? taskId;
    const subagents = (details?.children ?? []).map((c) => ({
      task_id: c.task_id,
      parent_task_id: c.parent_task_id,
      role: c.agent_role,
      status: c.status,
      title: c.title ?? undefined,
      started_at: c.created_at,
      ended_at: c.ended_at ?? undefined,
    }));
    return nestSteps(saved.map(fromTaskStep), rootTaskId, subagents).flatMap(
      (item): { step: RunStep; subagent?: { title?: string } }[] =>
        item.kind === "group"
          ? item.group.steps.map((step) => ({ step }))
          : [
              ...(item.run.delegate ? [{ step: item.run.delegate }] : []),
              // Named once: by the lead's step right above, or else on the first of its own.
              ...item.run.steps.map((step, i) => ({
                step,
                subagent: { title: i === 0 && item.run.delegate?.label !== item.run.title ? item.run.title : undefined },
              })),
            ],
    );
  }, [details, taskId]);

  const status = details?.task.status ?? "";
  const isActive = Boolean(details) && !finished;

  const sendSteer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!steerText.trim() || steering) return;
    setSteering(true);
    try {
      await api.steerRun(
        taskId,
        steerText.trim(),
        steerMode === "follow_up" ? "follow_up" : undefined,
      );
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

  return (
    <Page
      testId="conclave-task-detail"
      title="Agent run"
      back={{ label: details?.space.name ?? "Back", onClick: () => onBack(details?.space.space_id) }}
      meta={
        details && (
          <>
            <span className={cn("state", isActive ? "is-new" : status === "failed" ? "is-bad" : "is-ok")}>
              {isActive ? "Running" : status === "failed" ? "Failed" : status === "cancelled" ? "Stopped" : "Finished"}
            </span>
            <span>Asked by {details.task.requested_by}</span>
            {details.task.created_at && <span>{dateTime(details.task.created_at)}</span>}
            <code title="Run id">{taskId}</code>
          </>
        )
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
              steps={[{ id: "telemetry", label: "Loading agent telemetry and execution trace…", status: "active" }]}
            />
          </div>
        )}
        {error && <div className="alert-box">{error}</div>}

        {details && (
          <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
            {details.prompt && (
              <div className="run-prompt">{details.prompt}</div>
            )}

            {isActive && (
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
            )}

            {/* Token usage, cost & latency summary */}
            {details.usage &&
              ((details.usage.total_tokens ?? 0) > 0 || (details.usage.latency_ms ?? 0) > 0) && (() => {
                const u = details.usage!;
                const counted =
                  u.counted_tokens ??
                  (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_write_tokens ?? 0);
                const budgetPct = u.token_budget
                  ? Math.min(100, Math.round((counted / u.token_budget) * 100))
                  : null;
                return (
                  <section>
                    {u.budget_exceeded && (
                      <div className="alert-box" style={{ marginBottom: 12 }}>
                        This run went over its token budget.
                      </div>
                    )}
                    <dl className="facts">
                      {(u.latency_ms ?? 0) > 0 && (
                        <div>
                          <dt>Time</dt>
                          <dd className="lead">
                            <NumberTicker
                              value={Number((u.latency_ms! / 1000).toFixed(1))}
                              format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                            />{" "}
                            s
                          </dd>
                        </div>
                      )}
                      {(u.cost_usd ?? 0) > 0 && (
                        <div>
                          <dt>Estimated cost</dt>
                          <dd className="lead">
                            <NumberTicker
                              value={u.cost_usd!}
                              format={{
                                style: "currency",
                                currency: "USD",
                                minimumFractionDigits: 2,
                                maximumFractionDigits: u.cost_usd! < 0.1 ? 4 : 2,
                              }}
                            />
                          </dd>
                        </div>
                      )}
                      <div
                        title={`${(u.input_tokens ?? 0).toLocaleString()} in, ${(u.output_tokens ?? 0).toLocaleString()} out${
                          (u.cache_read_tokens ?? 0) > 0 ? `, ${u.cache_read_tokens!.toLocaleString()} read from cache` : ""
                        }`}
                      >
                        <dt>Tokens</dt>
                        <dd className="lead">
                          <NumberTicker value={u.total_tokens ?? 0} />
                        </dd>
                      </div>
                      {u.token_budget ? (
                        <div title="Input, output and cache writes count towards the division's limit. Cached re-reads don't.">
                          <dt>Of the {u.token_budget.toLocaleString()} budget</dt>
                          <dd className="lead">{budgetPct}%</dd>
                        </div>
                      ) : null}
                    </dl>
                    {budgetPct !== null && (
                      <div className="budget-meter" title={`${budgetPct}% of token budget used`}>
                        <div
                          className={cn(
                            "budget-meter-fill",
                            (u.budget_exceeded || budgetPct >= 90) && "is-over",
                          )}
                          style={{ width: `${budgetPct}%` }}
                        />
                      </div>
                    )}
                  </section>
                );
              })()}

            {details.approvals.length > 0 && (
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
            )}

            {(details.questions?.length ?? 0) > 0 && (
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
            )}

            {/* Execution steps */}
            <section>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <h2 className="page-sec-title">Steps</h2>
                {((details.workflow?.steps ?? []).some((s) => s.tool.startsWith("sandbox.")) ||
                  (details.sources ?? []).some((src) => src.server === "sandbox")) && (
                  <ResetPythonButton
                    spaceId={details.space.space_id}
                    threadRootId={details.task.thread_root_id}
                  />
                )}
              </div>
              <div className="inbox-stack">
                {steps.map(({ step: s, subagent }) => {
                  const card = (
                    <ToolCallCard
                      key={s.id}
                      name={s.label || humanToolName(s.tool)}
                      summary={s.tool.startsWith("delegate.") ? undefined : s.tool}
                      icon={toolIconFor(s.tool)}
                      status={toToolCallStatus(s)}
                      args={s.args || undefined}
                      result={s.detail || undefined}
                      error={s.error || undefined}
                      openOnError
                    />
                  );
                  if (!subagent) return card;
                  return (
                    <div
                      key={s.id}
                      data-testid="conclave-subagent-step"
                      style={{ marginLeft: 12, paddingLeft: 12, borderLeft: "1px solid var(--line)" }}
                    >
                      {subagent.title && (
                        <div style={{ marginBottom: 6 }}>
                          <Badge variant="outline">{subagent.title}</Badge>
                        </div>
                      )}
                      {card}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Exported artifacts */}
            {details.artifacts.length > 0 && (
              <section>
                <h2 className="page-sec-title run-h">Files it made</h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {details.artifacts.map((a) => (
                    <Button
                      key={a.artifact_id}
                      variant="outline"
                      size="sm"
                      onClick={() => void api.download(a)}
                    >
                      <Download size={12} />
                      {a.title || a.name}
                      {a.size_bytes ? ` (${formatBytes(a.size_bytes)})` : ""}
                    </Button>
                  ))}
                </div>
              </section>
            )}

            {/* KMS Broker Token Mints */}
            {(details.token_mints?.length ?? 0) > 0 && (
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
            )}

            {/* Memories actually sourced by this run */}
            {sourcedMemories.length > 0 && (
              <section>
                <h2 className="page-sec-title run-h">Memories used ({sourcedMemories.length})</h2>
                <div className="inbox-stack">
                  {sourcedMemories.map((m) => {
                    const derived = Boolean(m.snippet && isTitleDerivedFromBody(m.title, m.snippet));
                    return (
                      <div key={m.memory_id} className="inbox-card">
                        <div className="inbox-card-head">
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <strong>{derived ? m.snippet : m.title}</strong>
                            <Badge>{m.scope}</Badge>
                            <Badge>{m.authority}</Badge>
                            <Badge>{m.kind}</Badge>
                            {m.deleted && <Badge variant="warning">Removed</Badge>}
                          </div>
                          {!m.deleted && (
                            <a
                              href={`/memories/${encodeURIComponent(m.memory_id)}`}
                              className="link-btn"
                              style={{ fontSize: 12 }}
                              onClick={(e) => {
                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                                e.preventDefault();
                                window.history.pushState(null, "", `/memories/${encodeURIComponent(m.memory_id)}`);
                                window.dispatchEvent(new PopStateEvent("popstate"));
                              }}
                            >
                              Edit in Memories →
                            </a>
                          )}
                        </div>
                        {m.snippet && !derived && (
                          <div className="lbl" style={{ marginTop: 4 }}>
                            {m.snippet}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Verified sources */}
            {groupedSources.length > 0 && (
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
            )}
          </div>
        )}

      {citation && (
        <CitationDrawer target={citation} onClose={() => setCitation(null)} />
      )}
      {lineageOpen && (
        <LineageModal taskId={taskId} onClose={() => setLineageOpen(false)} />
      )}
    </Page>
  );
}
