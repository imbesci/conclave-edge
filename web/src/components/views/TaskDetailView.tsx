import {
  ArrowLeft,
  Download,
  FileSearch,
  Gauge,
  GitFork,
  KeyRound,
  Square,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { NumberTicker } from "@/components/affectui/number-ticker";
import { Spinner } from "@/components/affectui/spinner";
import { ThinkingLoader } from "@/components/affectui/thinking-loader";
import { ToolCallCard } from "@/components/affectui/tool-call-card";
import { api, type TaskDetails } from "@/lib/api";
import {
  cn,
  dateTime,
  formatBytes,
  groupCitations,
  humanToolName,
} from "@/lib/utils";
import { ApprovalCard } from "../space/Feed";
import { ResetPythonButton } from "../space/ResetPythonButton";
import { toolIconFor } from "../space/RunTrace";
import { Badge, Button } from "../ui/primitives";
import { CitationDrawer, type CitationTarget } from "../viewers/CitationDrawer";
import { LineageModal } from "../viewers/LineageModal";

const FINISHED = ["done", "completed", "failed", "cancelled", "canceled"];

type TaskDetailViewProps = {
  taskId: string;
  onBack: (spaceId?: string) => void;
};

export function TaskDetailView({ taskId, onBack }: TaskDetailViewProps) {
  const [details, setDetails] = useState<TaskDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [steerText, setSteerText] = useState("");
  const [steerMode, setSteerMode] = useState<"steer" | "follow_up">("steer");
  const [steering, setSteering] = useState(false);
  const [citation, setCitation] = useState<CitationTarget | null>(null);
  const [lineageOpen, setLineageOpen] = useState(false);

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
    const timer = window.setInterval(() => {
      if (!busyRef.current) void load();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [load, finished]);

  const groupedSources = useMemo(
    () => groupCitations(details?.sources ?? [], details?.artifacts ?? []),
    [details?.sources, details?.artifacts],
  );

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
    <div className="page-view" data-testid="conclave-task-detail">
      <div className="page-inner">
        <header className="page-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onBack(details?.space.space_id)}
            >
              <ArrowLeft size={14} /> Back
            </Button>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <h1 style={{ margin: 0 }}>Agent Task</h1>
                {details && (
                  <>
                    <Badge variant="outline">@{details.task.agent_role}</Badge>
                    <Badge
                      live={isActive}
                      variant={
                        isActive
                          ? "accent"
                          : status === "failed"
                            ? "destructive"
                            : "success"
                      }
                    >
                      {status}
                    </Badge>
                  </>
                )}
              </div>
              <div className="lbl">
                <code>{taskId}</code>
                {details?.space ? ` · ${details.space.name} (e${details.task.epoch})` : ""}
                {details?.task.created_at ? ` · ${dateTime(details.task.created_at)}` : ""}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <Button size="sm" variant="outline" onClick={() => setLineageOpen(true)}>
              <GitFork size={13} /> Lineage
            </Button>
            {isActive && (
              <Button size="sm" variant="destructive" onClick={() => void cancelTask()}>
                <Square size={12} /> Stop run
              </Button>
            )}
          </div>
        </header>

        {loading && !details && (
          <div style={{ padding: "8px 0" }}>
            <ThinkingLoader size="sm" phases={["Loading agent telemetry", "Syncing execution trace"]} />
          </div>
        )}
        {error && <div className="alert-box">{error}</div>}

        {details && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {details.prompt && (
              <div className="inbox-card">
                <div className="lbl" style={{ marginBottom: 4 }}>
                  Prompt (requested by {details.task.requested_by})
                </div>
                <div style={{ fontSize: 14, whiteSpace: "pre-wrap" }}>{details.prompt}</div>
              </div>
            )}

            {isActive && (
              <form className="steer-bar" onSubmit={(e) => void sendSteer(e)}>
                <Spinner size={13} className="text-blue-500 shrink-0" />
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
                  <section className="inbox-card">
                    <div className="inbox-card-head" style={{ marginBottom: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <Gauge size={14} className="text-blue-500" />
                        <strong>Usage &amp; Budget</strong>
                      </div>
                      {u.budget_exceeded && (
                        <Badge variant="destructive" live>
                          Token budget exceeded
                        </Badge>
                      )}
                    </div>
                    <div className="telemetry-grid">
                      <div className="telemetry-tile">
                        <span className="lbl">Total tokens</span>
                        <span className="telemetry-val">
                          <NumberTicker value={u.total_tokens ?? 0} />
                        </span>
                      </div>
                      {u.token_budget ? (
                        <div
                          className="telemetry-tile"
                          title="Input, output and cache writes count towards the division's limit. Cached re-reads don't."
                        >
                          <span className="lbl">Counted / Limit</span>
                          <span className="telemetry-val">
                            <NumberTicker value={counted} />
                            <span className="lbl" style={{ fontSize: 11, fontWeight: 400 }}>
                              {" "}/ {u.token_budget.toLocaleString()}
                            </span>
                          </span>
                        </div>
                      ) : null}
                      <div className="telemetry-tile">
                        <span className="lbl">Input / Output</span>
                        <span className="telemetry-val" style={{ fontSize: 13.5 }}>
                          {(u.input_tokens ?? 0).toLocaleString()} / {(u.output_tokens ?? 0).toLocaleString()}
                        </span>
                      </div>
                      {(u.cache_read_tokens ?? 0) > 0 && (
                        <div className="telemetry-tile">
                          <span className="lbl">Cache read</span>
                          <span className="telemetry-val">
                            <NumberTicker value={u.cache_read_tokens!} />
                          </span>
                        </div>
                      )}
                      {(u.cost_usd ?? 0) > 0 && (
                        <div className="telemetry-tile">
                          <span className="lbl">Est. cost</span>
                          <span className="telemetry-val">
                            <NumberTicker
                              value={u.cost_usd!}
                              format={{
                                style: "currency",
                                currency: "USD",
                                minimumFractionDigits: 4,
                                maximumFractionDigits: 4,
                              }}
                            />
                          </span>
                        </div>
                      )}
                      {(u.latency_ms ?? 0) > 0 && (
                        <div className="telemetry-tile">
                          <span className="lbl">Runtime</span>
                          <span className="telemetry-val">
                            <NumberTicker
                              value={Number((u.latency_ms! / 1000).toFixed(1))}
                              format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                            />
                            s
                          </span>
                        </div>
                      )}
                    </div>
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
                <h2 className="inbox-sec-title">Approvals</h2>
                <div className="inbox-stack">
                  {details.approvals.map((a) => (
                    <ApprovalCard
                      key={a.approval_id}
                      approval={{ ...a, space_id: a.space_id || details.space.space_id }}
                      canDecide={decidable.has(a.approval_id)}
                      onDecided={() => void load()}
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
                <h2 className="inbox-sec-title" style={{ margin: 0 }}>
                  Execution timeline ({details.workflow?.steps?.length ?? 0} steps)
                </h2>
                {((details.workflow?.steps ?? []).some((s) => s.tool.startsWith("sandbox.")) ||
                  (details.sources ?? []).some((src) => src.server === "sandbox")) && (
                  <ResetPythonButton
                    spaceId={details.space.space_id}
                    threadRootId={details.task.thread_root_id}
                  />
                )}
              </div>
              <div className="inbox-stack">
                {(details.workflow?.steps ?? []).map((s) => {
                  const status =
                    s.status === "running" || s.status === "waiting"
                      ? "running"
                      : s.status === "failed" || s.error
                        ? "error"
                        : "success";
                  return (
                    <ToolCallCard
                      key={s.stepId}
                      name={s.tool}
                      summary={
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <span>{s.label || humanToolName(s.tool)}</span>
                          {s.role && (
                            <span className="lbl" style={{ fontSize: 11 }}>
                              @{s.role}
                            </span>
                          )}
                        </span>
                      }
                      icon={toolIconFor(s.tool)}
                      status={status}
                      args={s.argsPreview || undefined}
                      result={s.detail || undefined}
                      error={s.error || undefined}
                      openOnError
                    />
                  );
                })}
              </div>
            </section>

            {/* Exported artifacts */}
            {details.artifacts.length > 0 && (
              <section>
                <h2 className="inbox-sec-title">Artifacts ({details.artifacts.length})</h2>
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
                <h2 className="inbox-sec-title">
                  <KeyRound size={13} style={{ display: "inline", marginRight: 5 }} />
                  Broker Token Mints ({details.token_mints!.length})
                </h2>
                <div className="inbox-stack">
                  {details.token_mints!.map((m) => (
                    <div key={m.jti} className="inbox-card">
                      <div className="inbox-card-head">
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <Badge variant={m.decision === "allowed" ? "success" : "destructive"}>
                            {m.decision}
                          </Badge>
                          <strong>{m.tool}</strong>
                          <Badge variant="outline">{m.audience}</Badge>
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

            {/* Verified sources */}
            {groupedSources.length > 0 && (
              <section>
                <h2 className="inbox-sec-title">Sources ({groupedSources.length})</h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {groupedSources.map((g) => (
                    <button
                      key={g.key}
                      type="button"
                      className="chip"
                      onClick={() =>
                        setCitation({
                          source: g.items[0]!,
                          allSources: g.items,
                          label: g.label,
                          artifactId: g.artifactId,
                          taskId,
                        })
                      }
                    >
                      <FileSearch size={11} />
                      {g.label}
                      <span className="lbl">{g.badge}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {citation && (
        <CitationDrawer target={citation} onClose={() => setCitation(null)} />
      )}
      {lineageOpen && (
        <LineageModal taskId={taskId} onClose={() => setLineageOpen(false)} />
      )}
    </div>
  );
}
